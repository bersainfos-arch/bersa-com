import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { PageSettings } from "@/components/EditorRibbon";

type PreviewMarker = { page: number; offset: number };
type StructuralPage = { index: number; offset: number; precedingMarkerPage: number };

export function resolveWriterPreviewStarts(
  pageCount: number,
  markers: PreviewMarker[],
  structuralPages: StructuralPage[],
): number[] | null {
  const starts = new Map<number, number>([[1, 0]]);
  for (const marker of markers) {
    if (Number.isInteger(marker.page) && marker.page > 1 && Number.isFinite(marker.offset) && marker.offset >= 0) {
      const current = starts.get(marker.page);
      if (current === undefined || marker.offset < current) starts.set(marker.page, marker.offset);
    }
  }
  for (const page of structuralPages) {
    const number = Math.max(page.index + 1, page.precedingMarkerPage + 1);
    if (number > 1 && Number.isFinite(page.offset) && page.offset >= 0) starts.set(number, page.offset);
  }
  const total = Math.max(1, Math.floor(Number.isFinite(pageCount) ? pageCount : 1), ...starts.keys());
  const result: number[] = [];
  for (let page = 1; page <= total; page += 1) {
    const offset = starts.get(page);
    if (offset === undefined || !Number.isFinite(offset)) return null;
    if (result.length && offset <= result[result.length - 1]!) return null;
    result.push(offset);
  }
  return result;
}

function copyPreviewValues(source: HTMLElement, clone: HTMLElement) {
  const sourceFields = source.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  const cloneFields = clone.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  sourceFields.forEach((field, index) => {
    const target = cloneFields[index];
    if (!target) return;
    target.value = field.value;
    target.disabled = true;
    target.tabIndex = -1;
  });
  clone.querySelectorAll<HTMLElement>("[id]").forEach(element => element.removeAttribute("id"));
  clone.querySelectorAll<HTMLElement>("[contenteditable]").forEach(element => element.setAttribute("contenteditable", "false"));
  clone.querySelectorAll<HTMLElement>("a, button, [tabindex]").forEach(element => element.setAttribute("tabindex", "-1"));
  clone.querySelectorAll<HTMLButtonElement>("button").forEach(element => { element.disabled = true; });
  clone.setAttribute("aria-hidden", "true");
  clone.style.position = "absolute";
  clone.style.left = "0";
  clone.style.top = "0";
  clone.style.margin = "0";
  clone.style.maxWidth = "none";
  clone.style.visibility = "visible";
  clone.style.pointerEvents = "none";
}

export function WriterMultipagePreview({
  editor,
  settings,
  onSelectPage,
}: {
  editor: Editor | null;
  settings: PageSettings;
  onSelectPage: (page: number) => void;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const [message, setMessage] = useState("Préparation de l’aperçu…");

  useEffect(() => {
    const container = root.current;
    const sourceHost = editor?.view.dom.closest<HTMLElement>(".writer-paper-host");
    const source = editor?.view.dom;
    if (!container || !sourceHost || !source) return;

    let frame = 0;
    let disposed = false;
    const renderPages = () => {
      if (disposed) return;
      const firstPage = source.querySelector<HTMLElement>(".writer-page-node, .a4-page");
      if (!firstPage) {
        container.replaceChildren();
        setMessage("Aucune feuille à afficher.");
        return;
      }
      const pageRect = firstPage.getBoundingClientRect();
      const pageWidth = pageRect.width;
      const style = getComputedStyle(source);
      const pageWidthCss = Number.parseFloat(style.getPropertyValue("--writer-page-width")) || firstPage.offsetWidth;
      const pageHeightCss = Number.parseFloat(style.getPropertyValue("--writer-page-height"));
      const zoomScale = pageWidthCss > 0 ? pageWidth / pageWidthCss : 1;
      const pageHeight = pageHeightCss * zoomScale;
      if (!(pageWidth > 0 && pageHeight > 0 && container.clientWidth > 0)) {
        container.replaceChildren();
        setMessage("Les dimensions des feuilles ne sont pas encore disponibles.");
        return;
      }

      const markerElements = Array.from(source.querySelectorAll<HTMLElement>(
        ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
      ));
      const topPaddingCss = Number.parseFloat(style.getPropertyValue("--writer-page-padding-top")) || 0;
      const markerData = markerElements.map(element => ({
        element,
        page: Number(element.dataset["nextPage"]),
        // AutoPages étend le séparateur jusqu’au début de la zone de texte
        // suivante ; retirer la réserve haute replace la miniature au bord
        // physique supérieur de la feuille, en gardant l’en-tête visible.
        offset: element.getBoundingClientRect().bottom - pageRect.top - topPaddingCss * zoomScale,
      }));
      const structuralElements = Array.from(source.querySelectorAll<HTMLElement>(".writer-page-node, .a4-page"));
      const structuralData = structuralElements.map((element, index) => {
        const preceding = markerData
          .filter(marker => Boolean(marker.element.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING))
          .reduce((maximum, marker) => Number.isFinite(marker.page) ? Math.max(maximum, marker.page) : maximum, 0);
        return {
          index,
          offset: element.getBoundingClientRect().top - pageRect.top,
          precedingMarkerPage: preceding,
        };
      });
      const reportedPages = Number(source.dataset["pages"]) || 1;
      const starts = resolveWriterPreviewStarts(
        reportedPages,
        markerData.map(({ page, offset }) => ({ page, offset })),
        structuralData,
      );
      if (!starts) {
        container.replaceChildren();
        setMessage("L’aperçu attend les coupures exactes du moteur de pagination.");
        return;
      }

      const columns = container.clientWidth < 560 ? 2 : 2;
      const gap = 16;
      const availableCardWidth = Math.max(1, (container.clientWidth - gap * (columns + 1)) / columns);
      const previewScale = Math.min(0.58, availableCardWidth / pageWidth);
      const cardWidth = pageWidth * previewScale;
      const cardHeight = pageHeight * previewScale;
      const fragment = document.createDocumentFragment();

      starts.forEach((offset, index) => {
        const card = document.createElement("div");
        card.className = "writer-multipage-preview-page";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", `Afficher la page ${index + 1}`);
        card.style.width = `${cardWidth}px`;
        card.style.height = `${cardHeight}px`;
        const label = document.createElement("span");
        label.className = "writer-multipage-preview-label";
        label.textContent = String(index + 1);
        const clone = sourceHost.cloneNode(true) as HTMLElement;
        copyPreviewValues(sourceHost, clone);
        clone.style.width = `${sourceHost.offsetWidth}px`;
        clone.style.transform = `scale(${previewScale}) translateY(${-offset}px)`;
        clone.style.transformOrigin = "top left";
        card.append(clone, label);
        const select = () => onSelectPage(index + 1);
        card.addEventListener("click", select);
        card.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            select();
          }
        });
        fragment.append(card);
      });
      container.replaceChildren(fragment);
      setMessage("");
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(renderPages);
    };
    const mutation = new MutationObserver(schedule);
    mutation.observe(sourceHost, { subtree: true, childList: true, characterData: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(sourceHost);
    resize.observe(container);
    source.addEventListener("writer-layout-change", schedule);
    schedule();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      mutation.disconnect();
      resize.disconnect();
      source.removeEventListener("writer-layout-change", schedule);
    };
  }, [editor, settings, onSelectPage]);

  return (
    <div className="writer-multipage-preview" aria-label="Aperçu de plusieurs pages">
      {message && <p className="writer-multipage-preview-message" role="status">{message}</p>}
      <div className="writer-multipage-preview-grid" ref={root} />
    </div>
  );
}
