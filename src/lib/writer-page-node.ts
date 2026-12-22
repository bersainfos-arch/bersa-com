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
      // Appliquer le papier au moment même où ProseMirror crée chaque page.
      // Ainsi, aucune page importée ou ajoutée ne révèle le bureau pendant
      // l'attente d'une mesure, d'un observer ou d'une mise à jour React.
      dom.style.backgroundColor = "#ffffff";
      dom.style.backgroundImage = "none";
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      // Le contenu ne peint jamais une seconde feuille : le fond blanc appartient
      // exclusivement au conteneur physique writer-page-node.
      contentDOM.style.backgroundColor = "transparent";
      contentDOM.style.backgroundImage = "none";
      dom.append(contentDOM);
      return { dom, contentDOM };
    };
  },
});
