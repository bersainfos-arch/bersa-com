import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Editor } from "@tiptap/react";
import {
  parseWriterCrop,
  serializeWriterCrop,
  updateWriterCropFromDrag,
  normalizeWriterCrop,
  type WriterCropHandle,
} from "../lib/writer-image-model";
import { buildWriterTableOverlay, expandWriterTableGrid, type WriterTableAnchor } from "../lib/writer-table-overlay";

type Rect = { top: number; left: number; width: number; height: number };
type Drag = { handle: WriterCropHandle; x: number; y: number; rect: Rect; crop: ReturnType<typeof parseWriterCrop> };

const CROP_HANDLES: readonly WriterCropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function WriterPaperControls({ editor }: { editor: Editor | null }) {
  const [imageRect, setImageRect] = useState<Rect | null>(null);
  const [tableRows, setTableRows] = useState<readonly WriterTableAnchor[]>([]);
  const [tableColumns, setTableColumns] = useState<readonly WriterTableAnchor[]>([]);
  const tableCells = useRef<Array<Array<HTMLTableCellElement | undefined>>>([]);
  const drag = useRef<Drag | null>(null);

  const refresh = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const selection = editor.state.selection;
    let image: HTMLElement | null = null;
    if ((selection as any).node?.type?.name === "image") {
      image = editor.view.nodeDOM(selection.from) as HTMLElement | null;
      if (image && image.tagName !== "IMG") image = image.querySelector("img");
    }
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
    setImageRect(image ? (() => { const r = image!.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; })() : null);
    if (tableElement) {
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
        // Une cellule fusionnée occupe plusieurs cases logiques : répartir sa
        // géométrie évite de superposer les commandes de colonnes/lignes.
        const startColumn = row.indexOf(cell);
        const startRow = grid.findIndex(candidate => candidate.includes(cell));
        const colSpan = Math.max(1, cell.colSpan);
        const rowSpan = Math.max(1, grid.reduce((count, logicalRow) => count + Number(logicalRow.includes(cell)), 0));
        return {
          top: r.top + (rowIndex - startRow) * r.height / rowSpan,
          left: r.left + (columnIndex - startColumn) * r.width / colSpan,
          width: r.width / colSpan,
          height: r.height / rowSpan,
        };
      }));
      const overlay = buildWriterTableOverlay(measured, { width: window.innerWidth, height: window.innerHeight });
      setTableRows(overlay.rowAnchors);
      setTableColumns(overlay.columnAnchors);
    } else {
      tableCells.current = [];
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
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", refresh);
      window.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", refresh);
    };
  }, [editor, refresh]);

  useEffect(() => {
    if (!editor) return;
    const move = (event: PointerEvent) => {
      const active = drag.current;
      if (!active || editor.isDestroyed) return;
      const dx = (event.clientX - active.x) / Math.max(1, active.rect.width) * 100;
      const dy = (event.clientY - active.y) / Math.max(1, active.rect.height) * 100;
      const crop = updateWriterCropFromDrag(active.crop, active.handle, dx, dy);
      editor.chain().focus().updateAttributes("image", { writerCrop: serializeWriterCrop(crop) }).run();
      refresh();
    };
    const finish = () => { drag.current = null; };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [editor, refresh]);

  const startCrop = (handle: WriterCropHandle, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!editor || !imageRect) return;
    event.preventDefault();
    event.stopPropagation();
    const selection = editor.state.selection as any;
    drag.current = {
      handle,
      x: event.clientX,
      y: event.clientY,
      rect: imageRect,
      crop: parseWriterCrop(selection.node?.attrs?.writerCrop),
    };
  };

  const focusTableCell = (rowIndex: number, columnIndex = 0, findColumnOrigin = false): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const grid = tableCells.current;
    const startsInRow = (cell: HTMLTableCellElement | undefined, row: number) =>
      Boolean(cell && cell.parentElement instanceof HTMLTableRowElement && cell.parentElement.rowIndex === row);
    let cell: HTMLTableCellElement | undefined;

    if (findColumnOrigin) {
      // Une colonne logique peut être couverte par un rowspan dans la première
      // ligne. Chercher la première cellule qui commence réellement dans une ligne.
      for (let row = 0; row < grid.length; row += 1) {
        const candidate = grid[row]?.[columnIndex];
        if (startsInRow(candidate, row)) {
          cell = candidate;
          break;
        }
      }
    } else {
      // Pour une commande de ligne, ne jamais retomber sur une cellule dont
      // l'origine est dans une autre ligne : add/deleteRow agirait au mauvais endroit.
      cell = (grid[rowIndex] ?? []).find(candidate => startsInRow(candidate, rowIndex));
    }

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

  const selectedImageAttrs = (editor?.state.selection as any)?.node?.type?.name === "image"
    ? (editor?.state.selection as any).node.attrs
    : null;
  const activeCrop = normalizeWriterCrop(parseWriterCrop(selectedImageAttrs?.writerCrop));
  const imageSelection = Boolean(selectedImageAttrs);
  const tableSelection = Boolean(editor?.isActive("table"));
  return (
    <>
      {imageRect && imageSelection && (
        <div className="writer-paper-image-handles" style={{ top: imageRect.top, left: imageRect.left, width: imageRect.width, height: imageRect.height }}>
          <div className="writer-image-crop-region" style={{ top: `${activeCrop.top}%`, right: `${activeCrop.right}%`, bottom: `${activeCrop.bottom}%`, left: `${activeCrop.left}%` }}>
            <div className="writer-image-crop-frame" aria-hidden="true" />
            {CROP_HANDLES.map(handle => (
              <button key={handle} type="button" className={`writer-image-crop-handle writer-image-crop-${handle}`} aria-label={`Rogner l’image depuis ${handle}`} title="Faire glisser pour rogner" onPointerDown={event => startCrop(handle, event)} />
            ))}
          </div>
          <div className="writer-image-inline-tools" onPointerDown={event => event.preventDefault()}>
            <button type="button" aria-label="Tourner l’image à gauche" title="Tourner à gauche" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { writerRotation: (Number(a.writerRotation) || 0) - 90 }).run(); }}>↶</button>
            <button type="button" aria-label="Tourner l’image à droite" title="Tourner à droite" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { writerRotation: (Number(a.writerRotation) || 0) + 90 }).run(); }}>↷</button>
            <button type="button" aria-label="Réduire l’image" title="Réduire" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { width: Math.max(80, (Number(a.width) || imageRect.width) - 40) }).run(); }}>−</button>
            <button type="button" aria-label="Agrandir l’image" title="Agrandir" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { width: Math.min(1600, (Number(a.width) || imageRect.width) + 40) }).run(); }}>+</button>
            <button type="button" aria-label="Annuler le rognage" title="Annuler le rognage" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { writerCrop: "0,0,0,0" }).run(); }}>Annuler rognage</button>
          </div>
        </div>
      )}
      {tableSelection && tableRows.map(anchor => (
        <div key={`row-${anchor.index}`} className="writer-paper-table-controls writer-table-row-controls" style={{ top: anchor.top, left: anchor.left }}>
          <button type="button" aria-label={`Ajouter une ligne après la ligne ${anchor.index + 1}`} title="Ajouter une ligne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.index)) editor?.chain().focus().addRowAfter().run(); }}>+</button>
          <button type="button" aria-label={`Supprimer la ligne ${anchor.index + 1}`} title="Supprimer cette ligne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.index)) editor?.chain().focus().deleteRow().run(); }}>−</button>
        </div>
      ))}
      {tableSelection && tableColumns.map(anchor => (
        <div key={`column-${anchor.index}`} className="writer-paper-table-controls writer-table-column-controls" style={{ top: anchor.top, left: anchor.left }}>
          <button type="button" aria-label={`Ajouter une colonne après la colonne ${anchor.index + 1}`} title="Ajouter une colonne après" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.index, true)) editor?.chain().focus().addColumnAfter().run(); }}>+</button>
          <button type="button" aria-label={`Supprimer la colonne ${anchor.index + 1}`} title="Supprimer cette colonne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.index, true)) editor?.chain().focus().deleteColumn().run(); }}>−</button>
        </div>
      ))}
    </>
  );
}
