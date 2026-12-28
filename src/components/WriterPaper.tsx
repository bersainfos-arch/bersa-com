import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import type { PageSettings } from "./EditorRibbon";
import { updateFootnote, type FootnoteItem } from "@/lib/footnotes";
import { pageGeometry, formatPageNumber, distanceToPixels, writerMarginPixels, writerPageReserves } from "@/lib/writer-layout";
import { calculateWriterNoteOverlapReserve, resolveWriterPageIndexFromBreaks, resolveWriterVisualPageContentBottom } from "@/lib/editor-pagination";
import { writerPageSize } from "@/lib/writer-viewport";

function autoGrow(el: HTMLTextAreaElement | null) { 
  if (!el) return; 
  el.style.height = "auto"; 
  el.style.height = `${el.scrollHeight}px`; 
}

export function WriterPaper({ editor, settings, setSettings, footnotes, children }: {
  editor: Editor | null;
  settings: PageSettings;
  setSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
  footnotes: FootnoteItem[];
  children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState({ width: 794, height: 1123, left: 0, top: 0, pages: 1 });

  useEffect(() => {
    if (!editor || !host.current) return;
    const sheet = editor.view.dom;
    const measure = () => {
      if (!host.current) return;
      // Les coordonnées de la couche d'en-tête sont toujours exprimées en pixels papier
      // non zoomés. Le zoom visuel est appliqué une seule fois à chaque couche.
      const physical = writerPageSize(settings.format, settings.orientation);
      const geometry = pageGeometry(physical.width, settings.orientation === "Paysage", settings.format);
      setLayout({ width: physical.width, height: physical.height || geometry.height, left: 0, top: 0, pages: Number(sheet.dataset["pages"]) || 1 });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(sheet);
    const mutation = new MutationObserver(measure);
    mutation.observe(sheet, { attributes: true, attributeFilter: ["data-pages"] });
    sheet.dispatchEvent(new CustomEvent("writer-layout-change"));
    measure();
    return () => { resize.disconnect(); mutation.disconnect(); };
  }, [editor, footnotes.length, settings.margin, settings.orientation, settings.format]);

  // Les notes suivent les coupures effectivement créées par AutoPages.
  // On ne divise plus une coordonnée écran par une hauteur théorique : les
  // marqueurs data-next-page suivent la géométrie réelle, le zoom et les formats.
  const pageOf = (number: number) => {
    const sheet = editor?.view.dom;
    const ref = sheet?.querySelector<HTMLElement>(`[data-fn-num="${number}"]`);
    if (!sheet || !ref) return 0;
    const page = ref.closest<HTMLElement>(".writer-page-node, .a4-page");
    if (!page) return 0;
    const pages = Array.from(sheet.querySelectorAll<HTMLElement>(".writer-page-node, .a4-page"));
    const structuralPageIndex = pages.indexOf(page);
    if (structuralPageIndex < 0) return 0;
    const markers = Array.from(sheet.querySelectorAll<HTMLElement>(
      ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
    ));
    const preceding: number[] = [];
    const local: number[] = [];
    for (const marker of markers) {
      const beforeRef = Boolean(marker.compareDocumentPosition(ref) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!beforeRef) continue;
      const beforePage = Boolean(marker.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING);
      const afterPage = Boolean(page.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING);
      const pageNumber = Number(marker.dataset["nextPage"]);
      if (beforePage) preceding.push(pageNumber);
      else if (afterPage) local.push(pageNumber);
    }
    return resolveWriterPageIndexFromBreaks(
      structuralPageIndex,
      preceding,
      local,
      Math.max(layout.pages, Number(sheet.dataset["pages"]) || 1),
    );
  };

  // Regrouper les notes une seule fois par page : filtrer toute la liste pour
  // chacune des 10 000 pages multipliait inutilement les mesures de pagination.
  const notesByPage = new Map<number, FootnoteItem[]>();
  for (const footnote of footnotes) {
    const pageIndex = pageOf(footnote.number);
    const pageNotes = notesByPage.get(pageIndex);
    if (pageNotes) pageNotes.push(footnote);
    else notesByPage.set(pageIndex, [footnote]);
  }

  useEffect(() => {
    const sheet = editor?.view.dom, root = host.current;
    if (!sheet || !root) return;
    const measureNotes = () => {
      const marginPages = Array.from(root.querySelectorAll<HTMLElement>(".writer-page-margins"));
      const markers = Array.from(sheet.querySelectorAll<HTMLElement>(
        ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
      )).map(marker => {
        const rect = marker.getBoundingClientRect();
        const style = getComputedStyle(marker);
        return {
          nextPage: Number(marker.dataset["nextPage"]),
          top: rect.top,
          remaining: Number.parseFloat(style.getPropertyValue("--gap-rest")),
          scale: rect.width > 0 && marker.offsetWidth > 0 ? rect.width / marker.offsetWidth : 1,
        };
      });
      const reserves = marginPages.map((page, index) => {
        const notes = page.querySelector<HTMLElement>(".writer-internal-notes");
        const firstInput = notes?.querySelector<HTMLTextAreaElement>("[data-fn-input]");
        const number = firstInput?.dataset["fnInput"];
        const anchor = number ? sheet.querySelector<HTMLElement>(`[data-fn-num="${number}"]`) : null;
        const paper = anchor?.closest<HTMLElement>(".writer-page-node, .a4-page");
        const content = paper?.querySelector<HTMLElement>(":scope > .writer-page-node-content");
        if (!notes || !paper || !content || notes.offsetHeight <= 0) return 0;
        const noteRect = notes.getBoundingClientRect();
        const contentRect = content.getBoundingClientRect();
        const paperRect = paper.getBoundingClientRect();
        const physicalScale = paperRect.width > 0 ? paper.offsetWidth / paperRect.width : 1;
        const visualPageBottom = resolveWriterVisualPageContentBottom(
          contentRect.bottom,
          markers,
          index + 2,
        );
        return calculateWriterNoteOverlapReserve(visualPageBottom, noteRect.top, physicalScale, 10);
      });
      const value = JSON.stringify(reserves);
      if (sheet.dataset["noteReserves"] !== value) {
        sheet.dataset["noteReserves"] = value;
        sheet.dispatchEvent(new CustomEvent("writer-layout-change"));
      }
      if (sheet.dataset["noteReserve"] !== undefined) delete sheet.dataset["noteReserve"];
    };
    const observer = new ResizeObserver(measureNotes);
    // Une modification des marges ou de la hauteur du papier déplace le bord
    // inférieur éditable sans nécessairement redimensionner la note elle-même.
    // Observer les deux géométries évite de conserver une ancienne réserve.
    root.querySelectorAll(".writer-internal-notes, .writer-page-node-content, .writer-page-node, .a4-page")
      .forEach(el => observer.observe(el));
    measureNotes();
    return () => observer.disconnect();
  }, [editor, footnotes, layout.height, layout.pages]);

  // Mesure les véritables hauteurs des en-têtes et pieds (y compris les retours à la ligne).
  // Le corps du texte reçoit ainsi une réserve exacte, sur écran comme à l'impression.
  useEffect(() => {
    const sheet = editor?.view.dom, root = host.current;
    if (!sheet || !root) return;
    const measureMarginBands = () => {
      const headers = Array.from(root.querySelectorAll<HTMLElement>(".writer-internal-header"));
      const headerNumbers = Array.from(root.querySelectorAll<HTMLElement>(".writer-header-page-number"));
      const footers = Array.from(root.querySelectorAll<HTMLElement>(".writer-internal-footer, .writer-footer-row textarea"));
      const headerDistancePx = distanceToPixels(settings.headerDistance || "1.25cm");
      const headerHeight = Math.max(
        0,
        ...headers.map(el => el.offsetHeight),
        ...headerNumbers.map(el => Math.max(0, el.offsetTop + el.offsetHeight - headerDistancePx)),
      );
      const footerHeight = footers.length ? Math.max(...footers.map(el => el.offsetHeight)) : 0;
      const reserves = writerPageReserves(
        writerMarginPixels(settings.margin),
        settings.headerDistance || "1.25cm",
        settings.footerDistance || "1.25cm",
        headerHeight + 8,
        footerHeight + 8,
      );
      // Le padding dynamique est appliqué directement à la feuille physique.
      // Le contentDOM ne doit donc jamais ajouter une seconde réserve intérieure.
      const values: Record<string, string> = {
        "--writer-page-padding-top": `${Math.ceil(reserves.top)}px`,
        "--writer-page-padding-bottom": `${Math.ceil(reserves.bottom)}px`,
      };
      let changed = false;
      for (const [property, value] of Object.entries(values)) {
        if (sheet.style.getPropertyValue(property) !== value) {
          sheet.style.setProperty(property, value);
          changed = true;
        }
      }
      if (changed) sheet.dispatchEvent(new CustomEvent("writer-layout-change"));
    };
    const observer = new ResizeObserver(measureMarginBands);
    root.querySelectorAll(".writer-internal-header, .writer-header-page-number, .writer-internal-footer, .writer-footer-row textarea").forEach(el => observer.observe(el));
    measureMarginBands();
    return () => {
      observer.disconnect();
      for (const property of [
        "--writer-page-padding-top", "--writer-page-padding-bottom",
      ]) sheet.style.removeProperty(property);
    };
  }, [
    editor, settings.margin, settings.headerDistance, settings.footerDistance,
    settings.headerText, settings.footerText, settings.firstHeaderText,
    settings.firstFooterText, settings.evenHeaderText, settings.evenFooterText, settings.differentFirstPage, settings.differentOddEvenPages, settings.pageNumbers, settings.pageNumberPosition, settings.pageNumberAlign, settings.headerAlign,
    layout.width, layout.height, layout.pages,
  ]);

  // Recalcule la hauteur des champs après le chargement d'un document ou
  // la restauration d'une mise en page : le contenu ne doit jamais être coupé
  // sur les navigateurs mobiles qui ne gèrent pas field-sizing: content.
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    root.querySelectorAll<HTMLTextAreaElement>("textarea").forEach(autoGrow);
  }, [settings.headerText, settings.footerText, settings.firstHeaderText, settings.firstFooterText, settings.evenHeaderText, settings.evenFooterText, footnotes]);

  useEffect(() => {
    const root = host.current;
    const workspace = root?.closest(".bersa-writer-workspace") as HTMLElement | null;
    if (!root || !workspace) return;
    const updateReservedAreas = () => {
      const heightOf = (selector: string) => {
        const fields = Array.from(root.querySelectorAll<HTMLTextAreaElement>(selector));
        return Math.max(0, ...fields.map(field => Math.max(field.scrollHeight, field.offsetHeight)));
      };
      workspace.style.setProperty("--writer-header-height", `${heightOf(".writer-internal-header")}px`);
      workspace.style.setProperty("--writer-footer-height", `${heightOf(".writer-internal-footer, .writer-footer-row textarea")}px`);
    };
    const observer = new ResizeObserver(updateReservedAreas);
    root.querySelectorAll(".writer-internal-header, .writer-header-page-number, .writer-internal-footer, .writer-footer-row textarea").forEach(field => observer.observe(field));
    updateReservedAreas();
    return () => {
      observer.disconnect();
      workspace.style.removeProperty("--writer-header-height");
      workspace.style.removeProperty("--writer-footer-height");
    };
  }, [settings.headerText, settings.footerText, settings.firstHeaderText, settings.firstFooterText, settings.evenHeaderText, settings.evenFooterText, settings.differentOddEvenPages, settings.pageNumberPosition, settings.pageNumberAlign, settings.headerAlign, layout.pages]);

  const align = settings.pageNumberAlign || "center";
  const pageSpacing = 16; // Espace régulier et net entre les pages A4
  const horizontalInset = writerMarginPixels(settings.margin);
  const headerTop = distanceToPixels(settings.headerDistance || "1.25cm");
  const footerBottom = distanceToPixels(settings.footerDistance || "1.25cm");

  return <div ref={host} className="writer-paper-host">
    {children}
    <div className="writer-margin-layer" style={{ width: layout.width, left: layout.left, top: layout.top, ["--margin-font" as string]: "11px", ["--note-font" as string]: "10pt", ["--writer-page-height" as string]: `${layout.height}px` } as React.CSSProperties}>
      {Array.from({ length: layout.pages }, (_, index) => {
        const notes = notesByPage.get(index) ?? [];
        const firstPage = index === 0 && !!settings.differentFirstPage;
        const evenPage = (index + 1) % 2 === 0;
        const useEvenHeaderFooter = Boolean(settings.differentOddEvenPages) && evenPage && !firstPage;
        const headerValue = firstPage ? (settings.firstHeaderText || "") : useEvenHeaderFooter ? (settings.evenHeaderText ?? settings.headerText) : settings.headerText;
        const footerValue = firstPage ? (settings.firstFooterText || "") : useEvenHeaderFooter ? (settings.evenFooterText ?? settings.footerText) : settings.footerText;
        const number = settings.pageNumbers && (settings.pageNumberPosition || "footer") === "footer" ? <span className={`writer-page-number align-${align}`}>{formatPageNumber(index + 1, settings.pageNumberFormat)}</span> : null;
        const headerNumberSharesLine = settings.headerAlign === "left" && align === "right" && !headerValue.includes("\n");
        const headerNumberTop = headerTop + (headerValue.trim() && !headerNumberSharesLine ? Math.max(16, headerValue.split("\n").length * 16) : 0);
        const headerNumber = settings.pageNumbers && settings.pageNumberPosition === "header" ? <span aria-hidden="true" className={`writer-header-page-number align-${align}`} style={{ position: "absolute", display: "block", top: headerNumberTop, left: horizontalInset, right: horizontalInset, pointerEvents: "none", whiteSpace: "nowrap", textAlign: align }}>{formatPageNumber(index + 1, settings.pageNumberFormat)}</span> : null;
        const hasMarginContent = Boolean(
          headerValue.trim() || footerValue.trim() || notes.length || number || headerNumber
          || settings.pageBorder || settings.watermark?.trim(),
        );
        // Pour les documents très longs, ne pas créer des milliers de champs
        // vides sur chaque page : seules les pages qui portent une marge réelle
        // (ou la première page, zone d'édition initiale) ont un calque DOM.
        if (index > 0 && !hasMarginContent) return null;
        return <div key={index} className={`writer-page-margins${settings.pageBorder ? " has-page-border" : ""}`} style={{ top: index * (layout.height + pageSpacing), height: layout.height, ["--writer-page-print-top" as string]: `${index * layout.height}px` }}>
          {settings.watermark?.trim() && <div className="writer-page-watermark" aria-hidden="true">{settings.watermark}</div>}
          {(headerValue.trim() || index === 0) && <textarea ref={autoGrow} rows={1} className="writer-internal-header" aria-label={`En-tête de la page ${index + 1}`} placeholder={firstPage ? "En-tête de la première page" : "En-tête"} value={headerValue} style={{ top: headerTop, left: horizontalInset, width: Math.max(1, layout.width - horizontalInset * 2), textAlign: settings.headerAlign || "center", paddingLeft: settings.pageNumbers && settings.pageNumberPosition === "header" && align === "left" ? 36 : undefined, paddingRight: settings.pageNumbers && settings.pageNumberPosition === "header" && align === "right" ? 36 : undefined }} onPointerDown={e => { e.stopPropagation(); editor?.commands.blur(); }} onFocus={() => editor?.commands.blur()} onChange={e => { autoGrow(e.currentTarget); setSettings(s => firstPage ? ({ ...s, firstHeaderText: e.target.value }) : useEvenHeaderFooter ? ({ ...s, evenHeaderText: e.target.value }) : ({ ...s, headerText: e.target.value })); }} />}
          {headerNumber}
          <div className="writer-internal-bottom" style={{ bottom: footerBottom, left: horizontalInset, right: horizontalInset }}>
            {notes.length > 0 && <section className={`writer-internal-notes separator-${notes[0]?.separatorStyle || "solid"}`} aria-label={`Notes de bas de page de la page ${index + 1}`}><hr />{notes.map(fn => <div key={fn.number} id={`fn-${fn.number}`} className="writer-note-row">
              <a href={`#fnref-${fn.number}`} onClick={e => { e.preventDefault(); editor?.view.dom.querySelector(`#fnref-${fn.number}`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }} aria-label={`Retour à la note ${fn.number}`}><sup>{fn.displayNumber}</sup></a>
              <textarea ref={autoGrow} rows={1} data-fn-input={fn.number} aria-label={`Note de bas de page ${fn.number}`} value={fn.note} onChange={e => { autoGrow(e.currentTarget); if (editor) updateFootnote(editor, fn.pos, e.target.value); }} />
            </div>)}</section>}
            <div className={`writer-footer-row align-${align}`}>
              {(footerValue.trim() || index === 0) && <textarea
                ref={autoGrow}
                rows={1}
                aria-label={`Pied de la page ${index + 1}`}
                value={footerValue}
                style={{ textAlign: settings.footerAlign || "center" }}
                onPointerDown={e => { e.stopPropagation(); editor?.commands.blur(); }}
                onFocus={() => editor?.commands.blur()}
                onChange={e => { autoGrow(e.currentTarget); setSettings(s => firstPage ? ({ ...s, firstFooterText: e.target.value }) : useEvenHeaderFooter ? ({ ...s, evenFooterText: e.target.value }) : ({ ...s, footerText: e.target.value })); }}
              />}
              {number}
            </div>
          </div>
        </div>;
      })}
    </div>
  </div>;
}
