import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import type { PageSettings } from "./EditorRibbon";
import { scrollToWriterFootnote, type FootnoteItem } from "@/lib/footnotes";
import { WriterFootnoteContentEditor } from "@/components/WriterFootnoteContentEditor";
import { pageGeometry, formatPageNumber, formatWordSectionPageNumber, distanceToPixels, writerMarginPixels, normalizeWriterPageSettings, type WriterMarginPreset } from "@/lib/writer-layout";
import { resolveWriterPageFrame, resolveWriterMarginBandHeights } from "@/lib/writer-page-frame";
import { calculateWriterNoteOverlapReserve, resolveWriterFootnoteBottomOffset, resolveWriterFootnotePageIndexFromGeometry, resolveWriterFootnotePageIndicesInOrder, resolveWriterPageContentBottomFromSurface, resolveWriterVisualPageContentBottom, WRITER_PAGE_SEPARATOR_GAP } from "@/lib/editor-pagination";
import { writerPageSize, writerPaperLayoutWidth } from "@/lib/writer-viewport";
import { persistWriterPageSettings } from "@/lib/writer-page-node";
import { WriterPageSurface } from "@/components/WriterPageSurface";

type WriterVisualPageLayout = {
  width: number;
  height: number;
  top: number;
  printTop: number;
  margin: WriterMarginPreset;
  headerDistance: string;
  footerDistance: string;
  pageColor: string;
  settings: Record<string, unknown>;
  /** Identité de la vraie feuille ProseMirror dont cette page est issue. */
  pageId: string | null;
  /** Index de la feuille structurelle source (les continuations le partagent). */
  structuralPageIndex: number;
};

/** Calcule les ordinaux de page par section en un seul parcours O(n). */
export function resolveWriterSectionPageOrdinals(
  pages: Array<Pick<WriterVisualPageLayout, "structuralPageIndex">>,
): number[] {
  const counts = new Map<number, number>();
  return pages.map(page => {
    const ordinal = (counts.get(page.structuralPageIndex) ?? 0) + 1;
    counts.set(page.structuralPageIndex, ordinal);
    return ordinal;
  });
}

const WRITER_STRUCTURAL_PAGE_SELECTOR = "section[data-writer-page], .writer-page-node, .a4-page";
const WRITER_PAGE_BREAK_SELECTOR = ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]";
/** Résout les quatre marges physiques à partir d'une seule règle canonique.
 * Les valeurs importées ne sont jamais réduites pour forcer artificiellement
 * une largeur de texte : si elles sont grandes, la zone utile reste petite.
 */
export function resolveWriterPageInsets(
  importedInsets: unknown,
  fallbackInset: number,
): { top: number; right: number; bottom: number; left: number } {
  const source = importedInsets && typeof importedInsets === "object" && !Array.isArray(importedInsets)
    ? importedInsets as Record<string, unknown>
    : null;
  const fallback = Number.isFinite(fallbackInset) ? Math.max(0, fallbackInset) : 0;
  const read = (side: "top" | "right" | "bottom" | "left") => {
    const value = Number(source?.[side]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return { top: read("top"), right: read("right"), bottom: read("bottom"), left: read("left") };
}

/** Compatibilité avec les appels horizontaux historiques : délègue au résolveur unique. */
export function resolveWriterPageHorizontalInsets(
  _pageWidth: number,
  importedInsets: unknown,
  fallbackInset: number,
): { left: number; right: number } {
  const insets = resolveWriterPageInsets(importedInsets, fallbackInset);
  return { left: insets.left, right: insets.right };
}



/**
 * Reconstruit l'ordre des pages à partir des feuilles natives et des coupures
 * réellement émises par AutoPages. data-pages est une indication rapide, pas
 * l'unique source de vérité : les marqueurs et les feuilles structurelles
 * permettent de récupérer une pagination pendant une mise à jour asynchrone.
 */
export function resolveWriterVisualPageLayouts(
  sheet: HTMLElement,
  pageCount: number,
  defaults: PageSettings,
  pageSpacing = WRITER_PAGE_SEPARATOR_GAP,
): WriterVisualPageLayout[] {
  const structuralPages = Array.from(
    sheet.querySelectorAll<HTMLElement>(WRITER_STRUCTURAL_PAGE_SELECTOR),
  );
  const breaks = Array.from(
    sheet.querySelectorAll<HTMLElement>(WRITER_PAGE_BREAK_SELECTOR),
  );
  const declaredCount = Number.isFinite(pageCount) && pageCount > 0
    ? Math.ceil(pageCount)
    : 1;
  const firstStructuralPage = structuralPages[0] ?? null;
  const highestBreakPage = breaks.reduce((highest, marker) => {
    // Une coupure située avant la première feuille n'a aucune page précédente
    // à quitter : elle ne doit ni créer une feuille blanche ni décaler la page 1.
    if (firstStructuralPage
      && !(firstStructuralPage.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      return highest;
    }
    const value = Number(marker.dataset["nextPage"]);
    return Number.isSafeInteger(value) && value >= 2 ? Math.max(highest, value) : highest;
  }, 1);
  // Ne jamais perdre une vraie page si data-pages arrive après ses décorations.
  const count = Math.max(1, declaredCount, structuralPages.length, highestBreakPage);

  const size = writerPageSize(defaults.format, defaults.orientation);
  // Une seule couleur de papier est définie au niveau du document : les sections
  // importées peuvent garder leurs réglages de mise en page, mais ne peignent
  // jamais une feuille d’une couleur différente.
  const paperBackground = typeof defaults.pageColor === "string" && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(defaults.pageColor)
    ? defaults.pageColor
    : "#ffffff";

  const fallback: WriterVisualPageLayout = {
    width: size.width,
    height: size.height || pageGeometry(size.width, defaults.orientation === "Paysage", defaults.format).height,
    top: 0,
    printTop: 0,
    margin: defaults.margin,
    headerDistance: defaults.headerDistance || "1.25cm",
    footerDistance: defaults.footerDistance || "1.25cm",
    pageColor: paperBackground,
    settings: { ...defaults },
    pageId: null,
    structuralPageIndex: 0,
  };

  const layouts: Array<WriterVisualPageLayout | undefined> = Array(count).fill(undefined);
  let active = fallback;
  let visualIndex = 0;
  let seenPage = false;
  let breakSincePage = false;
  let structuralPageIndex = -1;

  // querySelectorAll conserve l'ordre documentaire : une coupure placée dans
  // une feuille est rencontrée avant la feuille structurelle qui la suit.
  const elements = Array.from(
    sheet.querySelectorAll<HTMLElement>(
      `${WRITER_STRUCTURAL_PAGE_SELECTOR}, ${WRITER_PAGE_BREAK_SELECTOR}`,
    ),
  );

  for (const element of elements) {
    if (element.matches(WRITER_PAGE_BREAK_SELECTOR)) {
      // Ignorer tout marqueur orphelin placé avant la première feuille réelle.
      if (!seenPage) continue;
      const nextPage = Number(element.dataset["nextPage"]);
      if (Number.isSafeInteger(nextPage) && nextPage >= 2) {
        const target = Math.min(count - 1, nextPage - 1);
        // Un marqueur ne peut faire avancer le flux que vers une page future.
        // Un doublon ou un marqueur périmé ne doit pas empêcher la prochaine
        // vraie feuille structurelle d'occuper sa propre page.
        if (target > visualIndex) {
          while (visualIndex < target) {
            layouts[visualIndex] ??= active;
            visualIndex += 1;
          }
          breakSincePage = true;
        }
      }
      continue;
    }

    if (seenPage && !breakSincePage) {
      visualIndex = Math.min(count - 1, visualIndex + 1);
    }
    seenPage = true;
    breakSincePage = false;
    structuralPageIndex += 1;

    let page: Record<string, unknown> = {};
    const raw = element.dataset["pageSettings"];
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          page = parsed as Record<string, unknown>;
        }
      } catch {
        // Une feuille mal formée hérite des réglages par défaut sans bloquer les autres.
      }
    }

    // Les attributs importés ne pilotent jamais directement la géométrie :
    // ils passent d'abord par le normaliseur commun aux moteurs Writer/PDF.
    // Les champs inconnus restent conservés, mais les valeurs physiques
    // invalides retombent sur les réglages sûrs du document.
    page = normalizeWriterPageSettings(page, defaults as unknown as Record<string, unknown>);

    // Les dimensions exactes du DOCX priment sur le preset de menu (A4/A5).
    // Sans cela, le texte pouvait être correctement importé mais le papier
    // visuel et ses repères restaient à la taille A4 sur toutes les sections.
    const pageSize = resolveWriterVisualPageDimensions(page, defaults.format, defaults.orientation);
    const margin = page["margin"] === "Normales" || page["margin"] === "Étroites" || page["margin"] === "Larges"
      ? page["margin"]
      : defaults.margin;
    // La couleur visuelle est globale : les anciennes couleurs par section
    // ne doivent pas créer de pages de teintes différentes.
    const pageColor = paperBackground;

    active = {
      width: pageSize.width,
      height: pageSize.height,
      top: 0,
      printTop: 0,
      margin,
      headerDistance: typeof page["headerDistance"] === "string"
        ? page["headerDistance"]
        : (defaults.headerDistance || "1.25cm"),
      footerDistance: typeof page["footerDistance"] === "string"
        ? page["footerDistance"]
        : (defaults.footerDistance || "1.25cm"),
      pageColor,
      settings: { ...defaults, ...page },
      pageId: element.dataset["pageId"] || null,
      structuralPageIndex,
    };
    if (visualIndex < count) layouts[visualIndex] = active;
  }

  let top = 0;
  let printTop = 0;
  return Array.from({ length: count }, (_, index) => {
    const page = layouts[index] ?? (index > 0 ? layouts[index - 1] : undefined) ?? fallback;
    const positioned = { ...page, top, printTop };
    top += page.height + pageSpacing;
    printTop += page.height;
    return positioned;
  });
}

export type WriterPageSurfaceMarkerMeasurement = {
  nextPage: number;
  /** Position de la coupure, relative au haut de writer-paper-host, en pixels écran. */
  top: number;
  /** Facteur de zoom entre le rectangle écran et les pixels CSS du papier. */
  scale: number;
  /** Fin de l'interstice bleu et début de la vraie feuille suivante, en pixels papier. */
  separatorEnd: number;
};

export type WriterStructuralPageMeasurement = {
  structuralPageIndex: number;
  pageId: string | null;
  /** Haut de la feuille structurelle, relatif à writer-paper-host, en pixels écran. */
  top: number;
  scale: number;
};

/**
 * Aligne chaque fond blanc sur la position DOM réelle de sa feuille.
 * AutoPages réserve une hauteur variable selon le contenu restant, les marges
 * et les notes : un pas fixe (hauteur A4 + 16px) désynchronise donc le papier
 * des coupures, et laisse parfois le texte sur le fond du bureau.
 */
export function resolveWriterVisualPageTops(
  pages: Array<Pick<WriterVisualPageLayout, "height" | "structuralPageIndex" | "pageId">>,
  markers: WriterPageSurfaceMarkerMeasurement[],
  structuralPages: WriterStructuralPageMeasurement[],
  pageSpacing = 16,
): number[] {
  if (!pages.length) return [];
  const tops: Array<number | undefined> = Array(pages.length).fill(undefined);
  tops[0] = 0;

  // Indexer les pages structurelles une seule fois : findIndex dans cette
  // boucle coûtait O(pages × sections) et ralentissait fortement les mémoires
  // de plusieurs milliers de pages à chaque mesure du papier.
  const firstPageIndexByStructure = new Map<number, number>();
  const pageIndexById = new Map<string, number>();
  pages.forEach((page, index) => {
    if (!firstPageIndexByStructure.has(page.structuralPageIndex)) {
      firstPageIndexByStructure.set(page.structuralPageIndex, index);
    }
    // Une section peut contenir plusieurs feuilles de continuation : son ancre
    // désigne sa première feuille uniquement. Les suivantes sont positionnées
    // par les marqueurs de coupure, jamais par une réécriture vers la dernière.
    if (page.pageId !== null && !pageIndexById.has(page.pageId)) pageIndexById.set(page.pageId, index);
  });

  // Les vraies frontières de section sont les ancres les plus fiables :
  // les deux index permettent une résolution O(1), même si 10 000 pages
  // appartiennent à une seule section structurelle.
  for (const measured of structuralPages) {
    if (!Number.isFinite(measured.top) || !Number.isFinite(measured.scale) || measured.scale <= 0) continue;
    const pageIndex = measured.pageId === null
      ? firstPageIndexByStructure.get(measured.structuralPageIndex)
      : pageIndexById.get(measured.pageId);
    // La première section commence déjà à l'origine du papier (page 1).
    // Ne jamais réutiliser sa mesure pour ancrer sa continuation page 2.
    if (pageIndex === undefined || pageIndex <= 0 || tops[pageIndex] !== undefined) continue;
    tops[pageIndex] = measured.top / measured.scale;
  }

  // Les continuations d'une même section sont ancrées à la fin réelle du
  // séparateur AutoPages, juste après l'interstice et avant la marge haute.
  for (const measured of markers) {
    const pageIndex = measured.nextPage - 1;
    if (!Number.isInteger(measured.nextPage) || pageIndex < 1 || pageIndex >= pages.length
      || tops[pageIndex] !== undefined
      || !Number.isFinite(measured.top)
      || !Number.isFinite(measured.scale) || measured.scale <= 0
      || !Number.isFinite(measured.separatorEnd) || measured.separatorEnd < 0) continue;
    tops[pageIndex] = measured.top / measured.scale + measured.separatorEnd;
  }

  // Secours uniquement pour une page dont le DOM n'expose pas encore d'ancre.
  // Les positions déjà mesurées ne sont jamais remplacées par un pas théorique.
  for (let index = 1; index < pages.length; index += 1) {
    const previousTop = tops[index - 1] ?? 0;
    const previousHeight = Math.max(1, pages[index - 1]?.height || 1123);
    const previousBottom = previousTop + previousHeight;
    const candidate = tops[index];
    // Une ancre peut être numériquement valide tout en tombant dans la feuille
    // précédente ou dans son interstice de séparation (DOM transitoire, zoom
    // ou mesure obsolète). Une vraie feuille doit respecter le gap minimal.
    const minimumNextTop = previousBottom + Math.max(0, pageSpacing);
    // Une coupure peut placer exactement la page suivante au bord de la
    // précédente : ce cas est déjà une frontière mesurée valide. En revanche,
    // toute valeur strictement dans l'interstice (0 à pageSpacing) est une
    // mesure partielle/obsolète et doit être ramenée au gap complet.
    const candidateIsValid = candidate !== undefined
      && Number.isFinite(candidate)
      && (candidate === previousBottom || candidate >= minimumNextTop);
    tops[index] = candidateIsValid ? candidate : minimumNextTop;
  }
  return tops as number[];
}

/** Dimensions physiques exactes d'une feuille, y compris les formats DOCX personnalisés. */
export function resolveWriterVisualPageDimensions(
  page: Record<string, unknown>,
  fallbackFormat: PageSettings["format"],
  fallbackOrientation: PageSettings["orientation"],
): { width: number; height: number } {
  const customWidth = Number(page["pageWidthPx"]);
  const customHeight = Number(page["pageHeightPx"]);
  if (Number.isFinite(customWidth) && customWidth > 0
    && Number.isFinite(customHeight) && customHeight > 0) {
    return { width: customWidth, height: customHeight };
  }
  const format = typeof page["format"] === "string"
    ? page["format"] as PageSettings["format"]
    : fallbackFormat;
  const orientation = page["orientation"] === "Paysage" || page["orientation"] === "Portrait"
    ? page["orientation"]
    : fallbackOrientation;
  const size = writerPageSize(format, orientation);
  return {
    width: size.width,
    height: size.height || pageGeometry(size.width, orientation === "Paysage", format).height,
  };
}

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
  const [layout, setLayout] = useState({ width: 794, height: 1123, left: 0, top: 0, pages: 1, pageLayouts: [] as WriterVisualPageLayout[] });

  // Les appels de notes sont dans ProseMirror, mais leurs contenus sont rendus
  // dans la couche papier React. Intercepter le lien ici évite une navigation
  // par fragment vers la route globale et cible directement la note visible.
  useEffect(() => {
    const sheet = editor?.view.dom;
    const root = host.current;
    if (!sheet || !root) return;
    const handleFootnoteClick = (event: MouseEvent) => {
      const origin = event.target;
      if (!(origin instanceof Element)) return;
      const link = origin.closest<HTMLAnchorElement>("a.footnote-link");
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      scrollToWriterFootnote(root, link.getAttribute("href") || "");
    };
    sheet.addEventListener("click", handleFootnoteClick, true);
    return () => sheet.removeEventListener("click", handleFootnoteClick, true);
  }, [editor, layout.pages]);

  useEffect(() => {
    if (!editor || !host.current) return;
    const sheet = editor.view.dom;
    const measure = () => {
      if (!host.current) return;
      // Les coordonnées de la couche d'en-tête sont toujours exprimées en pixels papier
      // non zoomés. Le zoom visuel est appliqué une seule fois à chaque couche.
      const declaredPages = Math.max(1, Number(sheet.dataset["pages"]) || 1);
      const measuredPageLayouts = resolveWriterVisualPageLayouts(sheet, declaredPages, settings, WRITER_PAGE_SEPARATOR_GAP);
      const hostElement = host.current;
      const hostRect = hostElement?.getBoundingClientRect();
      const scaleOf = (element: HTMLElement, rect: DOMRect) =>
        rect.width > 0 && element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
      const markerMeasurements: WriterPageSurfaceMarkerMeasurement[] = hostRect
        ? Array.from(sheet.querySelectorAll<HTMLElement>(WRITER_PAGE_BREAK_SELECTOR)).map(marker => {
            const rect = marker.getBoundingClientRect();
            const style = getComputedStyle(marker);
            return {
              nextPage: Number(marker.dataset["nextPage"]),
              top: rect.top - hostRect.top,
              scale: scaleOf(marker, rect),
              separatorEnd: Number.parseFloat(style.getPropertyValue("--writer-gap-separator-end")) || 0,
            };
          })
        : [];
      const structuralMeasurements: WriterStructuralPageMeasurement[] = hostRect
        ? Array.from(sheet.querySelectorAll<HTMLElement>(WRITER_STRUCTURAL_PAGE_SELECTOR)).map((page, structuralPageIndex) => {
            const rect = page.getBoundingClientRect();
            return {
              structuralPageIndex,
              pageId: page.dataset["pageId"] || null,
              top: rect.top - hostRect.top,
              scale: scaleOf(page, rect),
            };
          })
        : [];
      const pageTops = resolveWriterVisualPageTops(measuredPageLayouts, markerMeasurements, structuralMeasurements, 16);
      const pageLayouts = measuredPageLayouts.map((page, index) => ({ ...page, top: pageTops[index] ?? page.top }));
      const pages = pageLayouts.length;
      const next = { width: writerPaperLayoutWidth(pageLayouts.map(page => page.width)), height: pageLayouts[0]?.height ?? 1123, left: 0, top: 0, pages, pageLayouts };
      setLayout(current => {
        const samePages = current.pageLayouts.length === next.pageLayouts.length && current.pageLayouts.every((page, index) => {
          const other = next.pageLayouts[index];
          return !!other && page.width === other.width && page.height === other.height && page.top === other.top && page.printTop === other.printTop && page.margin === other.margin && page.headerDistance === other.headerDistance && page.footerDistance === other.footerDistance && page.pageColor === other.pageColor && page.pageId === other.pageId && page.structuralPageIndex === other.structuralPageIndex && JSON.stringify(page.settings) === JSON.stringify(other.settings);
        });
        return current.width === next.width && current.height === next.height && current.pages === next.pages && samePages ? current : next;
      });
    };
    const observedGeometry = new WeakSet<Element>();
    let measureFrame: number | null = null;
    let needsGeometryObservation = false;
    const geometrySelector = `${WRITER_STRUCTURAL_PAGE_SELECTOR}, ${WRITER_PAGE_BREAK_SELECTOR}`;
    const observeGeometryElement = (element: HTMLElement) => {
      if (observedGeometry.has(element)) return;
      observedGeometry.add(element);
      resize.observe(element);
    };
    const observePageGeometry = () => {
      // Les feuilles et les coupures suffisent à mesurer la géométrie visuelle.
      // Observer chaque paragraphe/run ajoutait des milliers de cibles sur les
      // longs documents ; MutationObserver ci-dessous relance déjà la mesure
      // lors des changements de contenu, même si la hauteur totale reste stable.
      resize.observe(sheet);
      sheet.querySelectorAll<HTMLElement>(geometrySelector).forEach(observeGeometryElement);
    };
    const observeAddedPageGeometry = (records: MutationRecord[]) => {
      // Lorsqu'une page est ajoutée, ne parcourir que ce nouveau sous-arbre :
      // rescanner tout le document à chaque ajout rendait les imports longs
      // inutilement coûteux (O(n²) sur une succession de pages).
      records.forEach(record => record.addedNodes.forEach(node => {
        if (!(node instanceof HTMLElement)) return;
        if (node.matches(geometrySelector)) observeGeometryElement(node);
        node.querySelectorAll<HTMLElement>(geometrySelector).forEach(observeGeometryElement);
      }));
    };
    const scheduleMeasure = (observeNewGeometry = false) => {
      needsGeometryObservation ||= observeNewGeometry;
      if (measureFrame !== null) return;
      // Plusieurs mutations ProseMirror/ResizeObserver peuvent arriver pendant
      // une même frame. Regrouper les lectures DOM évite de rescanner et de
      // mesurer toutes les feuilles plusieurs fois pour une seule frappe.
      measureFrame = window.requestAnimationFrame(() => {
        measureFrame = null;
        if (needsGeometryObservation) {
          needsGeometryObservation = false;
          observePageGeometry();
        }
        measure();
      });
    };
    const resize = new ResizeObserver(() => scheduleMeasure());
    observePageGeometry();
    const mutation = new MutationObserver(records => {
      const addedGeometry = records.some(record => record.type === "childList" && record.addedNodes.length > 0);
      if (addedGeometry) observeAddedPageGeometry(records);
      scheduleMeasure(false);
    });
    mutation.observe(sheet, { attributes: true, characterData: true, childList: true, subtree: true, attributeFilter: ["data-pages", "data-page-settings", "data-next-page", "style"] });
    sheet.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
    measure();
    return () => {
      resize.disconnect();
      mutation.disconnect();
      if (measureFrame !== null) window.cancelAnimationFrame(measureFrame);
    };
  }, [editor, settings.orientation, settings.format, settings.margin, settings.pageInsets, settings.headerDistance, settings.footerDistance, settings.pageColor, settings.pageBorder, settings.watermark, settings.headerText, settings.footerText, settings.firstHeaderText, settings.firstFooterText, settings.evenHeaderText, settings.evenFooterText, settings.pageNumbers, settings.pageNumberPosition, settings.pageNumberFormat, settings.pageNumberAlign, settings.headerAlign, settings.footerAlign, settings.differentFirstPage, settings.differentOddEvenPages]);

  // Une seule lecture de l'ordre DOM attribue les appels de note à leurs pages.
  // Le parcours est recalculé à chaque rendu pour suivre immédiatement les coupures ProseMirror.
  const notesByPage = new Map<number, FootnoteItem[]>();
  const sheet = editor?.view.dom;
  if (sheet && footnotes.length > 0) {
    const pageCount = layout.pages;
    const orderedElements = Array.from(sheet.querySelectorAll<HTMLElement>(
      `${WRITER_STRUCTURAL_PAGE_SELECTOR}, ${WRITER_PAGE_BREAK_SELECTOR}, [data-fn-num]`,
    ));
    const order = orderedElements.map(element => {
      if (element.matches(WRITER_STRUCTURAL_PAGE_SELECTOR)) return { kind: "page" as const };
      if (element.matches(WRITER_PAGE_BREAK_SELECTOR)) {
        return { kind: "break" as const, page: Number(element.dataset["nextPage"]) };
      }
      return {
        kind: "footnote" as const,
        ...(element.dataset["fnId"] ? { id: element.dataset["fnId"] } : {}),
        number: Number(element.dataset["fnNum"]),
        inPage: Boolean(element.closest(WRITER_STRUCTURAL_PAGE_SELECTOR)),
      };
    });
    const pageByFootnote = resolveWriterFootnotePageIndicesInOrder(order, pageCount);
    const hostElement = host.current;
    const hostRect = hostElement?.getBoundingClientRect();
    const hostScale = hostElement && hostRect && hostElement.offsetWidth > 0 && hostRect.width > 0
      ? hostRect.width / hostElement.offsetWidth
      : 0;
    const pageGeometry = layout.pageLayouts.map(page => ({ top: page.top, height: page.height }));
    const anchorsById = new Map<string, HTMLElement>();
    sheet.querySelectorAll<HTMLElement>("[data-fn-num]").forEach(anchor => {
      const id = anchor.dataset["fnId"] || anchor.id.replace(/^fnref-/, "");
      if (id && !anchorsById.has(id)) anchorsById.set(id, anchor);
    });
    for (const footnote of footnotes) {
      const anchor = anchorsById.get(footnote.id || String(footnote.number));
      const anchorRect = anchor?.getBoundingClientRect();
      const measuredPage = anchorRect && hostRect && hostScale > 0
        ? resolveWriterFootnotePageIndexFromGeometry(
            anchorRect.top + anchorRect.height / 2,
            hostRect.top,
            hostScale,
            pageGeometry,
          )
        : null;
      // La géométrie des feuilles physiques est la source de vérité ; l'ordre
      // structurel reste le secours pendant le premier rendu ou sans mesures.
      const pageIndex = measuredPage ?? pageByFootnote.get(footnote.id || footnote.number) ?? 0;
      const pageNotes = notesByPage.get(pageIndex);
      if (pageNotes) pageNotes.push(footnote);
      else notesByPage.set(pageIndex, [footnote]);
    }
  }

  useEffect(() => {
    const sheet = editor?.view.dom, root = host.current;
    if (!sheet || !root) return;
    const measureNotesNow = () => {
      const marginPages = Array.from(root.querySelectorAll<HTMLElement>(".writer-page-margins"));
      // Construire les index DOM une seule fois par mesure évite les
      // querySelector répétés pour chaque page (quadratique sur les mémoires
      // longues). La première occurrence conserve la même priorité que
      // querySelector / Array.find dans le calcul historique.
      const surfacesByPage = new Map<number, HTMLElement>();
      root.querySelectorAll<HTMLElement>(".writer-page-surface[data-writer-page-surface]").forEach(surface => {
        const pageNumber = Number(surface.dataset["writerPageSurface"]);
        if (Number.isInteger(pageNumber) && pageNumber > 0 && !surfacesByPage.has(pageNumber)) {
          surfacesByPage.set(pageNumber, surface);
        }
      });
      const anchorsById = new Map<string, HTMLElement>();
      sheet.querySelectorAll<HTMLElement>("[data-fn-num]").forEach(anchor => {
        const id = anchor.dataset["fnId"] || anchor.id.replace(/^fnref-/, "");
        if (id && !anchorsById.has(id)) anchorsById.set(id, anchor);
      });
      const markersByPage = new Map<number, HTMLElement>();
      const markerMeasurements = new Map<number, { nextPage: number; top: number; remaining: number; scale: number }>();
      sheet.querySelectorAll<HTMLElement>(WRITER_PAGE_BREAK_SELECTOR).forEach(marker => {
        const nextPage = Number(marker.dataset["nextPage"]);
        if (!Number.isInteger(nextPage) || markersByPage.has(nextPage)) return;
        markersByPage.set(nextPage, marker);
        const rect = marker.getBoundingClientRect();
        const style = getComputedStyle(marker);
        markerMeasurements.set(nextPage, {
          nextPage,
          top: rect.top,
          remaining: Number.parseFloat(style.getPropertyValue("--gap-rest")),
          scale: rect.width > 0 && marker.offsetWidth > 0 ? rect.width / marker.offsetWidth : 1,
        });
      });
      // Le calque de marge n'est pas forcément rendu sur chaque page :
      // les pages sans en-tête, pied ou note sont volontairement omises.
      // Il faut donc indexer les réserves par le vrai numéro de page, jamais
      // par la position compacte de l'élément dans marginPages.
      const reserves = Array.from({ length: layout.pages }, () => 0);
      marginPages.forEach(page => {
        const pageIndex = Number(page.dataset["writerPageIndex"]);
        if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= reserves.length) return;
        const notes = page.querySelector<HTMLElement>(".writer-internal-notes");
        const firstInput = notes?.querySelector<HTMLElement>("[data-fn-input]");
        const id = firstInput?.dataset["fnInput"];
        const anchor = id ? anchorsById.get(id) ?? null : null;
        const paper = anchor?.closest<HTMLElement>(WRITER_STRUCTURAL_PAGE_SELECTOR);
        const content = paper?.querySelector<HTMLElement>(":scope > .writer-page-node-content");
        if (!notes || notes.offsetHeight <= 0) return;
        const noteRect = notes.getBoundingClientRect();
        let contentBottom = 0;
        let physicalScale = 1;
        // La limite de secours doit toujours appartenir à la feuille visuelle
        // courante. Un wrapper structurel peut contenir plusieurs pages : son
        // contentDOM.bottom ne représente donc pas le bas de chacune d'elles.
        const surface = surfacesByPage.get(pageIndex + 1) ?? null;
        if (surface) {
          const pageRect = page.getBoundingClientRect();
          const surfaceRect = surface.getBoundingClientRect();
          physicalScale = pageRect.width > 0 && page.offsetWidth > 0
            ? page.offsetWidth / pageRect.width
            : 1;
          const bottomInset = Number.parseFloat(
            getComputedStyle(page).getPropertyValue("--writer-guide-bottom"),
          ) || 0;
          contentBottom = resolveWriterPageContentBottomFromSurface(
            surfaceRect.bottom,
            bottomInset,
            physicalScale,
          );
        } else if (paper && content) {
          // Dernier secours si la surface physique n'est pas encore montée.
          const contentRect = content.getBoundingClientRect();
          const paperRect = paper.getBoundingClientRect();
          physicalScale = paperRect.width > 0 ? paper.offsetWidth / paperRect.width : 1;
          contentBottom = contentRect.bottom;
        } else {
          return;
        }
        const measuredMarker = markerMeasurements.get(pageIndex + 2);
        const visualPageBottom = resolveWriterVisualPageContentBottom(
          contentBottom,
          measuredMarker ? [measuredMarker] : [],
          pageIndex + 2,
        );
        reserves[pageIndex] = calculateWriterNoteOverlapReserve(visualPageBottom, noteRect.top, physicalScale, 10);
      });
      const value = JSON.stringify(reserves);
      if (sheet.dataset["noteReserves"] !== value) {
        sheet.dataset["noteReserves"] = value;
        sheet.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
      }
      if (sheet.dataset["noteReserve"] !== undefined) delete sheet.dataset["noteReserve"];
    };
    // ResizeObserver ne doit jamais écrire dans le DOM pendant sa phase de notification.
    // Déporter les lectures et l'éventuelle mise à jour de pagination à la frame suivante
    // évite les cycles de redimensionnement et les oscillations visibles du texte.
    let measureFrame: number | null = null;
    const measureNotes = () => {
      if (measureFrame !== null) return;
      measureFrame = window.requestAnimationFrame(() => {
        measureFrame = null;
        measureNotesNow();
      });
    };
    const observer = new ResizeObserver(measureNotes);
    // Le calcul des notes ne dépend que des pages qui en portent réellement.
    // Observer tous les nœuds du document multipliait inutilement les
    // observateurs sur les mémoires très longs (plusieurs milliers de pages).
    const observedSurfaces = new Map<number, HTMLElement>();
    root.querySelectorAll<HTMLElement>(".writer-page-surface[data-writer-page-surface]").forEach(surface => {
      const pageNumber = Number(surface.dataset["writerPageSurface"]);
      if (Number.isInteger(pageNumber) && pageNumber > 0 && !observedSurfaces.has(pageNumber)) {
        observedSurfaces.set(pageNumber, surface);
      }
    });
    const observedMarkers = new Map<number, HTMLElement>();
    sheet.querySelectorAll<HTMLElement>(WRITER_PAGE_BREAK_SELECTOR).forEach(marker => {
      const nextPage = Number(marker.dataset["nextPage"]);
      if (Number.isInteger(nextPage) && !observedMarkers.has(nextPage)) observedMarkers.set(nextPage, marker);
    });
    root.querySelectorAll<HTMLElement>(".writer-page-margins").forEach(page => {
      const notes = page.querySelector<HTMLElement>(".writer-internal-notes");
      if (!notes) return;
      observer.observe(page);
      observer.observe(notes);
      const pageIndex = Number(page.dataset["writerPageIndex"]);
      if (!Number.isInteger(pageIndex) || pageIndex < 0) return;
      const surface = observedSurfaces.get(pageIndex + 1);
      if (surface) observer.observe(surface);
      const marker = observedMarkers.get(pageIndex + 2);
      if (marker) observer.observe(marker);
    });
    measureNotes();
    return () => {
      observer.disconnect();
      if (measureFrame !== null) window.cancelAnimationFrame(measureFrame);
    };
  }, [editor, footnotes, layout.height, layout.pages, layout.pageLayouts]);

  // Mesure les bandes d'en-tête et de pied feuille par feuille.
  // Les documents importés peuvent changer de format, de marges et de distances
  // à chaque section : une réserve globale désynchronise alors le texte des pages.
  useEffect(() => {
    const sheet = editor?.view.dom, root = host.current;
    if (!sheet || !root) return;
    const structuralPages = Array.from(sheet.querySelectorAll<HTMLElement>(WRITER_STRUCTURAL_PAGE_SELECTOR));
    const structuralPageById = new Map(
      structuralPages.flatMap(page => page.dataset["pageId"] ? [[page.dataset["pageId"], page] as const] : []),
    );
    const measureMarginBands = () => {
      const reservesByPage = new Map<HTMLElement, { top: number; bottom: number }>();
      const marginPages = Array.from(root.querySelectorAll<HTMLElement>(".writer-page-margins"));
      for (const marginPage of marginPages) {
        const pageIndex = Number(marginPage.dataset["writerPageIndex"]);
        if (!Number.isInteger(pageIndex) || pageIndex < 0) continue;
        const pageLayout = layout.pageLayouts[pageIndex];
        if (!pageLayout) continue;
        const structuralPage = pageLayout.pageId
          ? structuralPageById.get(pageLayout.pageId)
          : structuralPages[pageLayout.structuralPageIndex];
        if (!structuralPage) continue;

        const headerElements = Array.from(marginPage.querySelectorAll<HTMLElement>(".writer-internal-header, .writer-header-page-number"));
        const footerElements = Array.from(marginPage.querySelectorAll<HTMLElement>(".writer-internal-footer, .writer-footer-row textarea"));
        const headerDistancePx = distanceToPixels(pageLayout.headerDistance || "1.25cm");
        const footerDistancePx = distanceToPixels(pageLayout.footerDistance || "1.25cm");
        const marginRect = marginPage.getBoundingClientRect();
        const marginScale = marginRect.width > 0 && marginPage.offsetWidth > 0
          ? marginRect.width / marginPage.offsetWidth
          : 1;
        const toPageRect = (element: HTMLElement) => {
          const rect = element.getBoundingClientRect();
          return {
            top: (rect.top - marginRect.top) / marginScale,
            bottom: (rect.bottom - marginRect.top) / marginScale,
          };
        };
        const bandHeights = resolveWriterMarginBandHeights({
          pageHeight: pageLayout.height,
          headerDistance: headerDistancePx,
          footerDistance: footerDistancePx,
          headers: headerElements.map(toPageRect),
          footers: footerElements.map(toPageRect),
        });
        const headerHeight = bandHeights.headerHeight;
        const footerHeight = bandHeights.footerHeight;
        const pageInsets = resolveWriterPageInsets(
          pageLayout.settings["pageInsets"],
          writerMarginPixels(pageLayout.margin),
        );
        const frame = resolveWriterPageFrame({
          width: pageLayout.width,
          height: pageLayout.height,
          insets: pageInsets,
          headerDistance: headerDistancePx,
          footerDistance: footerDistancePx,
          headerHeight: headerHeight + 8,
          footerHeight: footerHeight + 8,
          // Les notes restent réservées individuellement par page.
          footnoteHeight: 0,
          reserveMarginBands: true,
        });
        const previous = reservesByPage.get(structuralPage) ?? { top: 0, bottom: 0 };
        reservesByPage.set(structuralPage, {
          // Les pages de continuation d'une même section partagent leur feuille
          // structurelle : on retient la réserve la plus protectrice.
          top: Math.max(previous.top, Math.ceil(frame.body.y)),
          bottom: Math.max(previous.bottom, Math.ceil(pageLayout.height - frame.body.y - frame.body.height)),
        });
      }

      let changed = false;
      for (const page of structuralPages) {
        const reserve = reservesByPage.get(page);
        const values = reserve
          ? {
              "--writer-page-padding-top": `${reserve.top}px`,
              "--writer-page-padding-bottom": `${reserve.bottom}px`,
            }
          : null;
        for (const property of ["--writer-page-padding-top", "--writer-page-padding-bottom"]) {
          const value = values?.[property as keyof NonNullable<typeof values>] ?? "";
          if (page.style.getPropertyValue(property) !== value) {
            if (value) page.style.setProperty(property, value);
            else page.style.removeProperty(property);
            changed = true;
          }
        }
      }
      if (changed) sheet.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
    };
    const observer = new ResizeObserver(measureMarginBands);
    root.querySelectorAll(".writer-internal-header, .writer-header-page-number, .writer-internal-footer, .writer-footer-row textarea").forEach(el => observer.observe(el));
    measureMarginBands();
    return () => {
      observer.disconnect();
      for (const page of structuralPages) {
        page.style.removeProperty("--writer-page-padding-top");
        page.style.removeProperty("--writer-page-padding-bottom");
      }
    };
  }, [
    editor, layout.pageLayouts, settings.headerText, settings.footerText, settings.firstHeaderText,
    settings.firstFooterText, settings.evenHeaderText, settings.evenFooterText,
    settings.differentFirstPage, settings.differentOddEvenPages, settings.pageNumbers,
    settings.pageNumberPosition, settings.pageNumberAlign, settings.headerAlign,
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
  const sectionPageOrdinals = resolveWriterSectionPageOrdinals(layout.pageLayouts);
  const pageSpacing = WRITER_PAGE_SEPARATOR_GAP; // Interstice de bureau renforcé entre deux feuilles physiques

  const surfaceHeight = layout.pageLayouts.reduce((maximum, page) => Math.max(maximum, page.top + page.height), 0);

  return <div ref={host} className="writer-paper-host" style={{ ["--writer-paper-layout-width" as string]: `${layout.width}px` } as React.CSSProperties}>
    <div className="writer-page-surfaces" aria-hidden="true" style={{ width: layout.width, height: surfaceHeight }}>
      {layout.pageLayouts.map((page, index) => (
        <WriterPageSurface
          key={`surface-${index}`}
          page={page}
          index={index}
          layoutWidth={layout.width}
          documentSettings={settings}
        />
      ))}
    </div>
    {children}
    <div className="writer-margin-layer" style={{ width: layout.width, left: layout.left, top: layout.top, ["--margin-font" as string]: "11px", ["--note-font" as string]: "10pt", ["--writer-page-height" as string]: `${layout.height}px` } as React.CSSProperties}>
      {Array.from({ length: layout.pages }, (_, index) => {
        const notes = notesByPage.get(index) ?? [];
        const pageLayout: WriterVisualPageLayout = layout.pageLayouts[index] ?? layout.pageLayouts[index - 1] ?? {
          width: layout.width,
          height: layout.height,
          top: index * (layout.height + pageSpacing),
          printTop: index * layout.height,
          margin: settings.margin,
          headerDistance: settings.headerDistance || "1.25cm",
          footerDistance: settings.footerDistance || "1.25cm",
          pageColor: settings.pageColor || "#ffffff",
          settings: { ...settings },
          pageId: null,
          structuralPageIndex: Math.max(0, index),
        };
        const pageInset = writerMarginPixels(pageLayout.margin);
        const { left: pageInsetLeft, right: pageInsetRight } = resolveWriterPageHorizontalInsets(
          pageLayout.width,
          pageLayout.settings["pageInsets"],
          pageInset,
        );
        const pageHeaderTop = distanceToPixels(pageLayout.headerDistance);
        const pageFooterBottom = distanceToPixels(pageLayout.footerDistance);
        const pageOptions = pageLayout.settings;
        const footnotePosition = pageOptions["footnotePosition"] === "beneathText" ? "beneathText" : "pageBottom";
        const pageInsets = resolveWriterPageInsets(pageOptions["pageInsets"], pageInset);
        const pageTopInset = pageInsets.top;
        const pageBottomInset = pageInsets.bottom;
        // beneathText ancre les notes à la limite basse de la zone de texte,
        // tandis que pageBottom conserve leur placement au-dessus du pied de page.
        // Le décalage est calculé dans les dimensions physiques de la feuille,
        // indépendamment du zoom et sans modifier les marges importées.
        const beneathTextNoteStyle: React.CSSProperties | undefined = footnotePosition === "beneathText"
          ? { position: "absolute", left: 0, right: 0, bottom: resolveWriterFootnoteBottomOffset(pageBottomInset, pageFooterBottom) }
          : undefined;
        const pageAlign = (value: unknown, fallback: "left" | "center" | "right") => value === "left" || value === "center" || value === "right" ? value : fallback;
        const pageText = (key: string, fallback: string) => typeof pageOptions[key] === "string" ? pageOptions[key] as string : fallback;
        const pageBoolean = (key: string, fallback: boolean) => typeof pageOptions[key] === "boolean" ? pageOptions[key] as boolean : fallback;
        const pageNumberAlign = pageAlign(pageOptions["pageNumberAlign"], settings.pageNumberAlign || "center");
        const pageHeaderAlign = pageAlign(pageOptions["headerAlign"], settings.headerAlign || "center");
        const pageFooterAlign = pageAlign(pageOptions["footerAlign"], settings.footerAlign || "center");
        const pageNumberFormat = pageOptions["pageNumberFormat"] === "roman" ? "roman" : pageOptions["pageNumberFormat"] === "arabic" ? "arabic" : settings.pageNumberFormat;
        const sectionPageOrdinal = sectionPageOrdinals[index] ?? 1;
        const sectionPageNumber = typeof pageOptions["pageNumberFormatWord"] === "string" && pageOptions["pageNumberFormatWord"]
          ? formatWordSectionPageNumber(sectionPageOrdinal, pageOptions["pageNumberFormatWord"], pageOptions["pageNumberStart"])
          : formatPageNumber(index + 1, pageNumberFormat);
        const pageNumberPosition = pageOptions["pageNumberPosition"] === "header" ? "header" : pageOptions["pageNumberPosition"] === "footer" ? "footer" : settings.pageNumberPosition || "footer";
        const pageNumbers = pageBoolean("pageNumbers", Boolean(settings.pageNumbers));
        const differentFirstPage = pageBoolean("differentFirstPage", Boolean(settings.differentFirstPage));
        const differentOddEvenPages = pageBoolean("differentOddEvenPages", Boolean(settings.differentOddEvenPages));
        const firstPage = index === 0 && differentFirstPage;
        const evenPage = (index + 1) % 2 === 0;
        const useEvenHeaderFooter = differentOddEvenPages && evenPage && !firstPage;
        const headerValue = firstPage ? pageText("firstHeaderText", settings.firstHeaderText || "") : useEvenHeaderFooter ? pageText("evenHeaderText", settings.evenHeaderText ?? pageText("headerText", settings.headerText)) : pageText("headerText", settings.headerText);
        const footerValue = firstPage ? pageText("firstFooterText", settings.firstFooterText || "") : useEvenHeaderFooter ? pageText("evenFooterText", settings.evenFooterText ?? pageText("footerText", settings.footerText)) : pageText("footerText", settings.footerText);
        const number = pageNumbers && pageNumberPosition === "footer" ? <span className={`writer-page-number align-${pageNumberAlign}`}>{sectionPageNumber}</span> : null;
        const headerNumberSharesLine = pageHeaderAlign === "left" && pageNumberAlign === "right" && !headerValue.includes("\n");
        const headerNumberTop = pageHeaderTop + (headerValue.trim() && !headerNumberSharesLine ? Math.max(16, headerValue.split("\n").length * 16) : 0);
        const headerNumber = pageNumbers && pageNumberPosition === "header" ? <span aria-hidden="true" className={`writer-header-page-number align-${pageNumberAlign}`} style={{ position: "absolute", display: "block", top: headerNumberTop, left: pageInset, right: pageInset, pointerEvents: "none", whiteSpace: "nowrap", textAlign: pageNumberAlign }}>{sectionPageNumber}</span> : null;
        const pageBorder = pageBoolean("pageBorder", Boolean(settings.pageBorder));
        const watermark = pageText("watermark", settings.watermark || "");
        const hasMarginContent = Boolean(
          headerValue.trim() || footerValue.trim() || notes.length || number || headerNumber
          || pageBorder || watermark.trim(),
        );
        // Les repères des marges sont dessinés dans les surfaces physiques.
        // On conserve le calque léger pour les champs et notes uniquement.
        if (index > 0 && !hasMarginContent) return null;
        return <div
          key={index}
          data-writer-page-index={index}
          data-writer-source-page-index={pageLayout.structuralPageIndex}
          data-writer-source-page-id={pageLayout.pageId || undefined}
          className={`writer-page-margins${pageBorder ? " has-page-border" : ""}`}
          style={{ top: pageLayout.top, left: (layout.width - pageLayout.width) / 2, width: pageLayout.width, height: pageLayout.height, ["--writer-page-margin" as string]: `${pageInsetLeft}px`, ["--writer-page-margin-left" as string]: `${pageInsetLeft}px`, ["--writer-page-margin-right" as string]: `${pageInsetRight}px`, ["--writer-page-print-top" as string]: `${pageLayout.printTop}px`, ["--writer-guide-top" as string]: `${pageTopInset}px`, ["--writer-guide-bottom" as string]: `${pageBottomInset}px` }}
        >
          {watermark.trim() && <div className="writer-page-watermark" aria-hidden="true">{watermark}</div>}
          {(headerValue.trim() || index === 0) && <textarea ref={autoGrow} rows={1} className="writer-internal-header" aria-label={`En-tête de la page ${index + 1}`} placeholder={firstPage ? "En-tête de la première page" : "En-tête"} value={headerValue} style={{ top: pageHeaderTop, left: pageInsetLeft, width: Math.max(1, pageLayout.width - pageInsetLeft - pageInsetRight), textAlign: pageHeaderAlign, paddingLeft: pageNumbers && pageNumberPosition === "header" && pageNumberAlign === "left" ? 36 : undefined, paddingRight: pageNumbers && pageNumberPosition === "header" && pageNumberAlign === "right" ? 36 : undefined }} onPointerDown={e => { e.stopPropagation(); editor?.commands.blur(); }} onFocus={() => editor?.commands.blur()} onChange={e => { autoGrow(e.currentTarget); const key = firstPage ? "firstHeaderText" : useEvenHeaderFooter ? "evenHeaderText" : "headerText"; const value = e.target.value; setSettings(s => ({ ...s, [key]: value })); if (editor) persistWriterPageSettings(editor, { [key]: value }, pageLayout.structuralPageIndex, [key]); }} />}
          {headerNumber}
          <div className="writer-internal-bottom" style={{ bottom: pageFooterBottom, left: pageInsetLeft, right: pageInsetRight }}>
            {notes.length > 0 && <section style={beneathTextNoteStyle} data-footnote-position={footnotePosition} className={`writer-internal-notes${footnotePosition === "beneathText" ? " position-beneath-text" : " position-page-bottom"} separator-${notes[0]?.separatorStyle || "solid"}`} aria-label={`Notes de bas de page de la page ${index + 1}`}><hr />{notes.map(fn => <div key={fn.id || fn.number} id={`fn-${fn.id || fn.number}`} className="writer-note-row">
              <a href={`#fnref-${fn.id || fn.number}`} onClick={e => { e.preventDefault(); editor?.view.dom.querySelector(`#fnref-${fn.id || fn.number}`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }} aria-label={`Retour à la note ${fn.number}`}><sup>{fn.displayNumber}</sup></a>
              {editor ? <WriterFootnoteContentEditor editor={editor} item={fn} label={`Note de bas de page ${fn.number}`} className="text-[10pt] leading-snug" /> : <div className="min-w-0 flex-1 whitespace-pre-wrap text-[10pt]">{fn.note}</div>}
            </div>)}</section>}
            <div className={`writer-footer-row align-${pageNumberAlign}`}>
              {(footerValue.trim() || index === 0) && <textarea
                ref={autoGrow}
                rows={1}
                aria-label={`Pied de la page ${index + 1}`}
                value={footerValue}
                style={{ textAlign: pageFooterAlign }}
                onPointerDown={e => { e.stopPropagation(); editor?.commands.blur(); }}
                onFocus={() => editor?.commands.blur()}
                onChange={e => { autoGrow(e.currentTarget); const key = firstPage ? "firstFooterText" : useEvenHeaderFooter ? "evenFooterText" : "footerText"; const value = e.target.value; setSettings(s => ({ ...s, [key]: value })); if (editor) persistWriterPageSettings(editor, { [key]: value }, pageLayout.structuralPageIndex, [key]); }}
              />}
              {number}
            </div>
          </div>
        </div>;
      })}
    </div>
  </div>;
}
