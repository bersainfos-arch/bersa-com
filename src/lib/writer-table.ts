import { TableCell, TableHeader } from "@tiptap/extension-table";

function readCellColor(element: HTMLElement): string | null {
  const value = element.getAttribute("data-writer-cell-bg") || element.style.backgroundColor;
  if (!value) return null;
  const color = value.trim();
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(color) ? color : null;
}

const cellColorAttribute = {
  backgroundColor: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) => readCellColor(element),
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = typeof attributes["backgroundColor"] === "string" ? attributes["backgroundColor"] : "";
      return value ? { "data-writer-cell-bg": value, style: `background-color:${value} !important;` } : {};
    },
  },
};

export const WriterTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellColorAttribute };
  },
});

export const WriterTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellColorAttribute };
  },
});


export type WriterTableStyle = "blue" | "green" | "violet" | "minimal";

const TABLE_STYLE_COLORS: Record<WriterTableStyle, readonly [string, string, string]> = {
  blue: ["#dbeafe", "#f8fbff", "#eff6ff"],
  green: ["#d1fae5", "#f7fdf9", "#ecfdf5"],
  violet: ["#ede9fe", "#fcfaff", "#f5f3ff"],
  minimal: ["#e5e7eb", "#ffffff", "#f8fafc"],
};

/** Applique un modèle à toutes les cellules du tableau actif. */
export function applyWriterTableStyle(editor: import("@tiptap/react").Editor, style: WriterTableStyle): boolean {
  const selection = editor.state.selection;
  for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
    if (selection.$from.node(depth).type.name !== "table") continue;
    const tablePos = selection.$from.before(depth);
    const table = selection.$from.node(depth);
    let transaction = editor.state.tr;
    let offset = 0;
    table.forEach((row, rowIndex) => {
      row.forEach(cell => {
        const colors = TABLE_STYLE_COLORS[style];
        const fill = rowIndex === 0 ? colors[0] : rowIndex % 2 === 0 ? colors[2] : colors[1];
        transaction = transaction.setNodeMarkup(tablePos + 2 + offset, undefined, { ...cell.attrs, backgroundColor: fill });
        offset += cell.nodeSize;
      });
      offset += 2;
    });
    if (transaction.docChanged) editor.view.dispatch(transaction);
    return true;
  }
  return false;
}

/** Insère un vrai tableau ProseMirror 4 × 3 puis applique les couleurs aux cellules. */
export function insertWriterStyledTable(editor: import("@tiptap/react").Editor, style: WriterTableStyle): boolean {
  const inserted = editor.chain().focus().insertTable({ rows: 4, cols: 3, withHeaderRow: true }).run();
  if (!inserted) return false;
  return applyWriterTableStyle(editor, style);
}
