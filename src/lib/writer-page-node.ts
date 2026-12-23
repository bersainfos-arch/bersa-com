import { Node, mergeAttributes, type Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";

/**
 * Feuille structurelle native de BERSA Writer.
 * Chaque document est composé d’une ou plusieurs feuilles, et les blocs
 * éditables restent dans le même arbre ProseMirror pour préserver les sélections,
 * l’historique, les marques et les transactions inter-pages.
 */

/**
 * Copie les seuls réglages qui décrivent la feuille dans ses attributs natifs.
 * Les préférences d'affichage (zoom, thème, règle, langue, etc.) restent hors
 * du document et ne contaminent pas les paramètres persistants de chaque page.
 */
const WRITER_PAGE_LAYOUT_KEYS = [
  "margin", "orientation", "format", "pageColor", "pageBorder", "columns",
  "headerText", "footerText", "firstHeaderText", "firstFooterText",
  "headerAlign", "footerAlign", "headerDistance", "footerDistance",
  "pageNumbers", "differentFirstPage", "pageNumberAlign", "pageNumberFormat",
  "watermark", "lineSpacing", "fontFamily", "fontSize", "lineNumbers",
] as const;

export function persistWriterPageSettings(editor: Editor, settings: object): boolean {
  const source = settings as Record<string, unknown>;
  const pageLayout = Object.fromEntries(
    WRITER_PAGE_LAYOUT_KEYS
      .filter(key => source[key] !== undefined)
      .map(key => [key, source[key]]),
  );
  if (Object.keys(pageLayout).length === 0) return false;

  const tr = editor.state.tr;
  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== "writerPage") return;
    const current = node.attrs["pageSettings"];
    const existing = current && typeof current === "object" && !Array.isArray(current)
      ? current as Record<string, unknown>
      : {};
    const next = { ...existing, ...pageLayout };
    if (JSON.stringify(existing) !== JSON.stringify(next)) {
      tr.setNodeMarkup(position, undefined, { ...node.attrs, pageSettings: next });
    }
  });
  if (!tr.docChanged) return false;
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
  return true;
}

/** Ajoute un vrai paragraphe ProseMirror vide à la fin de chaque feuille.
 * Ce paragraphe reçoit l'espace libre du papier et sert de zone de saisie réelle,
 * contrairement aux widgets de pagination qui sont volontairement non éditables.
 */
function ensureEditablePageEnd(state: import("@tiptap/pm/state").EditorState) {
  const paragraph = state.schema.nodes["paragraph"];
  if (!paragraph) return null;
  const insertions: number[] = [];
  state.doc.descendants((node, position) => {
    if (node.type.name !== "writerPage") return;
    // Une feuille structurellement vide au milieu d'un déplacement doit rester
    // vide : on n'ajoute le point d'insertion qu'aux feuilles ayant du contenu,
    // ou à l'unique feuille du document. Cela préserve les transactions inter-pages.
    if (node.childCount === 0 && state.doc.childCount > 1) return false;
    const last = node.lastChild;
    if (last?.type.name === "paragraph" && last.content.size === 0) return false;
    insertions.push(position + node.nodeSize - 1);
    return false;
  });
  if (!insertions.length) return null;
  const tr = state.tr;
  for (const position of insertions.sort((a, b) => b - a)) {
    tr.insert(position, paragraph.createAndFill()!);
  }
  tr.setMeta("addToHistory", false);
  tr.setMeta("writerEditablePageEnd", true);
  return tr;
}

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

  addProseMirrorPlugins() {
    return [new Plugin({
      view(view) {
        const transaction = ensureEditablePageEnd(view.state);
        if (transaction) view.dispatch(transaction);
        return {};
      },
      appendTransaction(transactions, _oldState, newState) {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        return ensureEditablePageEnd(newState);
      },
    })];
  },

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
    return ({ node }) => {
      const dom = document.createElement("section");
      dom.className = "writer-page-node";
      dom.setAttribute("data-writer-page", "");
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      dom.append(contentDOM);

      const syncPageAttributes = (page: typeof node) => {
        const pageId = page.attrs["pageId"];
        if (typeof pageId === "string" && pageId) dom.setAttribute("data-page-id", pageId);
        else dom.removeAttribute("data-page-id");

        const pageSettings = page.attrs["pageSettings"];
        if (pageSettings && typeof pageSettings === "object" && !Array.isArray(pageSettings)) {
          dom.setAttribute("data-page-settings", JSON.stringify(pageSettings));
        } else {
          dom.removeAttribute("data-page-settings");
        }
      };

      syncPageAttributes(node);
      return {
        dom,
        contentDOM,
        update: nextNode => {
          if (nextNode.type !== node.type) return false;
          syncPageAttributes(nextNode);
          return true;
        },
        // Les attributs visuels de la feuille sont pilotés par les transactions
        // ProseMirror ; ignorer leur mutation DOM évite une relecture parasite.
        ignoreMutation: mutation => mutation.type === "attributes" && mutation.target === dom,
      };
    };
  },
});
