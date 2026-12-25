import { NodeSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { Editor, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { navigateToTocTarget, refreshToc, removeToc, TOC_TITLE, tocDisplayLines, tocEntries, tocLines } from "@/lib/toc";

const WriterPage = Node.create({
  name: "writerPage",
  group: "block",
  content: "block*",
  parseHTML() { return [{ tag: "section[data-writer-page]" }]; },
  renderHTML() { return ["section", { "data-writer-page": "" }, 0]; },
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
          { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "  table des matières  " }] },
        ],
      }],
    },
  });
  return editor;
}

describe("table des matières dans les pages Writer", () => {
  it("actualise le sommaire dans une feuille et conserve les six niveaux", () => {
    const e = makeEditor();
    const lines = tocLines(e);
    const displayLines = tocDisplayLines(e);
    expect(lines).toEqual([
      "Chapitre 1",
      "\u00a0".repeat(3) + "Section 1.1",
      "\u00a0".repeat(15) + "Annexe",
    ]);
    refreshToc(e);
    const paragraph = e.getJSON().content?.[0]?.content?.[1] as unknown as { type?: string; content?: Array<{ type?: string; text?: string }> } | undefined;
    expect(paragraph?.type).toBe("paragraph");
    expect(paragraph?.content?.map(item => item.text || "").join("")).toBe(displayLines.join(""));
    expect(displayLines.every(line => line.includes("...") && line.endsWith(" 1"))).toBe(true);
    expect(paragraph?.content?.filter(item => item.type === "hardBreak")).toHaveLength(2);
  });

  it("rend les titres du sommaire cliquables et rejoint le titre ciblé", () => {
    const e = makeEditor();
    refreshToc(e);
    let headingPosition = -1;
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent === "Chapitre 1") headingPosition = pos;
    });
    const paragraph = e.getJSON().content?.[0]?.content?.[1] as unknown as {
      content?: Array<{ text?: string; marks?: Array<{ type?: string; attrs?: { href?: string } }> }>;
    } | undefined;
    const titleLink = paragraph?.content?.find(item => item.text === "Chapitre 1");
    expect(titleLink?.marks?.some(mark => mark.type === "link" && mark.attrs?.href === `#writer-pos-${headingPosition}`)).toBe(true);
    expect(navigateToTocTarget(e.view, `#writer-pos-${headingPosition}`)).toBe(true);
    expect(e.state.selection).toBeInstanceOf(NodeSelection);
    expect((e.state.selection as NodeSelection).node.type.name).toBe("heading");
    expect((e.state.selection as NodeSelection).node.textContent).toBe("Chapitre 1");
  });

  it("calcule le numéro réel de page et affiche les points de suite", () => {
    const e = makeEditor();
    let headingPosition = -1;
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent === "Chapitre 1") headingPosition = pos;
    });
    const heading = e.view.nodeDOM(headingPosition);
    expect(heading).toBeInstanceOf(HTMLElement);
    const marker = document.createElement("div");
    marker.className = "auto-page-gap";
    marker.dataset["nextPage"] = "2";
    (heading as HTMLElement).parentElement!.insertBefore(marker, heading as HTMLElement);
    e.view.dom.dataset["pages"] = "2";

    const entry = tocEntries(e).find(item => item.label === "Chapitre 1");
    expect(entry?.pageNumber).toBe(2);
    const printedLine = tocDisplayLines(e).find(line => line.startsWith("Chapitre 1"));
    expect(printedLine?.includes("...")).toBe(true);
    expect(printedLine?.endsWith(" 2")).toBe(true);
    refreshToc(e);
    const paragraph = e.getJSON().content?.[0]?.content?.[1] as unknown as { content?: Array<{ text?: string }> } | undefined;
    expect(paragraph?.content?.map(item => item.text || "").join("")).toContain("Chapitre 1");
    expect(paragraph?.content?.map(item => item.text || "").join("")).toContain("...");
    expect(paragraph?.content?.map(item => item.text || "").join("")).toContain(" 2");
  });

  it("ignore le titre du sommaire malgré la casse et les espaces", () => {
    const e = makeEditor();
    expect(tocLines(e).some(line => line.toLocaleLowerCase("fr-FR").includes("table des matières"))).toBe(false);
  });

  it("actualise le contenu existant après le renommage d’un titre", () => {
    const e = makeEditor();
    refreshToc(e);
    let headingPosition = -1;
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent === "Chapitre 1") headingPosition = pos;
    });
    expect(headingPosition).toBeGreaterThanOrEqual(0);
    e.view.dispatch(e.state.tr.insertText("Chapitre A", headingPosition + 1, headingPosition + 1 + "Chapitre 1".length));
    refreshToc(e);
    const paragraph = e.getJSON().content?.[0]?.content?.[1] as unknown as { type?: string; content?: Array<{ type?: string; text?: string }> } | undefined;
    expect(paragraph?.content?.map(item => item.text || "").join("")).toContain("Chapitre A");
  });
  it("filtre les titres selon le niveau choisi et retire uniquement les blocs du sommaire", () => {
    const e = makeEditor();
    expect(tocLines(e, 2)).toEqual(["Chapitre 1", "\u00a0\u00a0\u00a0Section 1.1"]);
    refreshToc(e);
    expect(removeToc(e)).toBe(1);
    expect(e.getText()).not.toContain(TOC_TITLE);
    expect(e.getText()).toContain("Chapitre 1");
    expect(removeToc(e)).toBe(0);
  });

});
