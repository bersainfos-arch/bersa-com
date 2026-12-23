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
      return value ? { "data-writer-cell-bg": value, style: `background-color:${value};` } : {};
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
