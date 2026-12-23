import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Editor } from "@tiptap/react";
import {
  parseWriterCrop,
  serializeWriterCrop,
  updateWriterCropFromDrag,
  normalizeWriterCrop,
  type WriterCropHandle,
} from "../lib/writer-image-model";

type Rect = { top: number; left: number; width: number; height: number };
type Drag = { handle: WriterCropHandle; x: number; y: number; rect: Rect; crop: ReturnType<typeof parseWriterCrop> };

const CROP_HANDLES: readonly WriterCropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function WriterPaperControls({ editor }: { editor: Editor | null }) {
  const [imageRect, setImageRect] = useState<Rect | null>(null);
  const [tableRect, setTableRect] = useState<Rect | null>(null);
  const drag = useRef<Drag | null>(null);

  const refresh = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const selection = editor.state.selection;
    let image: HTMLElement | null = null;
    if ((selection as any).node?.type?.name === "image") {
      image = editor.view.nodeDOM(selection.from) as HTMLElement | null;
      if (image && image.tagName !== "IMG") image = image.querySelector("img");
    }
    const tableAnchor = editor.view.dom.ownerDocument.getSelection()?.anchorNode;
    let tableElement = (tableAnchor?.nodeType === 1 ? tableAnchor as Element : tableAnchor?.parentElement)?.closest("table") as HTMLTableElement | null;
    if (!tableElement) tableElement = editor.view.dom.querySelector("td.selectedCell, th.selectedCell")?.closest("table") as HTMLTableElement | null;
    if (!tableElement && editor.isActive("table")) tableElement = editor.view.dom.querySelector("table");
    setImageRect(image ? (() => { const r = image!.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; })() : null);
    setTableRect(tableElement ? (() => { const r = tableElement!.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; })() : null);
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

  const selectedImageAttrs = (editor?.state.selection as any)?.node?.type?.name === "image"
    ? (editor?.state.selection as any).node.attrs
    : null;
  const activeCrop = normalizeWriterCrop(parseWriterCrop(selectedImageAttrs?.writerCrop));
  const imageSelection = Boolean(selectedImageAttrs);
  return (
    <>
      {imageRect && imageSelection && (
        <div className="writer-paper-image-handles" style={{ top: imageRect.top, left: imageRect.left, width: imageRect.width, height: imageRect.height }}>
          <div
            className="writer-image-crop-region"
            style={{
              top: `${activeCrop.top}%`,
              right: `${activeCrop.right}%`,
              bottom: `${activeCrop.bottom}%`,
              left: `${activeCrop.left}%`,
            }}
          >
            <div className="writer-image-crop-frame" aria-hidden="true" />
            {CROP_HANDLES.map(handle => (
              <button
                key={handle}
                type="button"
                className={`writer-image-crop-handle writer-image-crop-${handle}`}
                aria-label={`Rogner l’image depuis ${handle}`}
                title="Faire glisser pour rogner"
                onPointerDown={event => startCrop(handle, event)}
              />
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
      {tableRect && editor?.isActive("table") && (
        <>
          <div className="writer-paper-table-controls writer-table-row-controls" style={{ top: Math.max(4, Math.min(tableRect.top + tableRect.height / 2 - 32, window.innerHeight - 68)), left: Math.max(4, Math.min(tableRect.left - 36, window.innerWidth - 68)) }}>
            <button type="button" aria-label="Ajouter une ligne" title="Ajouter une ligne" onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addRowAfter().run()}>+</button>
            <button type="button" aria-label="Retirer une ligne" title="Retirer une ligne" onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteRow().run()}>−</button>
          </div>
          <div className="writer-paper-table-controls writer-table-column-controls" style={{ top: Math.max(4, Math.min(tableRect.top - 36, window.innerHeight - 68)), left: Math.max(4, Math.min(tableRect.left + tableRect.width - 68, window.innerWidth - 68)) }}>
            <button type="button" aria-label="Ajouter une colonne" title="Ajouter une colonne" onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addColumnAfter().run()}>+</button>
            <button type="button" aria-label="Retirer une colonne" title="Retirer une colonne" onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteColumn().run()}>−</button>
          </div>
        </>
      )}
    </>
  );
}
