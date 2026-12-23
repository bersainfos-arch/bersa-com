import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { expandWriterTableGrid, findWriterTableCellOrigin } from "../lib/writer-table-overlay";

type TableControlAnchor = Readonly<{ row: number; column: number; top: number; left: number }>;

export function WriterPaperControls({ editor }: { editor: Editor | null }) {
  const [anchor, setAnchor] = useState<TableControlAnchor | null>(null);
  const tableCells = useRef<Array<Array<HTMLTableCellElement | undefined>>>([]);
  const tableRows = useRef<HTMLTableRowElement[]>([]);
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
      tableRows.current = [];
      hostRef.current?.remove();
      hostRef.current = null;
      setPortalTarget(null);
      setAnchor(null);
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
    // Les rangées auto-page-gap sont des décorations de pagination, pas des
    // rangées ProseMirror : les inclure décale les index des commandes de ligne.
    const domRows = Array.from(tableElement.rows).filter(row =>
      !row.classList.contains("auto-table-page-gap") && !row.classList.contains("auto-page-gap"),
    );
    tableRows.current = domRows;
    const rows = domRows.map(row => Array.from(row.cells));
    const rowGroupEnds = domRows.map((row, index) => {
      const nextGroupRow = domRows.findIndex((candidate, candidateIndex) => candidateIndex > index && candidate.parentElement !== row.parentElement);
      return nextGroupRow < 0 ? domRows.length : nextGroupRow;
    });
    const grid = expandWriterTableGrid(rows, cell => ({ colSpan: cell.colSpan, rowSpan: cell.rowSpan }), rowGroupEnds);
    tableCells.current = grid;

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
      setAnchor(null);
      return;
    }

    const row = activeCell.parentElement instanceof HTMLTableRowElement
      ? Math.max(0, domRows.indexOf(activeCell.parentElement))
      : 0;
    const column = Math.max(0, grid[Math.max(0, row)]?.indexOf(activeCell) ?? 0);
    const hostRect = host.getBoundingClientRect();
    const tableRect = tableElement.getBoundingClientRect();
    const cellRect = activeCell.getBoundingClientRect();
    const toolbarHeight = 29;
    // Convertir les coordonnées écran en unités CSS locales : le wrapper est
    // zoomé avec le papier, mais top/left restent exprimés dans son repère natif.
    const screenScale = hostRect.width / (host.offsetWidth || 1) || 1;
    const tableTop = (tableRect.top - hostRect.top) / screenScale;
    const tableLeft = (tableRect.left - hostRect.left) / screenScale;
    const tableRight = (tableRect.right - hostRect.left) / screenScale;
    const cellTop = (cellRect.top - hostRect.top) / screenScale;
    const cellLeft = (cellRect.left - hostRect.left) / screenScale;

    // Une seule barre compacte suit la cellule active. Elle reste collée au
    // tableau et regroupe les quatre opérations au lieu d'éparpiller deux panneaux.
    setAnchor({
      row: Math.max(0, row),
      column,
      top: Math.max(tableTop + 2, cellTop - toolbarHeight - 3),
      left: Math.max(tableLeft + 2, Math.min(cellLeft, tableRight - 150)),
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

  const focusTableCell = (rowIndex: number, columnIndex: number, findColumnOrigin = false): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const cell = findWriterTableCellOrigin(
      tableCells.current,
      rowIndex,
      columnIndex,
      candidate => candidate.parentElement instanceof HTMLTableRowElement
        ? tableRows.current.indexOf(candidate.parentElement)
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

  if (!portalTarget || !editor?.isActive("table") || !anchor) return null;
  return createPortal(
    <div className="writer-paper-table-controls writer-table-context-controls" style={{ top: anchor.top, left: anchor.left }}>
      <button type="button" aria-label="Ajouter une ligne après la ligne active" title="Ajouter une ligne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.row, 0)) editor.chain().focus().addRowAfter().run(); }}>L+</button>
      <button type="button" aria-label="Supprimer la ligne active" title="Supprimer la ligne active" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.row, 0)) editor.chain().focus().deleteRow().run(); }}>L−</button>
      <button type="button" aria-label="Ajouter une colonne après la colonne active" title="Ajouter une colonne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.column, true)) editor.chain().focus().addColumnAfter().run(); }}>C+</button>
      <button type="button" aria-label="Supprimer la colonne active" title="Supprimer la colonne active" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.column, true)) editor.chain().focus().deleteColumn().run(); }}>C−</button>
    </div>,
    portalTarget,
  );
}
