import { Node, mergeAttributes } from "@tiptap/core";

/**
 * Feuille structurelle native de BERSA Writer.
 * Chaque document est composé d’une ou plusieurs feuilles, et les blocs
 * éditables restent dans le même arbre ProseMirror pour préserver les sélections,
 * l’historique, les marques et les transactions inter-pages.
 */
export const WriterPageNode = Node.create({
  name: "writerPage",
  // Groupe dédié : les pages sont admises à la racine du document Writer,
  // mais ne sont pas elles-mêmes des blocs insérables dans une autre page.
  group: "writerPage",
  // Tous les blocs du document sont autorisés (paragraphes, titres, listes,
  // citations, code, tableaux/images lorsque leurs extensions sont présentes).
  // block* conserve aussi la possibilité d’une feuille vide après suppression.
  content: "block*",
  defining: true,
  // Les frontières de page restent traversables par les commandes de sélection
  // et de suppression : ProseMirror peut alors normaliser une suppression
  // inter-pages sans laisser un paragraphe orphelin hors d’une feuille.
  isolating: false,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: element => element.getAttribute("data-page-id"),
        renderHTML: attributes => attributes["pageId"]
          ? { "data-page-id": attributes["pageId"] }
          : {},
      },
      // Paramètres propres à cette feuille. Le JSON est conservé dans le
      // document ProseMirror/HTML afin que chaque page puisse évoluer sans
      // dépendre uniquement des réglages React globaux.
      pageSettings: {
        default: null,
        parseHTML: element => {
          const raw = element.getAttribute("data-page-settings");
          if (!raw) return null;
          try {
            const parsed: unknown = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? parsed
              : null;
          } catch {
            return null;
          }
        },
        renderHTML: attributes => {
          const value = attributes["pageSettings"];
          if (!value || typeof value !== "object" || Array.isArray(value)) return {};
          try {
            return { "data-page-settings": JSON.stringify(value) };
          } catch {
            return {};
          }
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "section[data-writer-page]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, { "data-writer-page": "" }), 0];
  },

  addNodeView() {
    return () => {
      const dom = document.createElement("section");
      dom.className = "writer-page-node";
      dom.setAttribute("data-writer-page", "");
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      dom.append(contentDOM);
      return { dom, contentDOM };
    };
  },
});
