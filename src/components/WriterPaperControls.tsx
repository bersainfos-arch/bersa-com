import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { expandWriterTableGrid, findWriterTableCellOrigin } from "../lib/writer-table-overlay";

type TableControlAnchor = Readonly<{ index: number; top: number; left: number }>;

export function WriterPaperControls({ editor }: { editor: Editor | null }) {
  const [rowAnchor, setRowAnchor] = useState<TableControlAnchor | null>(null);
  const [columnAnchor, setColumnAnchor] = useState<TableControlAnchor | null>(null);
  const tableCells = useRef<Array<Array<HTMLTableCellElement | undefined>>>([]);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);

  const refresh = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const selection = editor.state.selection;
    const $from = selection.$from;
    let tableElement: HTMLTableElement | null = null;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== "table") continue;
      const tableNode = editor.view.nodeDOM($from.before(depth));
      const candidate = tableNode instanceof HTMLElement
        ? (tableNode.matches("table") ? tableNode : tableNode.querySelector("table"))
        : null;
      if (candidate instanceof HTMLTableElement) tableElement = candidate;
      break;
    }

    if (!tableElement) {
      tableCells.current = [];
      hostRef.current?.remove();
      hostRef.current = null;
      setPortalTarget(null);
      setRowAnchor(null);
      setColumnAnchor(null);
      return;
    }

    const tableHost = tableElement.closest<HTMLElement>(".tableWrapper") ?? tableElement.parentElement;
    if (!tableHost) return;
    if (hostRef.current?.parentElement !== tableHost) {
      hostRef.current?.remove();
      const host = document.createElement("div");
      host.className = "writer-table-controls-host";
      if (getComputedStyle(tableHost).position === "static") tableHost.style.position = "relative";
      tableHost.append(host);
      hostRef.current = host;
      setPortalTarget(host);
    }

    const host = hostRef.current;
    if (!host) return;
    const domRows = Array.from(tableElement.rows);
    const rows = domRows.map(row => Array.from(row.cells));
    const rowGroupEnds = domRows.map((row, index) => {
      const nextGroupRow = domRows.findIndex((candidate, candidateIndex) => candidateIndex > index && candidate.parentElement !== row.parentElement);
      return nextGroupRow < 0 ? domRows.length : nextGroupRow;
    });
    const grid = expandWriterTableGrid(rows, cell => ({ colSpan: cell.colSpan, rowSpan: cell.rowSpan }), rowGroupEnds);
    tableCells.current = grid;

    // Les commandes suivent uniquement la cellule active : une paire pour sa ligne
    // et une paire pour sa colonne, au lieu de répéter des boutons sur tout le tableau.
    let activeCell: HTMLTableCellElement | null = null;
    try {
      const at = editor.view.domAtPos(selection.from);
      const target = at.node instanceof HTMLElement ? at.node : at.node.parentElement;
      activeCell = target?.closest("td, th") as HTMLTableCellElement | null;
    } catch {
      activeCell = null;
    }
    if (!activeCell || !tableElement.contains(activeCell)) {
      activeCell = tableElement.querySelector<HTMLTableCellElement>("td.selectedCell, th.selectedCell")
        ?? tableElement.rows[0]?.cells[0]
        ?? null;
    }
    if (!activeCell) {
      setRowAnchor(null);
      setColumnAnchor(null);
      return;
    }

    const rowIndex = activeCell.parentElement instanceof HTMLTableRowElement
      ? activeCell.parentElement.rowIndex
      : -1;
    const columnIndex = findWriterTableCellOrigin(
      grid,
      Math.max(0, rowIndex),
      0,
      cell => cell.parentElement instanceof HTMLTableRowElement ? cell.parentElement.rowIndex : null,
    ) === activeCell
      ? Math.max(0, grid[Math.max(0, rowIndex)]?.indexOf(activeCell) ?? 0)
      : Math.max(0, grid[Math.max(0, rowIndex)]?.indexOf(activeCell) ?? 0);

    const hostRect = host.getBoundingClientRect();
    const tableRect = tableElement.getBoundingClientRect();
    const rowRect = activeCell.parentElement!.getBoundingClientRect();
    const cellRect = activeCell.getBoundingClientRect();
    const size = 27;
    setRowAnchor({
      index: Math.max(0, rowIndex),
      top: rowRect.top - hostRect.top + (rowRect.height - size * 2 - 2) / 2,
      left: tableRect.left - hostRect.left - size - 4,
    });
    setColumnAnchor({
      index: columnIndex,
      top: tableRect.top - hostRect.top - size - 4,
      left: cellRect.left - hostRect.left + (cellRect.width - size * 2 - 2) / 2,
    });
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    refresh();
    editor.on("selectionUpdate", refresh);
    editor.on("transaction", refresh);
    window.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", refresh);
    return () => {
      hostRef.current?.remove();
      hostRef.current = null;
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", refresh);
      window.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", refresh);
    };
  }, [editor, refresh]);

  const focusTableCell = (rowIndex: number, columnIndex = 0, findColumnOrigin = false): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const cell = findWriterTableCellOrigin(
      tableCells.current,
      rowIndex,
      columnIndex,
      candidate => candidate.parentElement instanceof HTMLTableRowElement
        ? candidate.parentElement.rowIndex
        : null,
      findColumnOrigin,
    );
    if (!cell || !editor.view.dom.contains(cell)) return false;
    try {
      const position = editor.view.posAtDOM(cell, 0);
      editor.chain().focus().setTextSelection(position + 1).run();
      return true;
    } catch {
      return false;
    }
  };

  if (!portalTarget || !editor?.isActive("table") || (!rowAnchor && !columnAnchor)) return null;
  return createPortal(
    <>
      {rowAnchor && (
        <div className="writer-paper-table-controls writer-table-row-controls" style={{ top: rowAnchor.top, left: rowAnchor.left }}>
          <button type="button" aria-label="Ajouter une ligne après la ligne active" title="Ajouter une ligne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(rowAnchor.index)) editor.chain().focus().addRowAfter().run(); }}>+</button>
          <button type="button" aria-label="Supprimer la ligne active" title="Supprimer cette ligne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(rowAnchor.index)) editor.chain().focus().deleteRow().run(); }}>−</button>
        </div>
      )}
      {columnAnchor && (
        <div className="writer-paper-table-controls writer-table-column-controls" style={{ top: columnAnchor.top, left: columnAnchor.left }}>
          <button type="button" aria-label="Ajouter une colonne après la colonne active" title="Ajouter une colonne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, columnAnchor.index, true)) editor.chain().focus().addColumnAfter().run(); }}>+</button>
          <button type="button" aria-label="Supprimer la colonne active" title="Supprimer cette colonne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, columnAnchor.index, true)) editor.chain().focus().deleteColumn().run(); }}>−</button>
        </div>
      )}
    </>,
    portalTarget,
  );
}
