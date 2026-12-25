import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableRow } from "@tiptap/extension-table";
import { WriterTableCell, WriterTableHeader, insertWriterStyledTable } from "@/lib/writer-table";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function makeEditor() {
  editor = new Editor({
    extensions: [
      StarterKit,
      Table.configure({ resizable: true }),
      TableRow,
      WriterTableHeader,
      WriterTableCell,
    ],
    content: "<p>Avant le tableau</p>",
  });
  return editor;
}

describe("modèles de tableaux réellement insérés dans le document", () => {
  it.each([
    ["blue", "#dbeafe"],
    ["green", "#d1fae5"],
    ["violet", "#ede9fe"],
    ["minimal", "#e5e7eb"],
  ] as const)("insère un tableau 4 × 3 avec le style %s sur les cellules du document", (style, headerColor) => {
    const e = makeEditor();
    expect(insertWriterStyledTable(e, style)).toBe(true);
    const table = e.getJSON().content?.find(node => node.type === "table") as any;
    expect(table?.content).toHaveLength(4);
    expect(table?.content?.every((row: any) => row.content?.length === 3)).toBe(true);
    expect(table?.content?.[0]?.content?.every((cell: any) => cell.attrs?.backgroundColor === headerColor)).toBe(true);
    expect(table?.content?.[1]?.content?.every((cell: any) => typeof cell.attrs?.backgroundColor === "string")).toBe(true);
    expect(e.getHTML()).toContain("data-writer-cell-bg");
  });

  it("conserve le texte et les cellules éditables après insertion", () => {
    const e = makeEditor();
    expect(insertWriterStyledTable(e, "blue")).toBe(true);
    e.commands.insertContent("En-tête");
    expect(e.getText()).toContain("Avant le tableau");
    expect(e.getJSON().content?.some(node => node.type === "table")).toBe(true);
  });
});
