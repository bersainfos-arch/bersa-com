import type { Editor } from "@tiptap/react";
import type { PageGeometry, PaginationFragment } from "./writer-pagination";

export type DomPaginationMeasurement = {
  fragments: PaginationFragment[];
  measuredHeight: number;
  unmappedElements: number;
  warnings: string[];
};

const elementHeight = (element: HTMLElement) => {
  const rect = element.getBoundingClientRect();
  return Math.max(0, rect.height);
};

function sourcePosition(editor: Editor, x: number, y: number): number | null {
  const hit = editor.view.posAtCoords({ left: x, top: y });
  return hit && Number.isInteger(hit.pos) ? hit.pos : null;
}

/**
 * Mesure l'arbre ProseMirror sans le modifier.
 *
 * Les lignes de texte sont relevées séparément afin de pouvoir répartir un
 * paragraphe long. Les rangées de tableau restent indivisibles. Cette couche
 * est volontairement expérimentale : le résultat doit être validé par les
 * tests navigateur avant d'être utilisé pour le rendu des pages.
 */
export function measureEditorPaginationFragments(
  editor: Editor,
  geometry: PageGeometry,
): DomPaginationMeasurement {
  const root = editor.view.dom;
  const fragments: PaginationFragment[] = [];
  const warnings: string[] = [];
  let unmappedElements = 0;
  const rootRect = root.getBoundingClientRect();

  const topLevel = Array.from(root.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement && !node.classList.contains("auto-page-gap"),
  );

  topLevel.forEach((element, blockIndex) => {
    if (element.matches(".page-break")) {
      const pos = editor.view.posAtDOM(element, 0);
      fragments.push({
        blockId: `manual-break-${blockIndex}`,
        from: Math.max(0, pos),
        to: Math.max(0, pos + 1),
        height: 0,
        kind: "block",
        breakBefore: true,
      });
      return;
    }

    const rows = element.matches("table") ? Array.from(element.querySelectorAll("tr")) : [];
    if (rows.length) {
      rows.forEach((row, rowIndex) => {
        const rect = row.getBoundingClientRect();
        const from = editor.view.posAtDOM(row, 0);
        const to = editor.view.posAtDOM(row, row.childNodes.length);
        if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) {
          unmappedElements++;
          warnings.push(`table-row-position-unmapped:${blockIndex}:${rowIndex}`);
          return;
        }
        fragments.push({
          blockId: `table-${blockIndex}-row-${rowIndex}`,
          from,
          to,
          height: rect.height,
          kind: "table-row",
        });
      });
      return;
    }

    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = Array.from(range.getClientRects()).filter(rect => rect.height > 0 && rect.width > 0);
    if (!rects.length) {
      const from = editor.view.posAtDOM(element, 0);
      const to = editor.view.posAtDOM(element, element.childNodes.length);
      if (Number.isInteger(from) && Number.isInteger(to) && to > from) {
        fragments.push({
          blockId: `block-${blockIndex}`,
          from,
          to,
          height: elementHeight(element),
          kind: element.matches("p, h1, h2, h3, h4, h5, h6") ? "paragraph-line" : "block",
        });
      } else {
        unmappedElements++;
      }
      return;
    }

    rects.forEach((rect, lineIndex) => {
      const y = rect.top + rect.height / 2;
      const from = sourcePosition(editor, rect.left + Math.min(1, rect.width / 2), y);
      const to = sourcePosition(editor, Math.max(rect.left + 1, rect.right - 1), y);
      if (from === null || to === null || to <= from) {
        unmappedElements++;
        warnings.push(`line-position-unmapped:${blockIndex}:${lineIndex}`);
        return;
      }
      fragments.push({
        blockId: `text-${blockIndex}-line-${lineIndex}`,
        from,
        to,
        height: rect.height,
        kind: "paragraph-line",
      });
    });
  });

  if (rootRect.width + 1 < geometry.contentWidth) {
    warnings.push("editor-content-width-smaller-than-page-content");
  }
  if (unmappedElements) warnings.push("measurement-incomplete-no-safe-pagination");
  return {
    fragments,
    measuredHeight: fragments.reduce((sum, fragment) => sum + fragment.height, 0),
    unmappedElements,
    warnings,
  };
}
