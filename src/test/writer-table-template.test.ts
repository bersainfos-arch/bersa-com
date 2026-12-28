import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

import { CellSelection } from "@tiptap/pm/tables";
import { WriterTable, WriterTableCell, WriterTableHeader, WriterTableRow, insertWriterStyledTable, applyWriterTableBorders } from "@/lib/writer-table";

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function makeEditor() {
  editor = new Editor({
    extensions: [
      StarterKit,
      WriterTable.configure({ resizable: true }),
      WriterTableRow,
      WriterTableHeader,
      WriterTableCell,
    ],
    content: "<p>Avant le tableau</p>",
  });
  return editor;
}

describe("largeur totale des tableaux Word", () => {
  it("conserve la largeur importée dans le modèle de page Tiptap", () => {
    const e = makeEditor();
    e.commands.setContent('<table data-writer-table-width="300" style="width:300px"><tbody><tr><td colwidth="100"><p>Petit</p></td><td colwidth="200"><p>Grand</p></td></tr></tbody></table>');
    const table = e.getJSON().content?.find(node => node.type === "table") as any;
    expect(table?.attrs?.tableWidth).toBe(300);
    expect(e.getHTML()).toContain('data-writer-table-width="300"');
    expect(e.getHTML()).toContain('width: 300px');
    // La largeur Word d'origine reste enregistrée, mais la table ne peut
    // jamais dépasser la zone de composition et les marges de la feuille.
    expect(e.getHTML()).toContain('max-width: 100%');
    expect(e.getHTML()).toContain('box-sizing: border-box');
  });
});

describe("hauteurs des lignes de tableaux Writer", () => {
  it("importe, conserve et réaffiche la hauteur et sa règle Word", () => {
    const e = makeEditor();
    e.commands.setContent('<table><tbody><tr data-writer-row-height="42" data-writer-row-height-rule="exact" style="height:42px"><td><p>Ligne</p></td></tr></tbody></table>');
    const row = (e.getJSON().content?.find(node => node.type === "table") as any)?.content?.[0];
    expect(row?.attrs).toMatchObject({ rowHeight: 42, rowHeightRule: "exact" });
    expect(e.getHTML()).toContain('data-writer-row-height="42"');
    expect(e.getHTML()).toContain('data-writer-row-height-rule="exact"');
  });
});

describe("largeurs de colonnes Word dans Writer", () => {
  it("conserve les largeurs OOXML dans les attributs de cellules Tiptap", () => {
    const e = makeEditor();
    e.commands.setContent('<table><tbody><tr><td colwidth="150" data-writer-colwidth="150.4" style="width:150.4px"><p>Étroite</p></td><td colwidth="451" data-writer-colwidth="451.33" style="width:451.33px"><p>Large</p></td></tr></tbody></table>');
    const cells = (e.getJSON().content?.find(node => node.type === "table") as any)?.content?.[0]?.content;
    expect(cells?.[0]?.attrs?.colwidth).toEqual([150]);
    expect(cells?.[1]?.attrs?.colwidth).toEqual([451]);
    expect(e.getHTML()).toContain('colwidth="150"');
    expect(e.getHTML()).toContain('colwidth="451"');
  });
});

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
  it("importe et garde les quatre bordures distinctes d'une cellule Word", () => {
    const e = makeEditor();
    e.commands.setContent('<table><tbody><tr><td data-writer-cell-border-top-color="#dc2626" data-writer-cell-border-top-width="1" data-writer-cell-border-top-style="solid" data-writer-cell-border-right-color="#2563eb" data-writer-cell-border-right-width="2" data-writer-cell-border-right-style="double" data-writer-cell-border-bottom-width="0" data-writer-cell-border-bottom-style="none" data-writer-cell-border-left-color="#16a34a" data-writer-cell-border-left-width="1.5" data-writer-cell-border-left-style="dotted"><p>Cellule</p></td></tr></tbody></table>');
    const cell = (e.getJSON().content?.find(node => node.type === "table") as any)?.content?.[0]?.content?.[0];
    expect(cell.attrs).toMatchObject({
      borderTopColor: "#dc2626", borderTopWidth: 1, borderTopStyle: "solid",
      borderRightColor: "#2563eb", borderRightWidth: 2, borderRightStyle: "double",
      borderBottomStyle: "none",
      borderLeftColor: "#16a34a", borderLeftWidth: 1.5, borderLeftStyle: "dotted",
    });
    expect(e.getHTML()).toContain("data-writer-cell-border-right-style");
  });

  it("conserve les bordures par côté sur les cellules d'en-tête Word", () => {
    const e = makeEditor();
    e.commands.setContent('<table><tbody><tr><th data-writer-cell-border-top-color="#dc2626" data-writer-cell-border-top-width="1" data-writer-cell-border-top-style="solid" data-writer-cell-border-right-color="#2563eb" data-writer-cell-border-right-width="2" data-writer-cell-border-right-style="double" data-writer-cell-border-bottom-width="0" data-writer-cell-border-bottom-style="none" data-writer-cell-border-left-color="#16a34a" data-writer-cell-border-left-width="1.5" data-writer-cell-border-left-style="dotted"><p>En-tête</p></th></tr></tbody></table>');
    const cell = (e.getJSON().content?.find(node => node.type === "table") as any)?.content?.[0]?.content?.[0];
    expect(cell.type).toBe("tableHeader");
    expect(cell.attrs).toMatchObject({
      borderTopColor: "#dc2626", borderTopWidth: 1, borderTopStyle: "solid",
      borderRightColor: "#2563eb", borderRightWidth: 2, borderRightStyle: "double",
      borderBottomWidth: 0, borderBottomStyle: "none",
      borderLeftColor: "#16a34a", borderLeftWidth: 1.5, borderLeftStyle: "dotted",
    });
    expect(e.getHTML()).toContain("data-writer-cell-border-right-style");
  });

  it("applique des bordures éditables à toutes les cellules du tableau", () => {
    const e = makeEditor();
    expect(insertWriterStyledTable(e, "blue")).toBe(true);
    expect(applyWriterTableBorders(e, { color: "#ff0000", width: 2, style: "double" })).toBe(true);
    const table = e.getJSON().content?.find(node => node.type === "table") as any;
    expect(table.content.every((row: any) => row.content.every((cell: any) =>
      cell.attrs.borderColor === "#ff0000" && cell.attrs.borderWidth === 2 && cell.attrs.borderStyle === "double",
    ))).toBe(true);
    expect(e.getHTML()).toContain("data-writer-cell-border-color");
    expect(e.getHTML()).toContain("data-writer-cell-border-style");
  });

});

describe("tableaux Writer — commandes de lignes et colonnes", () => {
  it("ajoute et supprime réellement des lignes et colonnes dans le document", () => {
    const e = makeEditor();
    expect(insertWriterStyledTable(e, "blue")).toBe(true);
    const getTable = () => e.getJSON().content?.find(node => node.type === "table") as any;

    expect(getTable().content).toHaveLength(4);
    expect((e.chain().focus() as any).addRowAfter().run()).toBe(true);
    expect(getTable().content).toHaveLength(5);

    expect((e.chain().focus() as any).addColumnAfter().run()).toBe(true);
    expect(getTable().content.every((row: any) => row.content.length === 4)).toBe(true);

    expect((e.chain().focus() as any).deleteColumn().run()).toBe(true);
    expect(getTable().content.every((row: any) => row.content.length === 3)).toBe(true);

    expect((e.chain().focus() as any).deleteRow().run()).toBe(true);
    expect(getTable().content).toHaveLength(4);
  });

  it("expose également les opérations de ligne avant et de colonne avant dans le ruban", () => {
    const source = readFileSync("src/components/EditorRibbon.tsx", "utf8");
    for (const command of ["addRowBefore", "addColumnBefore"]) {
      expect(source).toContain(command);
    }
  });
  it("fusionne puis fractionne réellement des cellules sélectionnées", () => {
    const e = makeEditor();
    expect(insertWriterStyledTable(e, "blue")).toBe(true);
    const cellPositions: number[] = [];
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell" || node.type.name === "tableHeader") cellPositions.push(pos);
    });
    expect(cellPositions.length).toBeGreaterThanOrEqual(2);
    const selection = CellSelection.create(e.state.doc, cellPositions[0]!, cellPositions[1]!);
    e.view.dispatch(e.state.tr.setSelection(selection));
    expect((e.chain().focus() as any).mergeCells().run()).toBe(true);
    const merged = e.getJSON().content?.find(node => node.type === "table") as any;
    expect(merged.content[0].content[0].attrs.colspan).toBe(2);
    expect(merged.content[0].content).toHaveLength(2);

    expect((e.chain().focus() as any).splitCell().run()).toBe(true);
    const split = e.getJSON().content?.find(node => node.type === "table") as any;
    expect(split.content[0].content).toHaveLength(3);
    expect(split.content[0].content.every((cell: any) => (cell.attrs.colspan || 1) === 1)).toBe(true);
  });

});
