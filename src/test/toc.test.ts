import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { refreshToc, TOC_TITLE, tocLines } from "@/lib/toc";

const WriterPage = Node.create({
  name: "writerPage",
  group: "block",
  content: "block*",
});

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function makeEditor() {
  editor = new Editor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] } }), WriterPage],
    content: {
      type: "doc",
      content: [{
        type: "writerPage",
        content: [
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: TOC_TITLE }] },
          { type: "paragraph", content: [{ type: "text", text: "…" }] },
          { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Chapitre 1" }] },
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Section 1.1" }] },
          { type: "heading", attrs: { level: 6 }, content: [{ type: "text", text: "Annexe" }] },
        ],
      }],
    },
  });
  return editor;
}

describe("table des matières dans les pages Writer", () => {
  it("actualise le sommaire à l’intérieur d’une feuille structurelle", () => {
    const e = makeEditor();
    expect(tocLines(e)).toEqual(["Chapitre 1", "\u00a0\u00a0\u00a0Section 1.1"]);
    refreshToc(e);
    const page = e.getJSON().content?.[0];
    const tocParagraph = page?.content?.[1];
    expect(tocParagraph?.type).toBe("paragraph");
    expect(tocParagraph?.content?.map(item => item.text || "").join("")).toBe("Chapitre 1\\u00a0\\u00a0\\u00a0Section 1.1");
    expect(tocParagraph?.content?.filter(item => item.type === "hardBreak")).toHaveLength(1);
  });

  it("ignore le titre du sommaire même si sa casse et ses espaces varient", () => {
    const e = makeEditor();
    const page = e.getJSON().content?.[0];
    page?.content?.push?.({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "  table des matières  " }] });
    expect(tocLines(e)).not.toContain("table des matières");
  });

  it("met à jour le contenu existant après le renommage d’un titre", () => {
    const e = makeEditor();
    refreshToc(e);
    let headingPosition = -1;
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent === "Chapitre 1") headingPosition = pos;
    });
    expect(headingPosition).toBeGreaterThanOrEqual(0);
    e.view.dispatch(e.state.tr.insertText("Chapitre A", headingPosition + 1, headingPosition + 1 + "Chapitre 1".length));
    refreshToc(e);
    const paragraph = e.getJSON().content?.[0]?.content?.[1];
    expect(paragraph?.content?.map(item => item.text || "").join("")).toContain("Chapitre A");
  });
});
