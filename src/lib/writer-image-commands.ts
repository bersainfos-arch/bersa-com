import type { Editor } from "@tiptap/core";

export function duplicateSelectedWriterImage(editor: Editor): boolean {
  if (!editor.isActive("image")) return false;
  const attrs = editor.getAttributes("image");
  const insertAt = editor.state.selection.to;
  return editor.chain().focus().insertContentAt(insertAt, {
    type: "image",
    attrs: { ...attrs, writerGroupId: "" },
  }).run();
}

export function insertWriterImageCaption(editor: Editor, caption: string): boolean {
  const text = caption.trim();
  if (!editor.isActive("image") || !text) return false;
  const insertAt = editor.state.selection.to;
  return editor.chain().focus().insertContentAt(insertAt, {
    type: "paragraph",
    content: [{ type: "text", text, marks: [{ type: "italic" }] }],
  }).run();
}
