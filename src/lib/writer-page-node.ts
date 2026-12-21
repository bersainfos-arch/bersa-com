import { Node, mergeAttributes } from "@tiptap/core";

/**
 * Prototype isolé d'une feuille BERSA Writer.
 *
 * Cette extension n'est volontairement pas enregistrée dans HomeEditor :
 * elle sert à vérifier qu'un nœud de page peut fournir son propre contentDOM
 * tout en restant dans le même arbre ProseMirror.
 */
export const WriterPageNode = Node.create({
  name: "writerPage",
  group: "block",
  // Prototype volontairement limité aux paragraphes : évite qu’une page
  // puisse contenir récursivement une autre page via le groupe "block".
  // paragraph* autorise une feuille momentanément vide après une suppression
  // totale, sans forcer ProseMirror à retirer son conteneur de page.
  content: "paragraph*",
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
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      dom.append(contentDOM);
      return { dom, contentDOM };
    };
  },
});
