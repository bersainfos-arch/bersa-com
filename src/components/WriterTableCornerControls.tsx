import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";

type Anchor = { top: number; left: number; width: number; height: number } | null;

export function WriterTableCornerControls({ editor, hostRef }: {
  editor: Editor | null;
  hostRef: { current: HTMLDivElement | null };
}) {
  const [anchor, setAnchor] = useState<Anchor>(null);

  useEffect(() => {
    if (!editor) { setAnchor(null); return; }
    const update = () => {
      const host = hostRef.current;
      if (!host || !editor.isActive("table")) { setAnchor(null); return; }
      const { node } = editor.view.domAtPos(editor.state.selection.from);
      const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
      const cell = element?.closest("td, th") || editor.view.dom.querySelector("td.selectedCell, th.selectedCell");
      const table = cell?.closest("table");
      if (!table) { setAnchor(null); return; }
      const paper = host.getBoundingClientRect();
      const rect = table.getBoundingClientRect();
      setAnchor({
        top: rect.top - paper.top + host.scrollTop,
        left: rect.left - paper.left + host.scrollLeft,
        width: rect.width,
        height: rect.height,
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(editor.view.dom);
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    update();
    return () => {
      observer.disconnect();
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [editor, hostRef]);

  if (!editor || !anchor) return null;
  const action = (label: string, command: () => boolean) => (
    <button type="button" title={label} aria-label={label}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { if (command()) editor.view.focus(); }}>
      {label}
    </button>
  );
  const run = (command: () => boolean) => () => editor.chain().focus().command(({ tr, dispatch, state }) => {
    if (dispatch) dispatch(tr);
    return true;
  }).run() && command();

  return <div className="writer-table-corner-controls no-print" role="toolbar" aria-label="Commandes du tableau"
    style={{ top: anchor.top, left: anchor.left, width: anchor.width, height: anchor.height }}>
    <div className="writer-table-corner writer-table-corner-top-left">
      {action("＋ Ligne avant", run(() => editor.chain().focus().addRowBefore().run()))}
      {action("＋ Colonne avant", run(() => editor.chain().focus().addColumnBefore().run()))}
    </div>
    <div className="writer-table-corner writer-table-corner-top-right">
      {action("Supprimer le tableau", run(() => editor.chain().focus().deleteTable().run()))}
    </div>
    <div className="writer-table-corner writer-table-corner-bottom-left">
      {action("− Ligne", run(() => editor.chain().focus().deleteRow().run()))}
      {action("− Colonne", run(() => editor.chain().focus().deleteColumn().run()))}
    </div>
    <div className="writer-table-corner writer-table-corner-bottom-right">
      {action("＋ Ligne après", run(() => editor.chain().focus().addRowAfter().run()))}
      {action("＋ Colonne après", run(() => editor.chain().focus().addColumnAfter().run()))}
    </div>
  </div>;
}
