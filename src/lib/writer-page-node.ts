import { Node, mergeAttributes, type Editor } from "@tiptap/core";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { DOMParser as ProseMirrorDOMParser, Fragment } from "@tiptap/pm/model";
import { writerPageSize, WRITER_PAPER_FORMATS, type WriterPaperFormat } from "@/lib/writer-viewport";
import { distanceToPixels, writerInkForColor, writerMarginPixels, writerMarginScale, writerPageReserves } from "@/lib/writer-layout";
const registeredCustomPrintPages = new Set<string>();

/** Enregistre une règle @page exacte pour les dimensions physiques importées. */
function ensureWriterCustomPrintPage(widthPx: number, heightPx: number, pageName?: string): string {
  const name = pageName || "bersa-custom-" + Math.round(widthPx * 100) + "-" + Math.round(heightPx * 100);
  if (typeof document === "undefined" || !document.head) return name;
  let style = document.getElementById("bersa-writer-custom-print-pages") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "bersa-writer-custom-print-pages";
    style.media = "print";
    document.head.appendChild(style);
    registeredCustomPrintPages.clear();
  }
  if (!registeredCustomPrintPages.has(name)) {
    const widthMm = widthPx * 25.4 / 96;
    const heightMm = heightPx * 25.4 / 96;
    style.appendChild(document.createTextNode("@page " + name + " { size: " + widthMm.toFixed(4) + "mm " + heightMm.toFixed(4) + "mm; margin: 0; }\n"));
    registeredCustomPrintPages.add(name);
  }
  return name;
}


/**
 * Feuille structurelle native de BERSA Writer.
 * Chaque document est composé d’une ou plusieurs feuilles, et les blocs
 * éditables restent dans le même arbre ProseMirror pour préserver les sélections,
 * l’historique, les marques et les transactions inter-pages.
 */

/**
 * Copie les seuls réglages qui décrivent la feuille dans ses attributs natifs.
 * Les préférences d'affichage (zoom, thème, règle, langue, etc.) restent hors
 * du document et ne contaminent pas les paramètres persistants de chaque page.
 */
/** Préserve les réserves physiques réelles : elles ne sont jamais réduites pour inventer une zone de rédaction minimale. */
export function resolveWriterPageVerticalReserves(
  _pageHeight: number,
  requestedTop: number,
  requestedBottom: number,
): { top: number; bottom: number } {
  const safe = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
  return {
    top: safe(requestedTop),
    bottom: safe(requestedBottom),
  };
}

const WRITER_PAGE_LAYOUT_KEYS = [
  "margin", "orientation", "format", "pageWidthPx", "pageHeightPx", "pageInsets", "pageColor", "pageBorder", "columns", "columnEqualWidth", "columnDefinitions", "columnGap", "columnSeparator",
  "headerText", "footerText", "firstHeaderText", "firstFooterText",
  "differentOddEvenPages", "evenHeaderText", "evenFooterText",
  "headerAlign", "footerAlign", "headerDistance", "footerDistance",
  "pageNumbers", "differentFirstPage", "pageNumberAlign", "pageNumberPosition", "pageNumberFormat",
  "watermark", "lineSpacing", "fontFamily", "fontSize", "lineNumbers",
] as const;


/** Relit les réglages natifs d'une feuille quand un ancien document ne possède
 * pas (ou plus) son commentaire BERSA_LAYOUT externe. Le premier bloc valide
 * fait autorité : Writer synchronise les réglages communs sur toutes les feuilles.
 */
export function extractWriterPageSettingsByPageFromHtml(html: string): Record<string, unknown>[] {
  if (typeof DOMParser === "undefined") return [];
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const settings: Record<string, unknown>[] = [];
  for (const page of Array.from(parsed.body.querySelectorAll<HTMLElement>("section[data-writer-page][data-page-settings]"))) {
    const raw = page.getAttribute("data-page-settings");
    if (!raw) continue;
    try {
      const value: unknown = JSON.parse(raw);
      if (value && typeof value === "object" && !Array.isArray(value)) settings.push(value as Record<string, unknown>);
    } catch { /* Une feuille mal formée ne doit pas empêcher de lire la suivante. */ }
  }
  return settings;
}

function stablePageSettingsValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stablePageSettingsValue).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stablePageSettingsValue(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? String(value);
}

/** Détecte les documents dont les feuilles possèdent réellement des mises en page distinctes. */
export function hasDistinctWriterPageSettings(settings: Record<string, unknown>[]): boolean {
  if (settings.length < 2) return false;
  const first = stablePageSettingsValue(settings[0]);
  return settings.slice(1).some(value => stablePageSettingsValue(value) !== first);
}

/** Retourne uniquement les réglages de page réellement modifiés.
 * Ainsi, changer le format ne remplace pas les marges propres aux autres sections importées. */
export function getWriterPageLayoutChangedKeys(previous: object | null, next: object): string[] {
  if (!previous) return [...WRITER_PAGE_LAYOUT_KEYS];
  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  return WRITER_PAGE_LAYOUT_KEYS.filter(key =>
    stablePageSettingsValue(before[key]) !== stablePageSettingsValue(after[key]),
  );
}

/** Ignore zoom and other view preferences when deciding whether page metadata must be rewritten. */
export function hasWriterPageLayoutChanged(previous: object | null, next: object): boolean {
  return getWriterPageLayoutChangedKeys(previous, next).length > 0;
}

export function extractWriterPageSettingsFromHtml(html: string): Record<string, unknown> | null {
  return extractWriterPageSettingsByPageFromHtml(html)[0] ?? null;
}

/** Reconstitue les réglages d'une feuille sans hériter de la feuille visitée avant elle. */
export function resolveWriterPageSettingsForDisplay(
  baseSettings: object,
  pageSettings: unknown,
): Record<string, unknown> {
  const page = pageSettings && typeof pageSettings === "object" && !Array.isArray(pageSettings)
    ? pageSettings as Record<string, unknown>
    : {};
  return { ...(baseSettings as Record<string, unknown>), ...page };
}

export function persistWriterPageSettings(editor: Editor, settings: object, targetPageIndex?: number, changedKeys?: readonly string[]): boolean {
  const source = settings as Record<string, unknown>;
  const pageLayout = Object.fromEntries(
    WRITER_PAGE_LAYOUT_KEYS
      .filter(key => (!changedKeys || changedKeys.includes(key)) && source[key] !== undefined)
      .map(key => [key, source[key]]),
  );
  if (Object.keys(pageLayout).length === 0) return false;

  const tr = editor.state.tr;
  let pageIndex = -1;
  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== "writerPage") return true;
    pageIndex += 1;
    if (targetPageIndex !== undefined && pageIndex !== targetPageIndex) return false;
    const current = node.attrs["pageSettings"];
    const existing = current && typeof current === "object" && !Array.isArray(current)
      ? current as Record<string, unknown>
      : {};
    const next = { ...existing, ...pageLayout };
    // Une taille DOCX personnalisée reste prioritaire tant que l'utilisateur
    // ne choisit pas explicitement un nouveau format/orientation. Ce choix
    // doit réactiver les dimensions physiques du preset, sans toucher aux
    // quatre marges importées de cette section.
    if (changedKeys && (changedKeys.includes("format") || changedKeys.includes("orientation"))
      && !changedKeys.includes("pageWidthPx") && !changedKeys.includes("pageHeightPx")) {
      delete next["pageWidthPx"];
      delete next["pageHeightPx"];
    }
    if (JSON.stringify(existing) !== JSON.stringify(next)) {
      tr.setNodeMarkup(position, undefined, { ...node.attrs, pageSettings: next });
    }
    return false;
  });
  if (!tr.docChanged) return false;
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
  return true;
}

/** Garantit une position de saisie réelle à la fin de chaque feuille.
 * Un paragraphe n'est ajouté que si la page est vide ou se termine par un bloc
 * non textuel (tableau, image, liste...). Un dernier bloc texte est déjà éditable :
 * lui ajouter un paragraphe vide créerait une ligne artificielle et fausserait
 * la mesure de l'espace disponible sur le papier.
 */
function ensureEditablePageEnd(state: import("@tiptap/pm/state").EditorState) {
  const paragraph = state.schema.nodes["paragraph"];
  if (!paragraph) return null;
  const insertions: number[] = [];
  state.doc.descendants((node, position) => {
    if (node.type.name !== "writerPage") return;
    const last = node.lastChild;
    // Tout bloc texte (paragraphe, titre, bloc de code...) offre déjà
    // une position de saisie à sa fin. N'ajoutons pas une ligne vide
    // systématique : elle fausse la hauteur utile et crée un blanc artificiel.
    if (last?.isTextblock) return false;
    insertions.push(position + node.nodeSize - 1);
    return false;
  });
  if (!insertions.length) return null;
  const tr = state.tr;
  for (const position of insertions.sort((a, b) => b - a)) {
    tr.insert(position, paragraph.createAndFill()!);
  }
  tr.setMeta("addToHistory", false);
  tr.setMeta("writerEditablePageEnd", true);
  return tr;
}

export const WriterPageNode = Node.create({
  name: "writerPage",
  // Groupe dédié : les pages sont admises à la racine du document Writer,
  // mais ne sont pas elles-mêmes des blocs insérables dans une autre page.
  group: "writerPage",
  // Tous les blocs du document sont autorisés (paragraphes, titres, listes,
  // citations, code, tableaux/images lorsque leurs extensions sont présentes).
  // block* conserve aussi la possibilité d’une feuille vide après suppression.
  content: "block*",
  defining: true,
  // Les frontières de page restent traversables par les commandes de sélection
  // et de suppression : ProseMirror peut alors normaliser une suppression
  // inter-pages sans laisser un paragraphe orphelin hors d’une feuille.
  isolating: false,

  addProseMirrorPlugins() {
    return [new Plugin({
      view(view) {
        const transaction = ensureEditablePageEnd(view.state);
        if (transaction) view.dispatch(transaction);
        return {};
      },
      appendTransaction(transactions, _oldState, newState) {
        if (!transactions.some(transaction => transaction.docChanged)) return null;
        return ensureEditablePageEnd(newState);
      },
    })];
  },

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: element => element.getAttribute("data-page-id"),
        renderHTML: attributes => attributes["pageId"]
          ? { "data-page-id": attributes["pageId"] }
          : {},
      },
      sourcePageCount: {
        default: null,
        parseHTML: element => {
          const value = Number(element.getAttribute("data-source-page-count"));
          return Number.isSafeInteger(value) && value > 0 ? value : null;
        },
        renderHTML: attributes => Number.isSafeInteger(attributes["sourcePageCount"]) && attributes["sourcePageCount"] > 0
          ? { "data-source-page-count": String(attributes["sourcePageCount"]) }
          : {},
      },
      sourcePageNumber: {
        default: null,
        parseHTML: element => {
          const value = Number(element.getAttribute("data-source-page-number"));
          return Number.isSafeInteger(value) && value > 0 ? value : null;
        },
        renderHTML: attributes => Number.isSafeInteger(attributes["sourcePageNumber"]) && attributes["sourcePageNumber"] > 0
          ? { "data-source-page-number": String(attributes["sourcePageNumber"]) }
          : {},
      },
      // Paramètres propres à cette feuille. Le JSON est conservé dans le
      // document ProseMirror/HTML afin que chaque page puisse évoluer sans
      // dépendre uniquement des réglages React globaux.
      pageSettings: {
        default: null,
        parseHTML: element => {
          const raw = element.getAttribute("data-page-settings");
          if (!raw) return null;
          try {
            const parsed: unknown = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? parsed
              : null;
          } catch {
            return null;
          }
        },
        renderHTML: attributes => {
          const value = attributes["pageSettings"];
          if (!value || typeof value !== "object" || Array.isArray(value)) return {};
          try {
            return { "data-page-settings": JSON.stringify(value) };
          } catch {
            return {};
          }
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "section[data-writer-page]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["section", mergeAttributes(HTMLAttributes, { "data-writer-page": "" }), 0];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("section");
      dom.className = "writer-page-node";
      dom.setAttribute("data-writer-page", "");
      const contentStyles = document.createElement("style");
      contentStyles.textContent = ".writer-page-node-content{box-sizing:border-box;width:100%;min-width:0;max-width:100%;overflow-wrap:break-word;white-space:normal}.writer-page-node-content img,.writer-page-node-content svg,.writer-page-node-content video,.writer-page-node-content canvas{max-width:100%;height:auto}.writer-page-node-content table{box-sizing:border-box;max-width:100%;border-collapse:collapse}.writer-page-node-content th,.writer-page-node-content td{box-sizing:border-box;min-width:0;overflow-wrap:break-word}.writer-page-node-content pre{max-width:100%;white-space:pre-wrap;overflow-wrap:break-word}";
      const contentDOM = document.createElement("div");
      contentDOM.className = "writer-page-node-content";
      contentDOM.style.boxSizing = "border-box";
      contentDOM.style.width = "100%";
      contentDOM.style.minWidth = "0";
      contentDOM.style.maxWidth = "100%";
      dom.append(contentStyles, contentDOM);

      const syncPageAttributes = (page: typeof node) => {
        const pageId = page.attrs["pageId"];
        if (typeof pageId === "string" && pageId) dom.setAttribute("data-page-id", pageId);
        else dom.removeAttribute("data-page-id");

        const sourcePageCount = page.attrs["sourcePageCount"];
        if (Number.isSafeInteger(sourcePageCount) && sourcePageCount > 0) {
          dom.setAttribute("data-source-page-count", String(sourcePageCount));
        } else {
          dom.removeAttribute("data-source-page-count");
        }

        const pageSettings = page.attrs["pageSettings"];
        const layout = pageSettings && typeof pageSettings === "object" && !Array.isArray(pageSettings)
          ? pageSettings as Record<string, unknown>
          : null;
        if (layout) {
          dom.setAttribute("data-page-settings", JSON.stringify(layout));
        } else {
          dom.removeAttribute("data-page-settings");
        }

        // Les feuilles structurelles portent leur propre géométrie visuelle.
        // Les variables restent locales à la feuille : les anciennes pages sans
        // métadonnées continuent d'hériter des réglages globaux du document.
        const setPageVariable = (name: string, value: string | null) => {
          if (value === null) dom.style.removeProperty(name);
          else dom.style.setProperty(name, value);
        };
        const format = typeof layout?.["format"] === "string"
          && (WRITER_PAPER_FORMATS as readonly string[]).includes(layout["format"])
          ? layout["format"] as WriterPaperFormat
          : null;
        const orientation = layout?.["orientation"] === "Paysage" ? "Paysage"
          : layout?.["orientation"] === "Portrait" ? "Portrait" : null;
        // Dimensions explicites pour toutes les feuilles, même les anciennes.
        const presetDimensions = writerPageSize(format ?? "A4", orientation ?? "Portrait");
        const customWidth = Number(layout?.["pageWidthPx"]);
        const customHeight = Number(layout?.["pageHeightPx"]);
        const hasCustomDimensions = Number.isFinite(customWidth) && customWidth > 0
          && Number.isFinite(customHeight) && customHeight > 0;
        const pageDimensions = hasCustomDimensions
          ? { width: customWidth, height: customHeight }
          : presetDimensions;
        const pageWidthLimit = pageDimensions.width;
        const pageHeightLimit = pageDimensions.height;
        if (hasCustomDimensions || format && orientation) {
          setPageVariable("--writer-page-width", `${pageDimensions.width}px`);
          setPageVariable("--writer-page-height", `${pageDimensions.height}px`);
        } else {
          setPageVariable("--writer-page-width", null);
          setPageVariable("--writer-page-height", null);
        }
        // Chaque section choisit sa propre règle @page à l'impression.
        // Cela évite que le format global du document écrase une section importée.
        const printOrientation = orientation === "Paysage" ? "landscape" : "portrait";
        const printPageName = hasCustomDimensions
          ? ensureWriterCustomPrintPage(pageDimensions.width, pageDimensions.height)
          : format ? ensureWriterCustomPrintPage(
              pageDimensions.width,
              pageDimensions.height,
              `bersa-${format.toLowerCase()}-${printOrientation}`,
            ) : null;
        setPageVariable("page", printPageName);

        const margin = layout?.["margin"];
        const validMargin = margin === "Normales" || margin === "Étroites" || margin === "Larges";
        const marginPx = validMargin ? writerMarginPixels(margin) : 96;
        // Le rendu du nœud structurel partage le même normaliseur que
        // l'éditeur et le papier : aucune marge importée ne peut créer une
        // géométrie différente de celle validée par le moteur central.
        // Ne pas confondre les marges calculées par défaut avec des marges
        // OOXML explicitement importées. Le normaliseur complète les valeurs
        // absentes ; utiliser son résultat ici rendrait chaque page « explicite »
        // et empêcherait les réserves mesurées d'en-tête/pied de s'appliquer.
        const normalizedInsets = layout?.["pageInsets"];
        const customInsets = normalizedInsets && typeof normalizedInsets === "object"
          ? normalizedInsets as Record<string, unknown>
          : null;
        const readInset = (key: string, fallback: number) => {
          const value = Number(customInsets?.[key]);
          // Une marge ProseMirror est une mesure physique persistante :
          // ne jamais la plafonner en fonction de la taille de la feuille.
          // Une somme impossible doit produire une zone éditable nulle,
          // et non une marge réduite qui ferait entrer le texte dans celle-ci.
          return Number.isFinite(value) && value >= 0 ? value : fallback;
        };
        if (validMargin || customInsets) {
          const scale = validMargin ? writerMarginScale(margin) : 1;
          const left = customInsets ? readInset("left", marginPx) : marginPx;
          const right = customInsets ? readInset("right", marginPx) : marginPx;
          const top = customInsets ? readInset("top", marginPx) : marginPx;
          const bottom = customInsets ? readInset("bottom", marginPx) : marginPx;
          // Les mesures importées décrivent la géométrie physique du document.
          // On conserve chaque valeur physique sans la plafonner à la feuille
          // ni redistribuer les marges pour fabriquer une zone de texte.
          // Si elles se croisent, la zone utile devient nulle : aucun texte
          // ne doit être poussé dans l'en-tête, le pied ou hors de la feuille.
          setPageVariable("--writer-margin-scale", String(scale));
          setPageVariable("--writer-page-margin", `${left}px`);
          setPageVariable("--writer-page-margin-left", `${left}px`);
          setPageVariable("--writer-page-margin-right", `${right}px`);
          setPageVariable("--writer-page-padding-x", `${left}px`);
          setPageVariable("--writer-page-padding-left", `${left}px`);
          setPageVariable("--writer-page-padding-right", `${right}px`);
          setPageVariable("--pad-x", `${left}px`);
          const headerDistance = typeof layout?.["headerDistance"] === "string" ? layout["headerDistance"] : "1.25cm";
          const footerDistance = typeof layout?.["footerDistance"] === "string" ? layout["footerDistance"] : "1.25cm";
          const reserves = writerPageReserves(marginPx, headerDistance, footerDistance);
          // WriterPaper mesure les vraies bandes d'en-tête et de pied sur
          // l'éditeur parent. Les marges propres à cette feuille restent un
          // minimum, mais ne doivent jamais écraser ces réserves mesurées.
          // Les mesures sont publiées sur le conteneur de feuille, parfois
          // au-dessus du parent DOM direct du NodeView. Lire les propriétés
          // calculées permet de récupérer les variables CSS héritées depuis ce
          // conteneur, sans réintroduire un observateur global du sous-arbre.
          // WriterPaper écrit ces réserves directement sur le conteneur
          // ProseMirror (parent immédiat du NodeView). Lire son style inline
          // évite de dépendre du support d'héritage des variables CSS calculées
          // et garantit que chaque événement relit exactement la mesure publiée.
          const parentStyle = dom.parentElement?.style;
          const measuredTop = Number.parseFloat(parentStyle?.getPropertyValue("--writer-page-padding-top") || "0") || 0;
          const measuredBottom = Number.parseFloat(parentStyle?.getPropertyValue("--writer-page-padding-bottom") || "0") || 0;
          // Avec des marges OOXML explicites, les bandes du corps sont
          // exactement celles du document source. La distance d'en-tête/pied
          // positionne ces éléments dans leurs bandes ; elle ne doit pas
          // agrandir silencieusement la marge du corps ni varier selon la page.
          // Les réserves mesurées restent un filet de sécurité uniquement pour
          // les documents sans pageInsets explicites.
          const requestedTopReserve = customInsets
            // Les marges OOXML explicites définissent déjà la limite exacte du corps.
            // La hauteur de l'en-tête est positionnée dans cette bande et ne doit
            // jamais agrandir silencieusement la marge supérieure importée.
            ? top
            : Math.max(reserves.top, distanceToPixels(headerDistance) + 30, measuredTop);
          const requestedBottomReserve = customInsets
            // Même règle pour le pied : conserver la marge source, sans la
            // remplacer par une mesure globale provenant d'une autre section.
            ? bottom
            : Math.max(reserves.bottom, distanceToPixels(footerDistance) + 30, measuredBottom);
          // Les réserves de marge et les bandes d'en-tête/pied restent exactes.
          // Si leur somme dépasse la feuille, la zone de rédaction est nulle :
          // le moteur de pagination ne doit pas déplacer le texte dans ces bandes.
          const verticalReserves = resolveWriterPageVerticalReserves(
            pageHeightLimit,
            requestedTopReserve,
            requestedBottomReserve,
          );
          const topReserve = verticalReserves.top;
          const bottomReserve = verticalReserves.bottom;
          setPageVariable("--writer-page-padding-top", `${topReserve}px`);
          setPageVariable("--writer-page-padding-bottom", `${bottomReserve}px`);
          // Les valeurs en pixels restent disponibles au moteur de mesure.
          // Le rendu les expose aussi en pourcentage de la largeur physique :
          // les paddings suivent ainsi le zoom CSS sans changer les marges du DOCX.
          const pageWidth = Math.max(1, pageWidthLimit);
          setPageVariable("--writer-page-padding-top-ratio", `${topReserve / pageWidth * 100}%`);
          setPageVariable("--writer-page-padding-bottom-ratio", `${bottomReserve / pageWidth * 100}%`);
          setPageVariable("--writer-page-padding-left-ratio", `${left / pageWidth * 100}%`);
          setPageVariable("--writer-page-padding-right-ratio", `${right / pageWidth * 100}%`);
        } else {
          setPageVariable("--writer-margin-scale", null);
          setPageVariable("--writer-page-margin", null);
          setPageVariable("--writer-page-margin-left", null);
          setPageVariable("--writer-page-margin-right", null);
          setPageVariable("--writer-page-padding-x", null);
          setPageVariable("--writer-page-padding-left", null);
          setPageVariable("--writer-page-padding-right", null);
          setPageVariable("--pad-x", null);
          setPageVariable("--writer-page-padding-top", null);
          setPageVariable("--writer-page-padding-bottom", null);
          setPageVariable("--writer-page-padding-top-ratio", null);
          setPageVariable("--writer-page-padding-bottom-ratio", null);
          setPageVariable("--writer-page-padding-left-ratio", null);
          setPageVariable("--writer-page-padding-right-ratio", null);
        }

        const pageColor = typeof layout?.["pageColor"] === "string" && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(layout["pageColor"])
          ? layout["pageColor"] : null;
        setPageVariable("--writer-page-color", pageColor);
        // Les séparateurs AutoPages héritent du papier de la feuille parente :
        // sans cette variable locale, ils reprennent le fond global du document.
        setPageVariable("--writer-paper-surface", pageColor);
        setPageVariable("--writer-ink", pageColor ? writerInkForColor(pageColor) : null);
        setPageVariable("--writer-font-family", typeof layout?.["fontFamily"] === "string" ? layout["fontFamily"] : null);
        setPageVariable("--writer-font-size", typeof layout?.["fontSize"] === "string" ? layout["fontSize"] : null);
        setPageVariable("--writer-line", typeof layout?.["lineSpacing"] === "string" ? layout["lineSpacing"] : null);
        const columns = Number(layout?.["columns"]);
        const columnCount = Number.isFinite(columns) && columns >= 1 ? Math.min(12, Math.floor(columns)) : null;
        setPageVariable("--writer-column-count", columnCount === null ? null : String(columnCount));
        if (columnCount !== null) dom.setAttribute("data-writer-columns", String(columnCount));
        else dom.removeAttribute("data-writer-columns");
        const columnGap = Number(layout?.["columnGap"]);
        setPageVariable("--writer-column-gap", Number.isFinite(columnGap) && columnGap >= 0 ? `${Math.min(72, Math.max(8, columnGap))}px` : null);
        setPageVariable("--writer-column-rule", layout?.["columnSeparator"] === true || layout?.["columnSeparator"] === "1" ? "1px solid #cbd5e1" : layout?.["columnSeparator"] === false || layout?.["columnSeparator"] === "0" ? "none" : null);
      };

      let currentNode = node;
      syncPageAttributes(currentNode);
      // Les en-têtes/pieds peuvent grandir après l'import (textarea auto-grow,
      // chargement des polices ou changement de contenu). Réappliquer alors les
      // réserves au nœud sans attendre une transaction ProseMirror.
      // Pendant la construction initiale de ProseMirror, editor.view n'est
      // pas encore disponible. Utiliser d'abord le parent DOM si présent,
      // sinon l'élément hôte fourni à Tiptap (sans accéder à editor.view).
      // WriterPaper mesure les en-têtes et pieds avec son propre ResizeObserver,
      // puis émet writer-layout-change sur EditorView.dom. Cette notification
      // ciblée suffit à actualiser les réserves de la feuille.
      // Ne pas observer le parent entier en subtree : chaque frappe, décoration
      // AutoPages ou changement de style d'une autre page déclenchait alors une
      // resynchronisation de TOUS les NodeViews. Les écritures de style se
      // répercutaient entre observateurs, provoquant des recalculs en cascade,
      // des sauts de contenu et des pages qui semblaient se reconstruire.
      const syncMeasuredReserves = () => syncPageAttributes(currentNode);
      const ownerDocument = dom.ownerDocument;
      // L'événement est émis par le conteneur de mesure du papier, qui peut
      // être un frère du NodeView et non son ancêtre DOM. Il est déjà nommé et
      // déclenché uniquement après une mesure explicite : chaque feuille doit
      // donc relire ses réserves sans filtrer sur la relation DOM de la cible.
      const onWriterLayoutChange = () => syncMeasuredReserves();
      // ProseMirror construit les NodeViews avant de les rattacher au DOM :
      // dom.parentElement peut donc être null au moment de l'abonnement.
      // Le document propriétaire reçoit le signal en phase capture dès que
      // l'éditeur est monté, y compris si son conteneur est déplacé ensuite.
      ownerDocument.addEventListener("writer-layout-change", onWriterLayoutChange, true);
      return {
        dom,
        contentDOM,
        update: nextNode => {
          if (nextNode.type !== node.type) return false;
          currentNode = nextNode;
          syncPageAttributes(currentNode);
          return true;
        },
        // Les attributs visuels de la feuille sont pilotés par les transactions
        // ProseMirror ; ignorer leur mutation DOM évite une relecture parasite.
        ignoreMutation: mutation => mutation.type === "attributes" && mutation.target === dom,
        destroy: () => {
          ownerDocument.removeEventListener("writer-layout-change", onWriterLayoutChange, true);
        },
      };
    };
  },
});


/**
 * Insère des feuilles importées au niveau racine du document Writer.
 * Les nœuds writerPage ne sont pas des blocs imbriquables : une insertion HTML
 * classique dans la page active les ferait perdre au parseur ProseMirror.
 * La page hôte est donc scindée à la sélection, puis reconstruite avant/après
 * les feuilles importées, en conservant ses propres attributs et son contenu.
 */
export function insertWriterPagesAtSelection(editor: Editor, html: string): boolean {
  if (!editor.isEditable || !html.trim()) return false;
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  let pageDepth = -1;
  for (let depth = $from.depth; depth >= 0; depth -= 1) {
    if ($from.node(depth).type.name === "writerPage") {
      pageDepth = depth;
      break;
    }
  }
  if (pageDepth < 0 || $to.depth < pageDepth || $to.node(pageDepth).type.name !== "writerPage") return false;
  const page = $from.node(pageDepth);
  const pagePos = $from.before(pageDepth);
  if ($to.before(pageDepth) !== pagePos) return false;

  const container = document.createElement("div");
  container.innerHTML = html;
  const parsed = ProseMirrorDOMParser.fromSchema(state.schema).parseSlice(container, { preserveWhitespace: "full" });
  let importedPages = parsed.content.content.slice();
  const pageType = state.schema.nodes["writerPage"];
  if (!pageType || !importedPages.length) return false;
  if (!importedPages.every(node => node.type === pageType)) {
    // Les formats sans structure de pages (texte, HTML, ODT simple) deviennent
    // une feuille importée unique au lieu d'être mêlés au papier hôte.
    if (importedPages.some(node => node.type === pageType)) return false;
    importedPages = [pageType.createChecked({}, Fragment.from(importedPages))];
  }

  const contentStart = pagePos + 1;
  const beforeOffset = Math.max(0, Math.min(page.content.size, state.selection.from - contentStart));
  const afterOffset = Math.max(beforeOffset, Math.min(page.content.size, state.selection.to - contentStart));
  const stripEmptyPlaceholder = (content: Fragment) => {
    if (
      content.childCount === 1
      && content.firstChild?.isTextblock
      && content.firstChild.content.size === 0
    ) {
      return Fragment.empty;
    }
    return content;
  };
  const beforeContent = stripEmptyPlaceholder(page.content.cut(0, beforeOffset));
  const afterContent = stripEmptyPlaceholder(page.content.cut(afterOffset));
  const paragraph = state.schema.nodes["paragraph"]?.createAndFill() ?? null;
  const existingPageIds = new Set<string>();
  state.doc.descendants(node => {
    if (node.type === pageType && typeof node.attrs["pageId"] === "string" && node.attrs["pageId"]) {
      existingPageIds.add(node.attrs["pageId"]);
    }
  });
  let generatedPageId = state.doc.childCount + 1;
  const uniquePageId = (preferred: unknown) => {
    const base = typeof preferred === "string" && preferred ? preferred : "writer-imported-page";
    if (!existingPageIds.has(base)) {
      existingPageIds.add(base);
      return base;
    }
    let candidate = "";
    do {
      candidate = base + "-import-" + generatedPageId++;
    } while (existingPageIds.has(candidate));
    existingPageIds.add(candidate);
    return candidate;
  };
  importedPages = importedPages.map(importedPage => pageType.createChecked(
    { ...importedPage.attrs, pageId: uniquePageId(importedPage.attrs["pageId"]) },
    importedPage.content,
  ));
  // Une feuille hote vide avant le point d insertion ne doit pas devenir la page 1.
  // Les pages importees prennent sa place; tout contenu existant est conserve.
  const beforePage = beforeContent.size ? pageType.createChecked(page.attrs, beforeContent) : null;
  const afterPage = afterContent.size
    ? pageType.createChecked({ ...page.attrs, pageId: uniquePageId(null) }, afterContent)
    : null;
  const replacement = [
    ...(beforePage ? [beforePage] : []),
    ...importedPages,
    ...(afterPage ? [afterPage] : []),
  ];
  let transaction = state.tr.replaceWith(pagePos, pagePos + page.nodeSize, replacement);
  const importedStart = pagePos + (beforePage?.nodeSize ?? 0);
  const lastImported = importedPages[importedPages.length - 1]!;
  const lastImportedEnd = importedStart
    + importedPages.slice(0, -1).reduce((sum, node) => sum + node.nodeSize, 0)
    + lastImported.nodeSize - 1;
  const cursor = TextSelection.near(
    transaction.doc.resolve(Math.min(lastImportedEnd, transaction.doc.content.size)),
    1,
  );
  transaction = transaction.setSelection(cursor).scrollIntoView();
  view.dispatch(transaction);
  return true;
}
