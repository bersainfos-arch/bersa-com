import { useEffect, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { DOMParser as ProseMirrorDOMParser, DOMSerializer } from "@tiptap/pm/model";
import type { FootnoteItem } from "@/lib/footnotes";
import { preserveFootnoteParagraphAttributes, updateFootnoteContent } from "@/lib/footnotes";

type Props = {
  editor: Editor;
  item: FootnoteItem;
  label: string;
  className?: string;
};

function contentFromPlainText(value: string): Array<Record<string, unknown>> {
  return value.split(/\r?\n/).map(text => ({
    type: "paragraph",
    content: text ? [{ type: "text", text }] : [],
  }));
}

/** Zone d’édition utilisant le schéma Writer pour conserver les marques et liens des notes. */
export function WriterFootnoteContentEditor({ editor, item, label, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastRenderedKey = useRef("");
  const content = Array.isArray(item.noteContent) && item.noteContent.length
    ? item.noteContent as Array<Record<string, unknown>>
    : contentFromPlainText(item.note);
  const contentKey = JSON.stringify({ note: item.note, content });

  useEffect(() => {
    const root = rootRef.current;
    if (!root || lastRenderedKey.current === contentKey) return;
    try {
      const doc = editor.schema.nodeFromJSON({ type: "doc", content });
      const fragment = DOMSerializer.fromSchema(editor.schema).serializeFragment(doc.content);
      root.replaceChildren(fragment);
      lastRenderedKey.current = contentKey;
    } catch {
      root.textContent = item.note;
      lastRenderedKey.current = contentKey;
    }
  }, [editor, contentKey, item.note, content]);

  const handleInput = () => {
    const root = rootRef.current;
    if (!root) return;
    try {
      const parsed = ProseMirrorDOMParser.fromSchema(editor.schema).parse(root);
      const parsedContent = parsed.content.toJSON() as Array<Record<string, unknown>>;
      // Ne pas propager les attributs du premier paragraphe à toute la note :
      // chaque paragraphe garde ses propres réglages Word (style, langue, taille).
      // Un paragraphe nouvellement créé hérite du dernier paragraphe existant.
      const nextContent = preserveFootnoteParagraphAttributes(parsedContent, content);
      const note = parsed.textBetween(0, parsed.content.size, "\n");
      lastRenderedKey.current = JSON.stringify({ note, content: nextContent });
      updateFootnoteContent(editor, item.pos, note, nextContent);
    } catch {
      // Garder la dernière note valide si le DOM est temporairement incomplet.
    }
  };

  return (
    <div
      ref={rootRef}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      data-fn-input={item.number}
      className={`writer-footnote-content min-w-0 flex-1 whitespace-pre-wrap break-words bg-transparent outline-none ${className}`}
      onInput={handleInput}
    />
  );
}
