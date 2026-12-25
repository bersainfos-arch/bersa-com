import type { Editor } from "@tiptap/react";

export const TOC_TITLE = "TABLE DES MATIÈRES";

function normalizeHeadingLabel(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-FR");
}

export function tocLines(editor: Editor, maxLevel = 6): string[] {
  const out: string[] = [];
  editor.state.doc.descendants(node => {
    const label = node.textContent.trim();
    if (node.type.name === "heading" && label && normalizeHeadingLabel(label) !== normalizeHeadingLabel(TOC_TITLE)) {
      const level = Math.max(1, Math.min(6, Number(node.attrs["level"]) || 1));
      if (level <= Math.max(1, Math.min(6, maxLevel))) out.push(`${"\u00a0\u00a0\u00a0".repeat(level - 1)}${label}`);
    }
  });
  return out;
}

/**
 * Met à jour le paragraphe qui suit chaque titre de table des matières.
 * Les documents Writer sont structurés en feuilles (writerPage) : il faut donc
 * parcourir les descendants et non uniquement les blocs à la racine du document.
 */
export function refreshToc(editor: Editor, history = false, maxLevel = 6) {
  const { state } = editor;
  const lines = tocLines(editor, maxLevel);
  const targets: Array<{ pos: number; size: number; text: string }> = [];

  state.doc.descendants((node, pos, parent, index) => {
    if (node.type.name !== "heading" || normalizeHeadingLabel(node.textContent) !== normalizeHeadingLabel(TOC_TITLE) || !parent) return;
    const nextIndex = index + 1;
    if (nextIndex >= parent.childCount) return;
    const next = parent.child(nextIndex);
    if (next.type.name === "paragraph") {
      targets.push({ pos: pos + node.nodeSize, size: next.nodeSize, text: next.textContent });
    }
  });

  if (!targets.length) return;
  const wanted = lines.join("");
  const paragraph = state.schema.nodes["paragraph"];
  const hardBreak = state.schema.nodes["hardBreak"];
  if (!paragraph) return;

  let tr = state.tr;
  for (const target of targets.reverse()) {
    if (target.text === wanted) continue;
    const content = lines.flatMap((line, index) => {
      const parts = index && hardBreak ? [hardBreak.create(), state.schema.text(line)] : [state.schema.text(line)];
      return parts;
    });
    tr = tr.replaceWith(
      target.pos,
      target.pos + target.size,
      paragraph.create(null, content.length ? content : null),
    );
  }
  if (!tr.docChanged) return;
  if (!history) tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
}


/** Supprime chaque bloc de table des matières sans toucher aux titres du document. */
export function removeToc(editor: Editor): number {
  const ranges: Array<{ from: number; to: number }> = [];
  editor.state.doc.descendants((node, pos, parent, index) => {
    if (node.type.name !== "heading" || normalizeHeadingLabel(node.textContent) !== normalizeHeadingLabel(TOC_TITLE) || !parent) return;
    const nextIndex = index + 1;
    if (nextIndex >= parent.childCount) return;
    const next = parent.child(nextIndex);
    if (next.type.name === "paragraph") ranges.push({ from: pos, to: pos + node.nodeSize + next.nodeSize });
  });
  if (!ranges.length) return 0;
  let tr = editor.state.tr;
  for (const range of ranges.reverse()) tr = tr.delete(range.from, range.to);
  editor.view.dispatch(tr);
  return ranges.length;
}
