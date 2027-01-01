import type { Editor } from "@tiptap/react";
import type { PageGeometry, PaginationFragment } from "./writer-pagination";

export type DomPaginationMeasurement = {
  fragments: PaginationFragment[];
  measuredHeight: number;
  unmappedElements: number;
  textCoverage: boolean;
  warnings: string[];
};

function sourcePosition(editor: Editor, x: number, y: number): number | null {
  const hit = editor.view.posAtCoords({ left: x, top: y });
  return hit && Number.isInteger(hit.pos) ? hit.pos : null;
}

/**
 * Les DOMRect sont exprimés en pixels visuels après transform/zoom, tandis
 * que les capacités des pages sont en pixels CSS non zoomés. Reprendre le
 * même contrat que la pagination active évite de fausser les hauteurs.
 */
function elementVisualScale(element: HTMLElement): number {
  const layoutWidth = element.offsetWidth;
  if (!Number.isFinite(layoutWidth) || layoutWidth <= 0) return 1;
  const visualWidth = element.getBoundingClientRect().width;
  const scale = visualWidth / layoutWidth;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Range.getClientRects() peut renvoyer plusieurs rectangles pour une seule
 * ligne lorsque le texte contient des marques (gras, liens, exposants, etc.).
 * Les fusionner avant de chercher les positions ProseMirror évite de compter
 * ces morceaux comme des lignes distinctes et de créer des plages qui se
 * chevauchent artificiellement.
 */
function mergeInlineLineRects(rectangles: DOMRectList | readonly DOMRect[]): Array<{
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}> {
  const sorted = Array.from(rectangles)
    .filter(rect => rect.height > 0 && rect.width > 0)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Array<{ top: number; bottom: number; left: number; right: number }> = [];

  for (const rect of sorted) {
    // Les rectangles sont triés par coordonnée verticale : les fragments
    // d'une même ligne sont donc contigus. Comparer uniquement avec la ligne
    // courante évite une recherche dans toutes les lignes déjà mesurées
    // (coût quadratique sur les paragraphes très longs).
    const line = lines[lines.length - 1];
    const overlapsCurrentLine = line && (() => {
      const overlap = Math.min(line.bottom, rect.bottom) - Math.max(line.top, rect.top);
      const minHeight = Math.min(line.bottom - line.top, rect.height);
      return Math.abs(line.top - rect.top) <= 1.5 || overlap >= minHeight * 0.5;
    })();
    if (line && overlapsCurrentLine) {
      line.top = Math.min(line.top, rect.top);
      line.bottom = Math.max(line.bottom, rect.bottom);
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
    } else {
      lines.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
    }
  }

  return lines
    .sort((a, b) => a.top - b.top || a.left - b.left)
    .map(line => ({
      ...line,
      width: Math.max(0, line.right - line.left),
      height: Math.max(0, line.bottom - line.top),
    }));
}

/**
 * Mesure le document ProseMirror sans le modifier.
 * Les lignes de texte sont mesurées séparément ; les rangées de tableau restent
 * indivisibles. Toute position non résolue rend le résultat impropre au rendu.
 */
export function measureEditorPaginationFragments(
  editor: Editor,
  geometry: PageGeometry,
): DomPaginationMeasurement {
  const root = editor.view.dom;
  const fragments: PaginationFragment[] = [];
  const warnings: string[] = [];
  let unmappedElements = 0;
  let pendingManualBreak = false;
  let measuredText = "";

  const rootWidth = root.offsetWidth;
  const topLevel = Array.from(root.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement && !node.classList.contains("auto-page-gap"),
  );

  topLevel.forEach((element, blockIndex) => {
    if (element.matches(".page-break")) {
      pendingManualBreak = true;
      return;
    }

    // Les images de bloc sont des nœuds atomiques sans texte ni contentDOM.
    // Leur plage doit être résolue depuis les positions du parent ProseMirror,
    // sinon elles seraient classées à tort comme contenu non mesurable.
    if (element.matches("img, [data-type='image'], figure[data-writer-atomic]")) {
      const parent = element.parentElement;
      const childIndex = parent ? Array.prototype.indexOf.call(parent.childNodes, element) : -1;
      const from = parent && childIndex >= 0 ? editor.view.posAtDOM(parent, childIndex) : -1;
      const to = parent && childIndex >= 0 ? editor.view.posAtDOM(parent, childIndex + 1) : -1;
      const rect = element.getBoundingClientRect();
      const scale = elementVisualScale(element);
      if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from || rect.height <= 0) {
        unmappedElements++;
        warnings.push(`atomic-block-position-unmapped:${blockIndex}`);
      } else {
        fragments.push({
          blockId: `atomic-${blockIndex}`,
          from,
          to,
          height: rect.height / scale,
          kind: "block",
          ...(pendingManualBreak ? { breakBefore: true } : {}),
        });
      }
      pendingManualBreak = false;
      return;
    }

    // Les tableaux Tiptap peuvent être enveloppés dans un div.tableWrapper.
    const rows = Array.from(element.querySelectorAll("tr")).filter(row => !row.classList.contains("auto-table-page-gap") && !row.classList.contains("auto-page-gap"));
    if (rows.length) {
      rows.forEach((row, rowIndex) => {
        const rect = row.getBoundingClientRect();
        const scale = elementVisualScale(row);
        const from = editor.view.posAtDOM(row, 0);
        const to = editor.view.posAtDOM(row, row.childNodes.length);
        if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) {
          unmappedElements++;
          warnings.push(`table-row-position-unmapped:${blockIndex}:${rowIndex}`);
          return;
        }
        measuredText += editor.view.state.doc.textBetween(from, to, "", "");
        fragments.push({
          blockId: `table-${blockIndex}`,
          from,
          to,
          height: Math.max(0, rect.height / scale),
          kind: "table-row",
          ...(pendingManualBreak && rowIndex === 0 ? { breakBefore: true } : {}),
        });
      });
      pendingManualBreak = false;
      return;
    }

    const elementScale = elementVisualScale(element);
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = mergeInlineLineRects(range.getClientRects());

    if (!rects.length) {
      const from = editor.view.posAtDOM(element, 0);
      const to = editor.view.posAtDOM(element, element.childNodes.length);
      // Un paragraphe vide est un contenu valide dans Word. ProseMirror ne lui
      // donne aucune plage de texte interne : on couvre donc ses deux positions
      // de bordure, sans inventer de caractère ni le classer comme élément perdu.
      if (element.matches("p, h1, h2, h3, h4, h5, h6") && !element.textContent?.length && Number.isInteger(from)) {
        const style = getComputedStyle(element);
        const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4 || 20;
        fragments.push({
          blockId: `empty-textblock-${blockIndex}`,
          from: Math.max(0, from - 1),
          to: from + 1,
          height: Math.max(0, (element.getBoundingClientRect().height || lineHeight) / elementScale),
          kind: "paragraph-line",
          ...(pendingManualBreak ? { breakBefore: true } : {}),
        });
      } else if (Number.isInteger(from) && Number.isInteger(to) && to > from) {
        measuredText += editor.view.state.doc.textBetween(from, to, "", "");
        fragments.push({
          blockId: `block-${blockIndex}`,
          from,
          to,
          height: Math.max(0, element.getBoundingClientRect().height / elementScale),
          kind: element.matches("p, h1, h2, h3, h4, h5, h6") ? "paragraph-line" : "block",
          ...(pendingManualBreak ? { breakBefore: true } : {}),
        });
      } else {
        unmappedElements++;
        warnings.push(`block-position-unmapped:${blockIndex}`);
      }
      pendingManualBreak = false;
      return;
    }

    let appliedBreak = false;
    rects.forEach((rect, lineIndex) => {
      const y = rect.top + rect.height / 2;
      const left = sourcePosition(editor, rect.left + Math.min(1, rect.width / 2), y);
      const right = sourcePosition(editor, Math.max(rect.left + 1, rect.right - 1), y);
      if (left === null || right === null || left === right) {
        unmappedElements++;
        warnings.push(`line-position-unmapped:${blockIndex}:${lineIndex}`);
        return;
      }
      measuredText += editor.view.state.doc.textBetween(Math.min(left, right), Math.max(left, right), "", "");
      fragments.push({
        blockId: `text-${blockIndex}`,
        from: Math.min(left, right),
        to: Math.max(left, right),
        height: Math.max(0, rect.height / elementScale),
        kind: "paragraph-line",
        ...(pendingManualBreak && !appliedBreak ? { breakBefore: true } : {}),
      });
      appliedBreak = true;
    });
    pendingManualBreak = false;
  });

  if (Math.abs(rootWidth - geometry.width) > 1) warnings.push("editor-width-does-not-match-page-geometry");
  if (!fragments.length && topLevel.length) warnings.push("no-measurable-editor-fragments");
  if (unmappedElements) warnings.push("measurement-incomplete-no-safe-pagination");
  // Les retours à la ligne structurels varient selon les blocs mesurés,
  // mais les espaces horizontaux font partie du contenu : les supprimer
  // masquerait une perte de séparation entre deux mots.
  const normalizeText = (value: string) => value
    .replace(/\r\n?/g, "\n")
    .replace(/\n+/g, "")
    .replace(/[\u200B\uFEFF]/g, "");
  const textCoverage = normalizeText(editor.getText()) === normalizeText(measuredText);
  if (!textCoverage) warnings.push("source-text-coverage-mismatch");

  return {
    fragments,
    measuredHeight: fragments.reduce((sum, fragment) => sum + fragment.height, 0),
    unmappedElements,
    textCoverage,
    warnings,
  };
}
