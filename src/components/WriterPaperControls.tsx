import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Minus, ArrowUp, ArrowDown } from "lucide-react";
import type { Editor } from "@tiptap/react";
import { expandWriterTableGrid, findWriterTableCellOrigin } from "../lib/writer-table-overlay";

type TableControlAnchor = Readonly<{ top: number; left: number; width: number; height: number; rows: number; columns: number; rowControls: readonly Readonly<{ index: number; top: number }>[] }>;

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
    // Les commandes sont placées dans le conteneur commun de l’éditeur,
    // jamais dans le wrapper défilant du tableau ni dans une zone découpée.
    const editorHost = editor.view.dom.closest<HTMLElement>(".writer-paper-host")
      ?? editor.view.dom.closest<HTMLElement>(".writer-editor-content")
      ?? editor.view.dom.parentElement;
    const overlayHost = editorHost && editorHost !== document.body
      ? editorHost
      : tableHost?.parentElement ?? tableHost;
    if (!tableHost || !overlayHost) return;
    // Le contrôle ne doit pas être enfant du .tableWrapper : ce dernier utilise
    // overflow-x:auto et découpe les boutons placés aux coins du tableau.
    // On le porte sur le conteneur de contenu qui englobe le tableau.
    if (hostRef.current?.parentElement !== overlayHost) {
      hostRef.current?.remove();
      const host = document.createElement("div");
      host.className = "writer-table-controls-host";
      if (getComputedStyle(overlayHost).position === "static") overlayHost.style.position = "relative";
      overlayHost.append(host);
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

    const hostRect = host.getBoundingClientRect();
    const tableRect = tableElement.getBoundingClientRect();
    // Les quatre commandes sont ancrées aux quatre coins du tableau,
    // dans le repère CSS local du papier (indépendant du zoom d'affichage).
    const screenScale = hostRect.width / (host.offsetWidth || 1) || 1;
    setAnchor({
      top: (tableRect.top - hostRect.top) / screenScale,
      left: (tableRect.left - hostRect.left) / screenScale,
      width: tableRect.width / screenScale,
      height: tableRect.height / screenScale,
      rows: domRows.length,
      columns: Math.max(1, ...grid.map(row => row.length)),
      rowControls: domRows.map((row, index) => ({
        index,
        top: (row.getBoundingClientRect().top - hostRect.top) / screenScale
          + row.getBoundingClientRect().height / screenScale / 2 - 13,
      })),
    });
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    refresh();
    editor.on("selectionUpdate", refresh);
    editor.on("transaction", refresh);
    editor.on("focus", refresh);
    editor.view.dom.addEventListener("pointerup", refresh);
    editor.view.dom.addEventListener("keyup", refresh);

    // Le tableau peut changer de géométrie sans transaction ProseMirror
    // (chargement d'image, police, réagencement responsive). Observer la feuille
    // et la racine de l'éditeur évite que les commandes restent à l'ancienne place.
    const geometryObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => refresh())
      : null;
    geometryObserver?.observe(editor.view.dom);
    const paperHost = editor.view.dom.closest<HTMLElement>(".writer-paper-host");
    if (paperHost) geometryObserver?.observe(paperHost);

    // Le redimensionnement natif de ProseMirror écoute les événements souris.
    // Sur mobile, on relaie uniquement les gestes qui commencent près d'une
    // bordure de cellule en événements souris équivalents : la logique native
    // de Table conserve ainsi les largeurs dans les attributs colwidth.
    let touchColumnResize: { pointerId: number; startX: number; edgeX: number } | null = null;
    const dispatchMouse = (
      type: string,
      target: EventTarget,
      event: PointerEvent,
      clientX = event.clientX,
    ) => {
      target.dispatchEvent(new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX,
        clientY: event.clientY,
        button: 0,
        buttons: type === "mouseup" ? 0 : 1,
      }));
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      // Un seul doigt pilote le redimensionnement à la fois : un second contact
      // ne doit pas remplacer l'identifiant du geste déjà commencé.
      if (touchColumnResize) return;
      const target = event.target instanceof Element ? event.target : null;
      const cell = target?.closest<HTMLTableCellElement>("td,th");
      if (!cell || !editor.view.dom.contains(cell)) return;
      const rect = cell.getBoundingClientRect();
      const edgeTolerance = 18;
      if (Math.abs(event.clientX - rect.right) > edgeTolerance) return;
      // Le moteur natif attend un contact presque exact avec la bordure.
      // On élargit la zone tactile en accrochant le départ au bord réel,
      // puis on conserve le déplacement relatif du doigt pendant le geste.
      const edgeX = rect.right - 1;
      event.preventDefault();
      event.stopPropagation();
      touchColumnResize = { pointerId: event.pointerId, startX: event.clientX, edgeX };
      dispatchMouse("mousemove", cell, event, edgeX);
      dispatchMouse("mousedown", cell, event, edgeX);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (touchColumnResize?.pointerId !== event.pointerId) return;
      event.preventDefault();
      const clientX = touchColumnResize.edgeX + (event.clientX - touchColumnResize.startX);
      const hit = document.elementFromPoint(clientX, event.clientY);
      const target = hit && editor.view.dom.contains(hit) ? hit : editor.view.dom;
      dispatchMouse("mousemove", target, event, clientX);
    };
    const finishPointerResize = (event: PointerEvent) => {
      if (touchColumnResize?.pointerId !== event.pointerId) return;
      const clientX = touchColumnResize.edgeX + (event.clientX - touchColumnResize.startX);
      dispatchMouse("mouseup", editor.view.dom, event, clientX);
      touchColumnResize = null;
      refresh();
    };
    editor.view.dom.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, { capture: true, passive: false });
    window.addEventListener("pointerup", finishPointerResize, true);
    window.addEventListener("pointercancel", finishPointerResize, true);
    window.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", refresh);
    return () => {
      hostRef.current?.remove();
      hostRef.current = null;
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", refresh);
      editor.off("focus", refresh);
      editor.view.dom.removeEventListener("pointerup", refresh);
      editor.view.dom.removeEventListener("keyup", refresh);
      geometryObserver?.disconnect();
      editor.view.dom.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", finishPointerResize, true);
      window.removeEventListener("pointercancel", finishPointerResize, true);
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

  const moveTableRow = (rowIndex: number, direction: -1 | 1) => {
    if (!editor || editor.isDestroyed) return;
    const row = tableRows.current[rowIndex];
    const sibling = direction < 0 ? row?.previousElementSibling : row?.nextElementSibling;
    if (!(row instanceof HTMLTableRowElement) || !(sibling instanceof HTMLTableRowElement)) return;
    // Ne jamais déplacer une ligne entre THEAD, TBODY ou TFOOT : les groupes
    // ont une sémantique HTML distincte et peuvent contenir des rowspans.
    if (row.parentElement !== sibling.parentElement) return;
    try {
      const from = editor.view.posAtDOM(row, 0);
      const target = editor.view.posAtDOM(sibling, 0);
      const rowNode = editor.state.doc.nodeAt(from);
      const targetNode = editor.state.doc.nodeAt(target);
      if (rowNode?.type.name !== "tableRow" || targetNode?.type.name !== "tableRow") return;
      let transaction = editor.state.tr;
      transaction = transaction.delete(from, from + rowNode.nodeSize);
      const insertAt = direction < 0
        ? target
        : target - rowNode.nodeSize + targetNode.nodeSize;
      transaction = transaction.insert(insertAt, rowNode);
      editor.view.dispatch(transaction.scrollIntoView());
      requestAnimationFrame(refresh);
    } catch {
      // Une position DOM devenue obsolète pendant un geste ne doit pas
      // corrompre le document : on laisse la ligne à sa place.
      refresh();
    }
  };

  // L’ancre n’existe que lorsqu’une cellule d’un tableau est réellement ciblée.
  // Ne pas dépendre de isActive("table"), parfois faux avec les sélections tactiles.
  if (!editor || !portalTarget || !anchor) return null;
  return createPortal(
    <div
      className="writer-paper-table-controls writer-table-corner-controls"
      style={{ top: anchor.top, left: anchor.left, width: anchor.width, height: anchor.height }}
      aria-label="Commandes aux quatre coins du tableau"
    >
      <button className="writer-table-corner writer-table-corner-top-left" type="button" aria-label="Ajouter une ligne au début du tableau" title="Ajouter une ligne au début" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, 0)) editor.chain().focus().addRowBefore().run(); }}><Plus aria-hidden="true" /></button>
      <button className="writer-table-corner writer-table-corner-top-right" type="button" aria-label="Ajouter une colonne à droite du tableau" title="Ajouter une colonne à droite" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.columns - 1, true)) editor.chain().focus().addColumnAfter().run(); }}><Plus aria-hidden="true" /></button>
      <button className="writer-table-corner writer-table-corner-bottom-left" type="button" aria-label="Supprimer la dernière ligne du tableau" title="Supprimer la dernière ligne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(anchor.rows - 1, 0)) editor.chain().focus().deleteRow().run(); }}><Minus aria-hidden="true" /></button>
      <button className="writer-table-corner writer-table-corner-bottom-right" type="button" aria-label="Supprimer la dernière colonne du tableau" title="Supprimer la dernière colonne" onPointerDown={e => e.preventDefault()} onClick={() => { if (focusTableCell(0, anchor.columns - 1, true)) editor.chain().focus().deleteColumn().run(); }}><Minus aria-hidden="true" /></button>
      {anchor.rowControls.map(({ index, top }) => (
        <span className="writer-table-row-move" key={index} style={{ top, left: -18 }}>
          <button type="button" aria-label={`Déplacer la ligne ${index + 1} vers le haut`} title="Déplacer la ligne vers le haut" disabled={index === 0 || tableRows.current[index - 1]?.parentElement !== tableRows.current[index]?.parentElement} onPointerDown={e => e.preventDefault()} onClick={() => moveTableRow(index, -1)}><ArrowUp aria-hidden="true" /></button>
          <button type="button" aria-label={`Déplacer la ligne ${index + 1} vers le bas`} title="Déplacer la ligne vers le bas" disabled={index === anchor.rows - 1 || tableRows.current[index + 1]?.parentElement !== tableRows.current[index]?.parentElement} onPointerDown={e => e.preventDefault()} onClick={() => moveTableRow(index, 1)}><ArrowDown aria-hidden="true" /></button>
        </span>
      ))}
    </div>,
    portalTarget,
  );
}
