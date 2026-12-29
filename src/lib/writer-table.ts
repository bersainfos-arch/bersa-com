import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";

/** Conserve la largeur totale des tableaux Word, distincte de la largeur de page. */
export const WriterTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      tableWidth: {
        default: null as number | null,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute("data-writer-table-width") || element.style.width;
          const value = Number.parseFloat(raw || "");
          return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = Number(attributes["tableWidth"]);
          return Number.isFinite(value) && value > 0
            ? { "data-writer-table-width": String(Math.round(value)), style: `width:${Math.round(value)}px;max-width:100%;box-sizing:border-box;` }
            : {};
        },
      },
    };
  },
});

/** Conserve les hauteurs de lignes Word au format CSS px dans le document Writer. */
export const WriterTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      rowHeight: {
        default: null as number | null,
        parseHTML: (element: HTMLElement) => {
          const value = Number(element.getAttribute("data-writer-row-height") || Number.parseFloat(element.style.height));
          return Number.isFinite(value) && value > 0 ? value : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = Number(attributes["rowHeight"]);
          return Number.isFinite(value) && value > 0
            ? { "data-writer-row-height": String(value), style: `height:${value}px;` }
            : {};
        },
      },
      rowHeightRule: {
        default: "atLeast",
        parseHTML: (element: HTMLElement) => {
          const value = element.getAttribute("data-writer-row-height-rule");
          return value === "exact" || value === "atLeast" ? value : "atLeast";
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const height = Number(attributes["rowHeight"]);
          const value = attributes["rowHeightRule"];
          return Number.isFinite(height) && height > 0 && (value === "exact" || value === "atLeast")
            ? { "data-writer-row-height-rule": value }
            : {};
        },
      },
    };
  },
});


function readCellColor(element: HTMLElement): string | null {
  const value = element.getAttribute("data-writer-cell-bg") || element.style.backgroundColor;
  if (!value) return null;
  const color = value.trim();
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i.test(color) ? color : null;
}

const cellBorderAttributes = {
  borderColor: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-writer-cell-border-color") || element.style.borderColor || null,
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = typeof attributes["borderColor"] === "string" ? attributes["borderColor"] : "";
      return value ? { "data-writer-cell-border-color": value, style: `border-color:${value} !important;` } : {};
    },
  },
  borderWidth: {
    default: null as number | null,
    parseHTML: (element: HTMLElement) => Number.parseFloat(element.getAttribute("data-writer-cell-border-width") || element.style.borderWidth) || null,
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = Number(attributes["borderWidth"]);
      return Number.isFinite(value) && value > 0 ? { "data-writer-cell-border-width": String(value), style: `border-width:${value}px !important;` } : {};
    },
  },
  borderStyle: {
    default: null as string | null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-writer-cell-border-style") || element.style.borderStyle || null,
    renderHTML: (attributes: Record<string, unknown>) => {
      const value = String(attributes["borderStyle"] || "");
      return ["solid", "dashed", "dotted", "double"].includes(value) ? { "data-writer-cell-border-style": value, style: `border-style:${value} !important;` } : {};
    },
  },
};

const cellEdgeBorderAttributes = Object.fromEntries(
  (["top", "right", "bottom", "left"] as const).flatMap(edge => {
    const cap = edge[0]!.toUpperCase() + edge.slice(1);
    return [
      ["border" + cap + "Color", {
        default: null as string | null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-writer-cell-border-" + edge + "-color") || (element.style as CSSStyleDeclaration & Record<string, string>)[ "border" + cap + "Color" ] || null,
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = typeof attributes["border" + cap + "Color"] === "string" ? String(attributes["border" + cap + "Color"]) : "";
          return value ? { ["data-writer-cell-border-" + edge + "-color"]: value, style: "border-" + edge + "-color:" + value + " !important;" } : {};
        },
      }],
      ["border" + cap + "Width", {
        default: null as number | null,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute("data-writer-cell-border-" + edge + "-width") || (element.style as CSSStyleDeclaration & Record<string, string>)[ "border" + cap + "Width" ] || "";
          const value = Number.parseFloat(raw);
          return Number.isFinite(value) && value >= 0 ? value : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = Number(attributes["border" + cap + "Width"]);
          return Number.isFinite(value) && value >= 0 ? { ["data-writer-cell-border-" + edge + "-width"]: String(value), style: "border-" + edge + "-width:" + value + "px !important;" } : {};
        },
      }],
      ["border" + cap + "Style", {
        default: null as string | null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-writer-cell-border-" + edge + "-style") || (element.style as CSSStyleDeclaration & Record<string, string>)[ "border" + cap + "Style" ] || null,
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = String(attributes["border" + cap + "Style"] || "");
          return ["solid", "dashed", "dotted", "double", "none"].includes(value)
            ? { ["data-writer-cell-border-" + edge + "-style"]: value, style: "border-" + edge + "-style:" + value + " !important;" }
            : {};
        },
      }],
    ];
  }),
);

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
    return { ...this.parent?.(), ...cellColorAttribute, ...cellBorderAttributes, ...cellEdgeBorderAttributes };
  },
});

export const WriterTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellColorAttribute, ...cellBorderAttributes, ...cellEdgeBorderAttributes };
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

/** Applique une bordure cohérente à toutes les cellules du tableau actif. */
export function applyWriterTableBorders(
  editor: import("@tiptap/react").Editor,
  border: { color: string; width: number; style: "solid" | "dashed" | "dotted" | "double" },
): boolean {
  const color = /^#[0-9a-f]{6}$/i.test(border.color) ? border.color : "#1e293b";
  const width = Math.max(0.5, Math.min(8, Number(border.width) || 1));
  const style = ["solid", "dashed", "dotted", "double"].includes(border.style) ? border.style : "solid";
  const selection = editor.state.selection;
  for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
    if (selection.$from.node(depth).type.name !== "table") continue;
    const tablePos = selection.$from.before(depth);
    const table = selection.$from.node(depth);
    let transaction = editor.state.tr;
    let offset = 0;
    table.forEach(row => {
      row.forEach(cell => {
        transaction = transaction.setNodeMarkup(tablePos + 2 + offset, undefined, {
          ...cell.attrs, borderColor: color, borderWidth: width, borderStyle: style,
        });
        offset += cell.nodeSize;
      });
      offset += 2;
    });
    if (transaction.docChanged) editor.view.dispatch(transaction);
    return true;
  }
  return false;
}


/**
 * Divise prudemment une ligne de tableau à une frontière commune de blocs.
 * La fonction refuse les fusions verticales et les hauteurs Word imposées :
 * ces cas nécessitent une redistribution de géométrie que le modèle ne peut
 * pas déduire sans mesure du rendu. Les types, attributs de cellules et
 * attributs de ligne sont conservés sur les deux fragments.
 */
export function splitWriterTableRowAtCellBlockBoundaries(
  row: import("@tiptap/pm/model").Node,
  blockIndexes: readonly number[],
): [import("@tiptap/pm/model").Node, import("@tiptap/pm/model").Node] | null {
  if (row.type.name !== "tableRow" || row.childCount === 0 || blockIndexes.length !== row.childCount) return null;
  // Une hauteur Word explicitement imposée ne peut pas être recopiée sur deux
  // fragments : cela doublerait artificiellement la hauteur de la rangée.
  if (Number(row.attrs["rowHeight"]) > 0) return null;

  const firstCells: import("@tiptap/pm/model").Node[] = [];
  const secondCells: import("@tiptap/pm/model").Node[] = [];
  let valid = true;
  row.forEach((cell, _offset, index) => {
    if (!valid) return;
    // ProseMirror transmet (node, offset, index) : le deuxième argument
    // est un décalage de document, pas l'indice de la cellule.
    const blockIndex = blockIndexes[index];
    if (
      (cell.type.name !== "tableCell" && cell.type.name !== "tableHeader") ||
      !Number.isInteger(blockIndex) ||
      blockIndex! < 1 ||
      blockIndex! >= cell.childCount ||
      Number(cell.attrs["rowspan"] ?? 1) !== 1
    ) {
      valid = false;
      return;
    }
    const before = Array.from({ length: blockIndex! }, (_, childIndex) => cell.child(childIndex));
    const after = Array.from({ length: cell.childCount - blockIndex! }, (_, childIndex) => cell.child(blockIndex! + childIndex));
    try {
      firstCells.push(cell.type.createChecked(cell.attrs, before, cell.marks));
      secondCells.push(cell.type.createChecked(cell.attrs, after, cell.marks));
    } catch {
      valid = false;
    }
  });

  if (!valid || firstCells.length !== row.childCount || secondCells.length !== row.childCount) return null;
  try {
    return [
      row.type.createChecked(row.attrs, firstCells, row.marks),
      row.type.createChecked(row.attrs, secondCells, row.marks),
    ];
  } catch {
    return null;
  }
}

/**
 * Choisit une frontière de blocs indépendante pour chaque cellule à partir
 * des hauteurs mesurées dans le DOM. Chaque fragment conserve au moins un bloc
 * par cellule ; les cellules trop courtes ou les mesures invalides font refuser
 * la coupure plutôt que de créer une rangée vide.
 */
export function findWriterTableRowBlockBoundaries(
  blockHeightsByCell: readonly (readonly number[])[],
  availableHeight: number,
): number[] | null {
  if (!Number.isFinite(availableHeight) || availableHeight <= 0 || blockHeightsByCell.length === 0) return null;
  const boundaries: number[] = [];
  for (const heights of blockHeightsByCell) {
    if (heights.length < 2 || heights.some(height => !Number.isFinite(height) || height < 0)) return null;
    let consumed = 0;
    let boundary = 0;
    for (let index = 0; index < heights.length - 1; index += 1) {
      consumed += heights[index]!;
      if (consumed <= availableHeight) boundary = index + 1;
      else break;
    }
    if (boundary < 1 || boundary >= heights.length) return null;
    boundaries.push(boundary);
  }
  return boundaries;
}

/** Compatibilité : même frontière de blocs dans toutes les cellules. */
export function splitWriterTableRowAtBlockBoundary(
  row: import("@tiptap/pm/model").Node,
  blockIndex: number,
): [import("@tiptap/pm/model").Node, import("@tiptap/pm/model").Node] | null {
  return splitWriterTableRowAtCellBlockBoundaries(
    row,
    Array.from({ length: row.childCount }, () => blockIndex),
  );
}
