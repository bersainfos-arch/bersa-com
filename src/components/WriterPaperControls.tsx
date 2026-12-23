import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { buildWriterTableOverlay, expandWriterTableGrid, findWriterTableCellOrigin, type WriterTableAnchor } from "../lib/writer-table-overlay";

export function WriterPaperControls({ editor }: { editor: Editor | null }) {
  const [tableRows, setTableRows] = useState<readonly WriterTableAnchor[]>([]);
  const [tableColumns, setTableColumns] = useState<readonly WriterTableAnchor[]>([]);
  const tableCells = useRef<Array<Array<HTMLTableCellElement | undefined>>>([]);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const hostRef = useRef<HTMLElement | null>(null);

  const refresh = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const selection = editor.state.selection;
    let tableElement: HTMLTableElement | null = null;
    const $from = selection.$from;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== "table") continue;
      const tableNode = editor.view.nodeDOM($from.before(depth));
      const candidate = tableNode instanceof HTMLElement
        ? (tableNode.matches("table") ? tableNode : tableNode.querySelector("table"))
        : null;
      if (candidate instanceof HTMLTableElement) tableElement = candidate;
      break;
    }
    if (tableElement) {
      const tableHost = tableElement.closest<HTMLElement>(".tableWrapper") ?? tableElement.parentElement;
      if (tableHost && hostRef.current?.parentElement !== tableHost) {
        hostRef.current?.remove();
        const host = document.createElement("div");
        host.className = "writer-table-controls-host";
        if (getComputedStyle(tableHost).position === "static") tableHost.style.position = "relative";
        tableHost.append(host);
        hostRef.current = host;
        setPortalTarget(host);
      }
      const domRows = Array.from(tableElement.rows);
      const rows = domRows.map(row => Array.from(row.cells));
      const rowGroupEnds = domRows.map((row, index) => {
        const nextGroupRow = domRows.findIndex((candidate, candidateIndex) => candidateIndex > index && candidate.parentElement !== row.parentElement);
        return nextGroupRow < 0 ? domRows.length : nextGroupRow;
      });
      const grid = expandWriterTableGrid(rows, cell => ({ colSpan: cell.colSpan, rowSpan: cell.rowSpan }), rowGroupEnds);
      tableCells.current = grid;
      const measured = grid.map((row, rowIndex) => row.map((cell, columnIndex) => {
        if (!cell) return null;
        const r = cell.getBoundingClientRect();
        const hostRect = tableHost?.getBoundingClientRect();
        // Une cellule fusionnée occupe plusieurs cases logiques : répartir sa
        // géométrie évite de superposer les commandes de colonnes/lignes.
        const startColumn = row.indexOf(cell);
        const startRow = grid.findIndex(candidate => candidate.includes(cell));
        const colSpan = Math.max(1, cell.colSpan);
        const rowSpan = Math.max(1, grid.reduce((count, logicalRow) => count + Number(logicalRow.includes(cell)), 0));
        return {
          top: r.top - (hostRect?.top ?? 0) + (rowIndex - startRow) * r.height / rowSpan,
          left: r.left - (hostRect?.left ?? 0) + (columnIndex - startColumn) * r.width / colSpan,
          width: r.width / colSpan,
          height: r.height / rowSpan,
        };
      }));
      const overlay = buildWriterTableOverlay(measured, { width: tableHost?.clientWidth ?? window.innerWidth, height: tableHost?.clientHeight ?? window.innerHeight });
      setTableRows(overlay.rowAnchors);
      setTableColumns(overlay.columnAnchors);
    } else {
      tableCells.current = [];
      hostRef.current?.remove();
      hostRef.current = null;
      setPortalTarget(null);
      setTableRows([]);
      setTableColumns([]);
    }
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
      // A cell can disappear between the pointer event and the selection update.
      return false;
    }
  };

  const tableSelection = Boolean(editor?.isActive("table"));
  if (!portalTarget || !tableSelection) return null;
  return createPortal(
    <>
      {tableRows.map(anchor => (
        <div key={`row-${anchor.index}`} className="writer-paper-table-controls writer-table-row-controls" style={{ top: anchor.top, left: anchor.left }}>
          <button type="button" aria-label={`Ajouter une ligne après la ligne ${anchor.index + 1}`} title="Ajouter une ligne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.index)) editor?.chain().focus().addRowAfter().run(); }}>+</button>
          <button type="button" aria-label={`Supprimer la ligne ${anchor.index + 1}`} title="Supprimer cette ligne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.index)) editor?.chain().focus().deleteRow().run(); }}>−</button>
        </div>
      ))}
      {tableColumns.map(anchor => (
        <div key={`column-${anchor.index}`} className="writer-paper-table-controls writer-table-column-controls" style={{ top: anchor.top, left: anchor.left }}>
          <button type="button" aria-label={`Ajouter une colonne après la colonne ${anchor.index + 1}`} title="Ajouter une colonne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.index, true)) editor?.chain().focus().addColumnAfter().run(); }}>+</button>
          <button type="button" aria-label={`Supprimer la colonne ${anchor.index + 1}`} title="Supprimer cette colonne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.index, true)) editor?.chain().focus().deleteColumn().run(); }}>−</button>
        </div>
      ))}
    </>,
    portalTarget,
  );
}
