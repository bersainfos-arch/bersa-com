import { Node, mergeAttributes } from "@tiptap/core";

/** Conteneur de texte éditable natif : son contenu reste dans l'arbre ProseMirror. */
export const WriterTextBox = Node.create({
  name: "writerTextBox",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      width: { default: "100%", parseHTML: el => el.getAttribute("data-box-width") || "100%", renderHTML: a => ({ "data-box-width": String(a["width"] || "100%") }) },
      borderColor: { default: "#64748b", parseHTML: el => el.getAttribute("data-box-border") || "#64748b", renderHTML: a => ({ "data-box-border": String(a["borderColor"] || "#64748b") }) },
      background: { default: "#ffffff", parseHTML: el => el.getAttribute("data-box-background") || "#ffffff", renderHTML: a => ({ "data-box-background": String(a["background"] || "#ffffff") }) },
    };
  },
  parseHTML() { return [{ tag: "div[data-bersa-text-box]" }]; },
  renderHTML({ HTMLAttributes }) {
    const width = String(HTMLAttributes["data-box-width"] || "100%");
    const border = String(HTMLAttributes["data-box-border"] || "#64748b");
    const background = String(HTMLAttributes["data-box-background"] || "#ffffff");
    return ["div", mergeAttributes(HTMLAttributes, {
      "data-bersa-text-box": "true",
      class: "writer-native-text-box",
      style: `box-sizing:border-box;width:${/^\d{1,3}%$/.test(width) ? width : "100%"};border:1px solid ${/^#[0-9a-f]{6}$/i.test(border) ? border : "#64748b"};background:${/^#[0-9a-f]{6}$/i.test(background) ? background : "#ffffff"};padding:12px;border-radius:4px;margin:8px 0;`,
    }), 0];
  },
});
