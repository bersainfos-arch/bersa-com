import { Node, mergeAttributes } from "@tiptap/core";

export const WriterPageNode = Node.create({
  name: "writerPage",
  group: "writerPage",
  content: "block*",
  defining: true,
  isolating: false,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: element => element.getAttribute("data-page-id"),
        renderHTML: attributes => attributes["pageId"] ? { "data-page-id": attributes["pageId"] } : {},
      },
      pageWidth: {
        default: null,
        parseHTML: element => Number(element.getAttribute("data-page-width")) || null,
        renderHTML: attributes => Number(attributes["pageWidth"]) > 0 ? { "data-page-width": String(Math.round(Number(attributes["pageWidth"]))) } : {},
      },
      pageHeight: {
        default: null,
        parseHTML: element => Number(element.getAttribute("data-page-height")) || null,
        renderHTML: attributes => Number(attributes["pageHeight"]) > 0 ? { "data-page-height": String(Math.round(Number(attributes["pageHeight"]))) } : {},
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
      if (node.attrs["pageId"]) dom.setAttribute("data-page-id", String(node.attrs["pageId"]));
      const pageWidth = Number(node.attrs["pageWidth"]);
      const pageHeight = Number(node.attrs["pageHeight"]);
      if (Number.isFinite(pageWidth) && pageWidth > 0) {
        dom.setAttribute("data-page-width", String(pageWidth));
        dom.style.setProperty("--writer-page-width", `${pageWidth}px`);
      }
      if (Number.isFinite(pageHeight) && pageHeight > 0) {
        dom.setAttribute("data-page-height", String(pageHeight));
        dom.style.setProperty("--writer-page-height", `${pageHeight}px`);
      }
      dom.style.backgroundColor = "var(--writer-page-color, #ffffff)";
      dom.style.backgroundImage = "none";
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      contentDOM.style.backgroundColor = "transparent";
      contentDOM.style.backgroundImage = "none";
      dom.append(contentDOM);
      return { dom, contentDOM };
    };
  },
});
