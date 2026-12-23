import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Editor } from "@tiptap/react";

type Rect = { top: number; left: number; width: number; height: number };
type Crop = { top: number; right: number; bottom: number; left: number };
type Drag = { corner: "nw" | "ne" | "se" | "sw"; x: number; y: number; rect: Rect; crop: Crop };

const parseCrop = (value: unknown): Crop => {
  const parts = String(value || "0,0,0,0").split(",").map(Number);
  return {
    top: Math.max(0, Math.min(45, parts[0] || 0)),
    right: Math.max(0, Math.min(45, parts[1] || 0)),
    bottom: Math.max(0, Math.min(45, parts[2] || 0)),
    left: Math.max(0, Math.min(45, parts[3] || 0)),
  };
};
const serializeCrop = (crop: Crop) => [crop.top, crop.right, crop.bottom, crop.left].map(v => Math.round(v * 10) / 10).join(",");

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
    // Mesurer la vraie table, jamais son wrapper extensible : sur mobile le wrapper
    // peut occuper toute la largeur de la page et éloigner les commandes des cellules.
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
      if (!active) return;
      const dx = (event.clientX - active.x) / Math.max(1, active.rect.width) * 100;
      const dy = (event.clientY - active.y) / Math.max(1, active.rect.height) * 100;
      const crop = { ...active.crop };
      if (active.corner === "nw" || active.corner === "sw") crop.left = Math.max(0, Math.min(45, active.crop.left + dx));
      if (active.corner === "ne" || active.corner === "se") crop.right = Math.max(0, Math.min(45, active.crop.right - dx));
      if (active.corner === "nw" || active.corner === "ne") crop.top = Math.max(0, Math.min(45, active.crop.top + dy));
      if (active.corner === "sw" || active.corner === "se") crop.bottom = Math.max(0, Math.min(45, active.crop.bottom - dy));
      if (crop.left + crop.right >= 90 || crop.top + crop.bottom >= 90) return;
      editor.chain().focus().updateAttributes("image", { writerCrop: serializeCrop(crop) }).run();
      refresh();
    };
    const up = () => {
      drag.current = null;
      const selection = editor.state.selection as any;
      const attrs = selection.node?.type?.name === "image" ? selection.node.attrs : null;
      const crop = parseCrop(attrs?.writerCrop);
      if (!attrs?.src || crop.top + crop.right + crop.bottom + crop.left === 0) return;
      void (async () => {
        try {
          const source = new Image();
          source.crossOrigin = "anonymous";
          source.src = String(attrs.src);
          await source.decode();
          const sx = source.naturalWidth * crop.left / 100;
          const sy = source.naturalHeight * crop.top / 100;
          const width = source.naturalWidth * (1 - (crop.left + crop.right) / 100);
          const height = source.naturalHeight * (1 - (crop.top + crop.bottom) / 100);
          if (width < 1 || height < 1) return;
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(width));
          canvas.height = Math.max(1, Math.round(height));
          const context = canvas.getContext("2d");
          if (!context) return;
          context.drawImage(source, sx, sy, width, height, 0, 0, canvas.width, canvas.height);
          editor.chain().focus().updateAttributes("image", { src: canvas.toDataURL("image/png"), writerCrop: "0,0,0,0", writerOriginalSrc: attrs.writerOriginalSrc || attrs.src }).run();
          refresh();
        } catch {
          // Les sources externes qui interdisent Canvas restent rognées visuellement et gardent leurs réglages.
        }
      })();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [editor, refresh, imageRect]);

  const startCrop = (corner: Drag["corner"], event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!editor || !imageRect) return;
    event.preventDefault();
    event.stopPropagation();
    const selection = editor.state.selection as any;
    const crop = parseCrop(selection.node?.attrs?.writerCrop);
    drag.current = { corner, x: event.clientX, y: event.clientY, rect: imageRect, crop };
  };

  const imageSelection = Boolean(editor && (editor.state.selection as any).node?.type?.name === "image");
  return (
    <>
      {imageRect && imageSelection && (
        <div className="writer-paper-image-handles" style={{ top: imageRect.top, left: imageRect.left, width: imageRect.width, height: imageRect.height }}>
          {(["nw", "ne", "se", "sw"] as const).map(corner => (
            <button key={corner} type="button" className={`writer-image-crop-handle writer-image-crop-${corner}`} aria-label={`Rogner l’image depuis le coin ${corner}`} title="Faire glisser pour rogner" onPointerDown={event => startCrop(corner, event)} />
          ))}
          <div className="writer-image-inline-tools" onPointerDown={event => event.preventDefault()}>
            <button type="button" aria-label="Tourner l’image à gauche" title="Tourner à gauche" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { writerRotation: (Number(a.writerRotation) || 0) - 90 }).run(); }}>↶</button>
            <button type="button" aria-label="Tourner l’image à droite" title="Tourner à droite" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { writerRotation: (Number(a.writerRotation) || 0) + 90 }).run(); }}>↷</button>
            <button type="button" aria-label="Réduire l’image" title="Réduire" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { width: Math.max(80, (Number(a.width) || imageRect.width) - 40) }).run(); }}>−</button>
            <button type="button" aria-label="Agrandir l’image" title="Agrandir" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (a) editor?.chain().focus().updateAttributes("image", { width: Math.min(1600, (Number(a.width) || imageRect.width) + 40) }).run(); }}>+</button>
            <button type="button" aria-label="Annuler le rognage" title="Annuler le rognage" onClick={() => { const a = (editor?.state.selection as any)?.node?.attrs; if (!a) return; editor?.chain().focus().updateAttributes("image", { src: a.writerOriginalSrc || a.src, writerCrop: "0,0,0,0", writerOriginalSrc: null }).run(); }}>Annuler rognage</button>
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
