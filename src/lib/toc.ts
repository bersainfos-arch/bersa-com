import { resolveWriterPageIndexFromBreaks } from "@/lib/editor-pagination";
import type { Editor } from "@tiptap/react";

export const TOC_TITLE = "TABLE DES MATIÈRES";

function normalizeHeadingLabel(value: string): string {
  return value.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("fr-FR");
}

export interface TocEntry {
  label: string;
  level: number;
  pageNumber: number;
}

function headingPageNumber(editor: Editor, position: number): number {
  const sheet = editor.view.dom;
  const anchor = editor.view.nodeDOM(position);
  if (!(anchor instanceof HTMLElement)) return 1;

  let page = anchor.closest<HTMLElement>(".writer-page-node, .a4-page");
  let pages = Array.from(sheet.querySelectorAll<HTMLElement>(".writer-page-node, .a4-page"));
  if (!page) {
    page = anchor.closest<HTMLElement>("section[data-writer-page]");
    pages = Array.from(sheet.querySelectorAll<HTMLElement>("section[data-writer-page]"));
  }

  let structuralPageIndex = page ? pages.indexOf(page) : -1;
  if (structuralPageIndex < 0) {
    structuralPageIndex = 0;
    editor.state.doc.descendants((node, nodePos) => {
      if (node.type.name === "writerPage" && nodePos < position) structuralPageIndex += 1;
    });
  }

  const markers = Array.from(sheet.querySelectorAll<HTMLElement>(
    ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
  ));
  const preceding: number[] = [];
  const local: number[] = [];
  for (const marker of markers) {
    const beforeAnchor = Boolean(marker.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!beforeAnchor) continue;
    const pageValue = Number(marker.dataset["nextPage"]);
    if (!page) {
      local.push(pageValue);
      continue;
    }
    const beforePage = Boolean(marker.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING);
    const afterPage = Boolean(page.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (beforePage) preceding.push(pageValue);
    else if (afterPage) local.push(pageValue);
  }

  const pageCount = Math.max(Number(sheet.dataset["pages"]) || 1, pages.length || 1);
  return resolveWriterPageIndexFromBreaks(structuralPageIndex, preceding, local, pageCount) + 1;
}

interface TocHeading {
  label: string;
  level: number;
  position: number;
}

function collectTocHeadings(editor: Editor, maxLevel = 6): TocHeading[] {
  const out: TocHeading[] = [];
  editor.state.doc.descendants((node, position) => {
    const label = node.textContent.trim();
    if (node.type.name === "heading" && label && normalizeHeadingLabel(label) !== normalizeHeadingLabel(TOC_TITLE)) {
      const level = Math.max(1, Math.min(6, Number(node.attrs["level"]) || 1));
      if (level <= Math.max(1, Math.min(6, maxLevel))) {
        out.push({
          label: `${"\u00a0\u00a0\u00a0".repeat(level - 1)}${label}`,
          level,
          position,
        });
      }
    }
  });
  return out;
}

export function tocEntries(editor: Editor, maxLevel = 6): TocEntry[] {
  return collectTocHeadings(editor, maxLevel).map(entry => ({
    label: entry.label,
    level: entry.level,
    pageNumber: headingPageNumber(editor, entry.position),
  }));
}

export function tocLines(editor: Editor, maxLevel = 6): string[] {
  return collectTocHeadings(editor, maxLevel).map(entry => entry.label);
}

/** Produit des lignes imprimables avec points de suite et numéro de page réel. */
export function tocDisplayLines(editor: Editor, maxLevel = 6): string[] {
  return tocEntries(editor, maxLevel).map(entry => {
    const page = String(entry.pageNumber);
    const leaderLength = Math.max(3, 68 - Array.from(entry.label).length - page.length - 2);
    return `${entry.label} ${".".repeat(leaderLength)} ${page}`;
  });
}

/**
 * Met à jour le paragraphe qui suit chaque titre de table des matières.
 * Les documents Writer sont structurés en feuilles (writerPage) : il faut donc
 * parcourir les descendants et non uniquement les blocs à la racine du document.
 */
export function refreshToc(editor: Editor, history = false, maxLevel = 6) {
  const { state } = editor;
  const lines = tocDisplayLines(editor, maxLevel);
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
