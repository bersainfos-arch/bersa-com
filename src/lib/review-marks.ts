import { Mark, Extension, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { WRITER_SHAPE_NAMES, writerShapeSvg } from "@/lib/writer-shape";

/** Commentaire attaché à un passage : le texte du commentaire est gardé dans le document. */
export const CommentMark = Mark.create({
  name: "comment",
  inclusive: false,
  addAttributes() {
    return { text: { default: "", parseHTML: el => el.getAttribute("data-comment") ?? "", renderHTML: a => ({ "data-comment": a["text"], title: a["text"] }) } };
  },
  parseHTML() { return [{ tag: "span[data-comment]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes(HTMLAttributes, { class: "bersa-comment" }), 0]; },
});

/** Texte ajouté pendant le suivi des modifications. */
export const InsertionMark = Mark.create({
  name: "trackedInsert",
  parseHTML() { return [{ tag: "ins[data-track]" }]; },
  renderHTML({ HTMLAttributes }) { return ["ins", mergeAttributes(HTMLAttributes, { "data-track": "1", class: "bersa-track-ins" }), 0]; },
});

/** Texte supprimé conservé comme révision jusqu'à acceptation ou refus. */
export const DeletionMark = Mark.create({
  name: "trackedDelete",
  inclusive: false,
  parseHTML() { return [{ tag: "del[data-track-delete]" }]; },
  renderHTML({ HTMLAttributes }) { return ["del", mergeAttributes(HTMLAttributes, { "data-track-delete": "1", class: "bersa-track-del" }), 0]; },
});

export const trackKey = new PluginKey<boolean>("bersaTrack");

/** Quand le suivi est actif, tout texte tapé reçoit la marque « ajout ». */
export const TrackChanges = Extension.create({
  name: "trackChanges",
  addProseMirrorPlugins() {
    return [new Plugin<boolean>({
      key: trackKey,
      state: { init: () => false, apply: (tr, v) => { const m = tr.getMeta(trackKey); return typeof m === "boolean" ? m : v; } },
      appendTransaction: (trs, oldState, state) => {
        if (!trackKey.getState(state)) return null;
        const type = state.schema.marks["trackedInsert"];
        const deletionType = state.schema.marks["trackedDelete"];
        if (!type) return null;
        const tr = state.tr; let changed = false;
        for (const t of trs) {
          if (!t.docChanged || t.getMeta(trackKey) !== undefined || t.getMeta("trackSkip")) continue;
          t.mapping.maps.forEach((map, i) => {
            map.forEach((_os, _oe, ns, ne) => {
              let from = ns, to = ne;
              for (let j = i + 1; j < t.mapping.maps.length; j++) { const mj = t.mapping.maps[j]; if (mj) { from = mj.map(from, -1); to = mj.map(to, 1); } }
              if (to > from) { tr.addMark(from, to, type.create()); changed = true; }
            });
          });
        }
        // Conserver les suppressions simples (une seule étape, dans un même paragraphe).
        // Les remplacements complexes/multi-étapes sont volontairement ignorés plutôt
        // que de reconstruire une plage avec des positions incertaines.
        if (deletionType && trs.length === 1) {
          const t = trs[0];
          if (t?.docChanged && !t.getMeta(trackKey) && !t.getMeta("trackSkip") && t.mapping.maps.length === 1) {
            const map = t.mapping.maps[0];
            if (map) {
              const deletions: Array<{ oldFrom: number; oldTo: number; newFrom: number }> = [];
              map.forEach((oldFrom, oldTo, newFrom, newTo) => {
                if (oldTo > oldFrom && newTo === newFrom) deletions.push({ oldFrom, oldTo, newFrom });
              });
              // Une seule plage est traitée par transaction pour garder des positions fiables.
              if (deletions.length === 1) {
                const deletion = deletions[0];
                if (deletion) {
                  const slice = oldState.doc.slice(deletion.oldFrom, deletion.oldTo);
                  const inlineTextOnly = slice.content.childCount > 0 && slice.content.content.every(node => node.isText);
                  if (inlineTextOnly && slice.content.size) {
                    const position = state.doc.resolve(Math.max(0, Math.min(deletion.newFrom, state.doc.content.size))).pos;
                    tr.insert(position, slice.content);
                    tr.addMark(position, position + slice.content.size, deletionType.create());
                    changed = true;
                  }
                }
              }
            }
          }
        }
        if (!changed) return null;
        tr.setMeta("trackSkip", true).setMeta("addToHistory", true);
        return tr;
      },
    })];
  },
});

export const setTracking = (editor: Editor, on: boolean) => editor.view.dispatch(editor.state.tr.setMeta(trackKey, on));
export const isTracking = (editor: Editor) => !!trackKey.getState(editor.state);

const rangesOf = (editor: Editor, name: string) => {
  const out: Array<{ from: number; to: number; text: string; signature: string }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = node.marks.find(x => x.type.name === name);
    if (!mark) return;
    const signature = JSON.stringify(mark.attrs);
    const previous = out[out.length - 1];
    const isComment = name === "comment";
    const segmentText = isComment
      ? String(mark.attrs["text"] ?? "")
      : String(node.text ?? "");
    if (previous && previous.to === pos && previous.signature === signature) {
      previous.to = pos + node.nodeSize;
      if (!isComment) previous.text += segmentText;
    } else {
      out.push({
        from: pos,
        to: pos + node.nodeSize,
        text: segmentText,
        signature,
      });
    }
  });
  return out.map(({ from, to, text }) => ({ from, to, text }));
};

export const acceptAll = (editor: Editor) => {
  const type = editor.schema.marks["trackedInsert"]; if (!type) return 0;
  const n = rangesOf(editor, "trackedInsert").length;
  editor.view.dispatch(editor.state.tr.removeMark(0, editor.state.doc.content.size, type).setMeta("trackSkip", true));
  return n;
};
export const rejectAll = (editor: Editor) => {
  const r = rangesOf(editor, "trackedInsert"); const tr = editor.state.tr.setMeta("trackSkip", true);
  for (const x of [...r].reverse()) tr.delete(x.from, x.to);
  editor.view.dispatch(tr); return r.length;
};
export const listComments = (editor: Editor) => rangesOf(editor, "comment");
export const listTrackedInsertions = (editor: Editor) => rangesOf(editor, "trackedInsert");
export const listTrackedDeletions = (editor: Editor) => rangesOf(editor, "trackedDelete");
export const acceptTrackedDeletion = (editor: Editor, from: number, to: number) => {
  const type = editor.schema.marks["trackedDelete"];
  if (!type || to <= from) return false;
  editor.view.dispatch(editor.state.tr.delete(from, to).setMeta("trackSkip", true));
  return true;
};
export const rejectTrackedDeletion = (editor: Editor, from: number, to: number) => {
  const type = editor.schema.marks["trackedDelete"];
  if (!type || to <= from) return false;
  editor.view.dispatch(editor.state.tr.removeMark(from, to, type).setMeta("trackSkip", true));
  return true;
};
export const acceptAllTrackedDeletions = (editor: Editor) => {
  const ranges = rangesOf(editor, "trackedDelete");
  if (!ranges.length) return 0;
  const tr = editor.state.tr.setMeta("trackSkip", true);
  for (const range of [...ranges].reverse()) tr.delete(range.from, range.to);
  editor.view.dispatch(tr);
  return ranges.length;
};
export const rejectAllTrackedDeletions = (editor: Editor) => {
  const type = editor.schema.marks["trackedDelete"];
  if (!type) return 0;
  const ranges = rangesOf(editor, "trackedDelete");
  if (!ranges.length) return 0;
  editor.view.dispatch(editor.state.tr.removeMark(0, editor.state.doc.content.size, type).setMeta("trackSkip", true));
  return ranges.length;
};
export const acceptTrackedInsertion = (editor: Editor, from: number, to: number) => {
  const type = editor.schema.marks["trackedInsert"];
  if (!type) return false;
  editor.view.dispatch(editor.state.tr.removeMark(from, to, type).setMeta("trackSkip", true));
  return true;
};
export const rejectTrackedInsertion = (editor: Editor, from: number, to: number) => {
  if (to <= from) return false;
  editor.view.dispatch(editor.state.tr.delete(from, to).setMeta("trackSkip", true));
  return true;
};
export const updateComment = (editor: Editor, from: number, to: number, text: string) => {
  const type = editor.schema.marks["comment"];
  const value = text.trim();
  if (!type || to <= from || !value) return false;
  const tr = editor.state.tr.removeMark(from, to, type).addMark(from, to, type.create({ text: value }));
  editor.view.dispatch(tr);
  return true;
};
export const removeComment = (editor: Editor, from: number, to: number) => {
  const type = editor.schema.marks["comment"]; if (type) editor.view.dispatch(editor.state.tr.removeMark(from, to, type));
};

/** Bibliographie : sources gardées sur l'appareil, citations (Auteur, année) et liste APA. */
export type Source = { id: string; author: string; year: string; title: string; publisher: string };
export const formatApa = (s: Source) => `${s.author} (${s.year}). <em>${s.title}</em>.${s.publisher ? ` ${s.publisher}.` : ""}`;
export const citation = (s: Source) => `(${s.author.split(",")[0]}, ${s.year})`;
export const bibliographyHtml = (list: Source[]) =>
  `<h2>Bibliographie</h2>${[...list].sort((a, b) => a.author.localeCompare(b.author)).map(s => `<p style="padding-left:1.27cm;text-indent:-1.27cm">${formatApa(s)}</p>`).join("")}`;

/** Formes simples insérées comme images SVG. */
export const SHAPES: Record<string, string> = Object.fromEntries(
  WRITER_SHAPE_NAMES.map(name => [name, writerShapeSvg({ shape: name }).markup]),
);
export const shapeSrc = (name: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="0 0 160 100">${SHAPES[name]}</svg>`)}`;
export const SYMBOLS = ["©", "®", "™", "§", "¶", "€", "$", "£", "°", "±", "×", "÷", "≤", "≥", "≠", "≈", "∞", "√", "π", "α", "β", "Σ", "→", "←", "↑", "↓", "✓", "•", "«", "»", "…", "–", "—"];
