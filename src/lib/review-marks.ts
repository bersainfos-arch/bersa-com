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

/** Texte supprimé pendant le suivi : conservé dans le document jusqu'à acceptation. */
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
      appendTransaction: (trs, _old, state) => {
        if (!trackKey.getState(state)) return null;
        const insertType = state.schema.marks["trackedInsert"];
        const deleteType = state.schema.marks["trackedDelete"];
        if (!insertType && !deleteType) return null;
        const tr = state.tr;
        let changed = false;
        const deletions: Array<{ pos: number; content: typeof state.doc.content }> = [];
        for (let ti = 0; ti < trs.length; ti++) {
          const t = trs[ti];
          if (!t || !t.docChanged || t.getMeta(trackKey) !== undefined || t.getMeta("trackSkip")) continue;
          t.mapping.maps.forEach((map, i) => {
            map.forEach((os, oe, ns, ne) => {
              let from = ns, to = ne;
              for (let j = i + 1; j < t.mapping.maps.length; j++) {
                const later = t.mapping.maps[j];
                if (later) { from = later.map(from, -1); to = later.map(to, 1); }
              }
              for (let j = ti + 1; j < trs.length; j++) {
                const nextTransaction = trs[j];
                if (!nextTransaction) continue;
                for (const later of nextTransaction.mapping.maps) { from = later.map(from, -1); to = later.map(to, 1); }
              }
              if (insertType && to > from) {
                tr.addMark(from, to, insertType.create());
                changed = true;
              }
              if (deleteType && oe > os) {
                const before = t.docs[i];
                if (!before) return;
                const slice = before.slice(os, oe);
                const textOnly = slice.content.childCount > 0 && slice.content.content.every(node => node.isText);
                if (!textOnly || slice.content.size === 0) return;
                if (slice.content.content.every(node => node.marks.some(mark => mark.type.name === "trackedInsert"))) return;
                if (!state.doc.resolve(from).parent.inlineContent) return;
                deletions.push({ pos: from, content: slice.content });
              }
            });
          });
        }
        deletions.sort((a, b) => b.pos - a.pos);
        for (const deletion of deletions) {
          const size = deletion.content.size;
          tr.insert(deletion.pos, deletion.content);
          tr.addMark(deletion.pos, deletion.pos + size, deleteType!.create());
          changed = true;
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
  const insertType = editor.schema.marks["trackedInsert"];
  const deleteType = editor.schema.marks["trackedDelete"];
  const insertions = rangesOf(editor, "trackedInsert");
  const deletions = rangesOf(editor, "trackedDelete");
  const tr = editor.state.tr.setMeta("trackSkip", true);
  if (insertType) tr.removeMark(0, editor.state.doc.content.size, insertType);
  if (deleteType) for (const item of [...deletions].reverse()) tr.delete(item.from, item.to);
  if (insertType || deleteType) editor.view.dispatch(tr);
  return insertions.length + deletions.length;
};
export const rejectAll = (editor: Editor) => {
  const insertions = rangesOf(editor, "trackedInsert");
  const deletions = rangesOf(editor, "trackedDelete");
  const insertType = editor.schema.marks["trackedInsert"];
  const deleteType = editor.schema.marks["trackedDelete"];
  const tr = editor.state.tr.setMeta("trackSkip", true);
  if (deleteType) for (const item of deletions) tr.removeMark(item.from, item.to, deleteType);
  for (const item of [...insertions].reverse()) tr.delete(item.from, item.to);
  if (insertType || deleteType) editor.view.dispatch(tr);
  return insertions.length + deletions.length;
};
export const listComments = (editor: Editor) => rangesOf(editor, "comment");
export const listTrackedInsertions = (editor: Editor) => rangesOf(editor, "trackedInsert");
export const listTrackedDeletions = (editor: Editor) => rangesOf(editor, "trackedDelete");
export const acceptTrackedDeletion = (editor: Editor, from: number, to: number) => {
  if (to <= from || !editor.schema.marks["trackedDelete"]) return false;
  editor.view.dispatch(editor.state.tr.delete(from, to).setMeta("trackSkip", true));
  return true;
};
export const rejectTrackedDeletion = (editor: Editor, from: number, to: number) => {
  const type = editor.schema.marks["trackedDelete"];
  if (to <= from || !type) return false;
  editor.view.dispatch(editor.state.tr.removeMark(from, to, type).setMeta("trackSkip", true));
  return true;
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

/** Sources bibliographiques locales et génération de citations APA. */
export type Source = { id: string; author: string; year: string; title: string; publisher: string; url?: string; doi?: string };

export const parseSources = (serialized: string | null): Source[] => {
  if (!serialized) return [];
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is Source => {
      if (!value || typeof value !== "object") return false;
      const item = value as Record<string, unknown>;
      return ["id", "author", "year", "title", "publisher"].every(key => typeof item[key] === "string") && ["url", "doi"].every(key => item[key] === undefined || typeof item[key] === "string");
    });
  } catch {
    return [];
  }
};

const escapeSourceHtml = (value: string) => value.replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));

export type CitationStyle = "apa" | "mla" | "chicago";

export const citationStyleStorageKey = (documentKey: string | undefined) =>
  `bersa_writer_citation_style_v1:${encodeURIComponent(documentKey || "document")}`;

export const parseCitationStyle = (value: string | null): CitationStyle =>
  value === "mla" || value === "chicago" ? value : "apa";
export const formatSource = (s: Source, style: CitationStyle = "apa") => {
  const author = escapeSourceHtml(s.author), year = escapeSourceHtml(s.year), title = escapeSourceHtml(s.title), publisher = escapeSourceHtml(s.publisher);
  const doi = (s.doi || "").trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const locator = doi ? ` https://doi.org/${escapeSourceHtml(doi)}` : s.url?.trim() ? ` ${escapeSourceHtml(s.url.trim())}` : "";
  if (style === "mla") return `${author}. <em>${title}</em>.${publisher ? ` ${publisher},` : ""} ${year}.${locator}`;
  if (style === "chicago") return `${author}. ${year}. <em>${title}</em>.${publisher ? ` ${publisher}.` : ""}${locator}`;
  return `${author} (${year}). <em>${title}</em>.${publisher ? ` ${publisher}.` : ""}${locator}`;
};
export const citation = (s: Source, style: CitationStyle = "apa") => {
  const surname = s.author.split(",")[0]?.trim() || s.author.trim();
  return style === "mla" ? `(${surname})` : style === "chicago" ? `(${surname} ${s.year})` : `(${surname}, ${s.year})`;
};
export const bibliographyHtml = (list: Source[], style: CitationStyle = "apa") =>
  `<h2>Bibliographie</h2>${[...list].sort((a, b) => a.author.localeCompare(b.author, "fr")).map(s => `<p style="padding-left:1.27cm;text-indent:-1.27cm">${formatSource(s, style)}</p>`).join("")}`;

/** Formes simples insérées comme images SVG. */
export const SHAPES: Record<string, string> = Object.fromEntries(
  WRITER_SHAPE_NAMES.map(name => [name, writerShapeSvg({ shape: name }).markup]),
);
export const shapeSrc = (name: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="0 0 160 100">${SHAPES[name]}</svg>`)}`;
export const SYMBOLS = ["©", "®", "™", "§", "¶", "€", "$", "£", "°", "±", "×", "÷", "≤", "≥", "≠", "≈", "∞", "√", "π", "α", "β", "Σ", "→", "←", "↑", "↓", "✓", "•", "«", "»", "…", "–", "—"];
