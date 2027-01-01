import { KeepBlockStyle } from "@/lib/keep-block-style";
import { WriterCharacterFormat } from "@/lib/writer-character-format";
import { CommentMark, InsertionMark, DeletionMark, TrackChanges } from "@/lib/review-marks";
import { Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import type { DocumentMenuActions } from "@/components/AppShell";
import { useEditor, EditorContent } from "@tiptap/react";
import { Extension, Node, type Editor } from "@tiptap/core";
import { WriterPageNode, persistWriterPageSettings, extractWriterPageSettingsFromHtml, extractWriterPageSettingsByPageFromHtml, hasDistinctWriterPageSettings, getWriterPageLayoutChangedKeys, resolveWriterPageSettingsForDisplay } from "@/lib/writer-page-node";
import { createWriterImageNodeView } from "@/lib/writer-image-node-view";
import { parseWriterImageDimension } from "@/lib/writer-image-model";
import { WriterShape } from "@/lib/writer-shape";
import { WriterTextBox } from "@/lib/writer-text-box";
import { normalizeWriterDocumentJson } from "@/lib/writer-document-migration";
import { normalizeWriterDocumentHtml } from "@/lib/writer-document-html-migration";
import { readWriterLocalDraft, saveWriterLocalDraft, reconcileWriterLocalValues, shouldRestoreWriterDraftOnInitialLoad } from "@/lib/writer-local-store";
import { navigateToTocTarget, refreshToc } from "@/lib/toc";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Image from "@tiptap/extension-image";
import { WriterTable, WriterTableCell, WriterTableHeader, WriterTableRow } from "@/lib/writer-table";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Underline from "@tiptap/extension-underline";
import { OrderedListStyle, ParagraphIndent } from "@/lib/writer-commands";
import { WriterLayout, Bookmark, attachLayout, extractLayout, normalizeLegacyLineSpacing , writerMarginPixels, writerMarginScale, writerPageReserves, writerInkForColor } from "@/lib/writer-layout";
import { WriterPaper } from "@/components/WriterPaper";
import { WriterMultipagePreview } from "@/components/WriterMultipagePreview";
import { WriterPaperControls } from "@/components/WriterPaperControls";
import { WRITER_PAPER_FORMATS, writerTextFit, writerViewportFit, writerPageSize, writerRulerCentimeterCount, scaleToDisplayZoom, displayZoomToScale, writerMinimumDisplayZoom, resetWriterViewportToFirstPage, type WriterFitMode } from "@/lib/writer-viewport";
import { toast } from "sonner";
import { saveDeviceFile } from "@/lib/device-save";
import { ArrowUp, Share2,
  Send,
  Loader2,
  Mic,
  Square,
  Trash2,
  X,
  FileAudio,
  Paperclip,
  RotateCcw,
  Sparkles,
  Star,
  ChevronDown,
  ChevronUp,
  History,
  PenTool,
  Copy,
  Check,
  FileDown,
  Plus,
  WandSparkles,
  Replace,
  ListTree,
  Expand,
  ListChecks,
  SpellCheck,
  BookOpen,
  Languages,
  Lightbulb,
  GraduationCap,
  BriefcaseBusiness,
  Save,
  ShieldAlert,
  Download,
  Folder,
  FileText,
  Home,
} from "lucide-react";
import { importDocumentFile, takeDocumentFile, sanitizeDocumentHtml, WRITER_IMPORT_ACCEPT } from "@/lib/document-import";
import { detectDocumentWritingProfile } from "@/lib/document-writing-profile";
import { uploadCommunity } from "@/lib/community";
import { AutoPages } from "@/lib/editor-pagination";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import type { PageSettings } from "@/components/EditorRibbon";
import { DEFAULT_WRITER_PAGE_SETTINGS } from "@/lib/writer-defaults";
import { WriterMobileCommandDock } from "@/components/WriterMobileCommandDock";
import { WriterDesktopCommandBar, type WriterOpenDraft } from "@/components/WriterDesktopCommandBar";
import { WriterShareManager } from "@/components/WriterShareManager";
import { WriterSelectionTools } from "@/components/WriterSelectionTools";
import { supabase } from "@/integrations/supabase/client";
import { useDailyQuota } from "@/components/QuotaMeter";
import { PlanQuickList } from "@/components/PlanQuickList";
import { assistantActions, contextualAssistantActions, writingTarget } from "@/lib/assistant-actions";
import { readAttachment, type Attachment } from "@/lib/attachments";
import { recordWav } from "@/lib/record-wav";
import { Footnote, Endnote, collectFootnotes, renumberFootnotes, updateFootnote, deleteFootnote, type FootnoteItem } from "@/lib/footnotes";
import { createParser } from "eventsource-parser";
import { stripMarkdown } from "@/lib/strip-markdown";
import { countWriterWords } from "@/lib/writer-statistics";
import { isWriterVerticalScrollContainer, resolveWriterVisiblePage } from "@/lib/writer-visible-page";
import { resolveWriterDocumentBaseName } from "@/lib/writer-document-name";
import { parseWriterDraft, serializeWriterDraft } from "@/lib/writer-draft";

const WriterLocaleAttributes = Extension.create({
  name: "writerLocaleAttributes",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading", "listItem", "blockquote", "tableCell", "tableHeader", "codeBlock"],
      attributes: {
        lang: {
          default: null,
          parseHTML: element => element.getAttribute("lang"),
          renderHTML: attributes => attributes["lang"] ? { lang: attributes["lang"] } : {},
        },
        dir: {
          default: null,
          parseHTML: element => element.getAttribute("dir"),
          renderHTML: attributes => attributes["dir"] ? { dir: attributes["dir"] } : {},
        },
      },
    }];
  },
});

function annotateImportedWritingHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.body.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li,td,th,pre").forEach(element => {
    const text = element.textContent || "";
    if (text.trim().length < 12) return;
    const profile = detectDocumentWritingProfile(text);
    if (profile.confidence === "low" || profile.language === "und") return;
    element.setAttribute("lang", profile.language);
    element.setAttribute("dir", profile.direction);
  });
  return parsed.body.innerHTML;
}

function applyImportedWritingProfile(
  editor: Editor,
  html: string,
  setSettings: Dispatch<SetStateAction<PageSettings>>,
) {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const profile = detectDocumentWritingProfile(parsed.body.textContent || "");
  editor.view.dom.setAttribute("dir", profile.direction);
  editor.view.dom.setAttribute("data-writer-script", profile.script);
  if (profile.language !== "und" && profile.confidence !== "low") {
    editor.view.dom.setAttribute("lang", profile.language);
    setSettings(previous => ({ ...previous, spellcheckLanguage: profile.language }));
  }
}

const WriterLink = LinkExtension.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      writerCrossReference: {
        default: null,
        parseHTML: element => element.getAttribute("data-writer-cross-reference"),
        renderHTML: attributes => attributes["writerCrossReference"]
          ? { "data-writer-cross-reference": attributes["writerCrossReference"] }
          : {},
      },
    };
  },
});
const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      sectionBreak: {
        default: false,
        parseHTML: element => element.getAttribute("data-section-break") === "true",
        renderHTML: attributes => attributes["sectionBreak"] ? { "data-section-break": "true" } : {},
      },
      sectionLayout: {
        default: null,
        parseHTML: element => element.getAttribute("data-section-layout"),
        renderHTML: attributes => attributes["sectionLayout"] ? { "data-section-layout": attributes["sectionLayout"] } : {},
      },
      // Un saut explicitement inséré doit réserver la page suivante même si
      // elle est encore vide : le curseur peut ainsi commencer à y écrire.
      forceNextPage: {
        default: false,
        parseHTML: element => element.getAttribute("data-force-next-page") === "true",
        renderHTML: attributes => attributes["forceNextPage"] ? { "data-force-next-page": "true" } : {},
      },
    };
  },
  parseHTML: () => [{ tag: "div.page-break" }],
  renderHTML: ({ node }) => ["div", {
    class: node.attrs["sectionBreak"] ? "page-break section-break" : "page-break",
    ...(node.attrs["sectionBreak"] ? { "data-section-break": "true" } : {}),
    ...(node.attrs["sectionLayout"] ? { "data-section-layout": node.attrs["sectionLayout"] } : {}),
    ...(node.attrs["forceNextPage"] ? { "data-force-next-page": "true" } : {}),
  }],
});
const WriterImage = Image.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => createWriterImageNodeView(node, editor.view, getPos);
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: element => parseWriterImageDimension(element.getAttribute("width") || (element as HTMLElement).style.width),
        renderHTML: attributes => {
          const value = attributes["width"];
          if (value == null) return {};
          return typeof value === "number" ? { width: String(value) } : { style: `width:${String(value)};` };
        },
      },
      height: {
        default: null,
        parseHTML: element => parseWriterImageDimension(element.getAttribute("height") || (element as HTMLElement).style.height),
        renderHTML: attributes => {
          const value = attributes["height"];
          if (value == null) return {};
          return typeof value === "number" ? { height: String(value) } : { style: `height:${String(value)};` };
        },
      },
      writerRotation: {
        default: 0,
        parseHTML: element => Number(element.getAttribute("data-writer-rotation")) || 0,
        renderHTML: attributes => ({ "data-writer-rotation": String(attributes["writerRotation"] ?? 0), style: `transform:rotate(${Number(attributes["writerRotation"]) || 0}deg) scale(${attributes["writerFlipH"] ? -1 : 1},${attributes["writerFlipV"] ? -1 : 1});` }),
      },
      writerShape: {
        default: "original",
        parseHTML: element => element.getAttribute("data-writer-shape") || "original",
        renderHTML: attributes => {
          const shape = String(attributes["writerShape"] || "original");
          const cornerRadius = Math.max(0, Math.min(100, Number(attributes["writerCornerRadius"] ?? 0) || 0));
          const radius = shape === "circle" ? "50%" : shape === "oval" ? "50% / 35%" : cornerRadius ? String(cornerRadius) + "px" : "0";
          const square = shape === "circle" || shape === "square";
          return { "data-writer-shape": shape, style: `border-radius:${radius};object-fit:cover;${square ? "aspect-ratio:1 / 1;" : ""}` };
        },
      },
      writerFilter: {
        default: "none",
        parseHTML: element => element.getAttribute("data-writer-filter") || "none",
        renderHTML: attributes => {
          const filters: Record<string,string> = { grayscale: "grayscale(1)", sepia: "sepia(1)", vivid: "saturate(1.7) contrast(1.08)", warm: "sepia(.25) saturate(1.2)", cool: "hue-rotate(18deg) saturate(.9)" };
          return { "data-writer-filter": String(attributes["writerFilter"] || "none"), style: `filter:${filters[String(attributes["writerFilter"])] || "none"};` };
        },
      },
      writerCrop: {
        default: "0,0,0,0",
        parseHTML: element => element.getAttribute("data-writer-crop") || "0,0,0,0",
        renderHTML: attributes => {
          const values = String(attributes["writerCrop"] || "0,0,0,0").split(",").map(Number);
          const [top = 0, right = 0, bottom = 0, left = 0] = values;
          const shape = String(attributes["writerShape"] || "original");
          const cornerRadius = Math.max(0, Math.min(100, Number(attributes["writerCornerRadius"] ?? 0) || 0));
          const radius = shape === "circle" ? "50%" : shape === "oval" ? "50% / 35%" : cornerRadius ? String(cornerRadius) + "px" : "0";
          return {
            "data-writer-crop": String(attributes["writerCrop"] || "0,0,0,0"),
            style: `clip-path:inset(${top}% ${right}% ${bottom}% ${left}% round ${radius});`,
          };
        },
      },
      writerOriginalSrc: {
        default: null,
        parseHTML: element => element.getAttribute("data-writer-original-src"),
        renderHTML: attributes => attributes["writerOriginalSrc"] ? { "data-writer-original-src": String(attributes["writerOriginalSrc"]) } : {},
      },
      writerFlipH: { default: false, parseHTML: element => element.getAttribute("data-writer-flip-h") === "true", renderHTML: a => ({ "data-writer-flip-h": String(Boolean(a["writerFlipH"])) }) },
      writerFlipV: { default: false, parseHTML: element => element.getAttribute("data-writer-flip-v") === "true", renderHTML: a => ({ "data-writer-flip-v": String(Boolean(a["writerFlipV"])) }) },
      writerWrap: {
        default: "inline",
        parseHTML: element => element.getAttribute("data-writer-wrap")
          || ((element as HTMLElement).style.float === "left" || (element as HTMLElement).style.float === "right" ? "square" : "inline"),
        renderHTML: a => ({ "data-writer-wrap": String(a["writerWrap"] || "inline") }),
      },
      writerPosition: {
        default: "inline",
        parseHTML: element => element.getAttribute("data-writer-position")
          || ((element as HTMLElement).style.float === "left" || (element as HTMLElement).style.float === "right"
            ? (element as HTMLElement).style.float
            : ((element as HTMLElement).style.marginLeft === "auto" && (element as HTMLElement).style.marginRight === "auto"
              ? "center" : "inline")),
        renderHTML: a => ({ "data-writer-position": String(a["writerPosition"] || "inline") }),
      },
      writerLayer: { default: "front", parseHTML: element => element.getAttribute("data-writer-layer") || "front", renderHTML: a => ({ "data-writer-layer": String(a["writerLayer"] || "front") }) },
      writerBorderColor: { default: "#3976c6", parseHTML: element => element.getAttribute("data-writer-border-color") || "#3976c6", renderHTML: a => ({ "data-writer-border-color": String(a["writerBorderColor"] || "#3976c6") }) },
      writerBorderWidth: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-border-width")) || 0, renderHTML: a => ({ "data-writer-border-width": String(a["writerBorderWidth"] || 0) }) },
      writerCornerRadius: { default: 0, parseHTML: element => { const raw = element.getAttribute("data-writer-corner-radius"); return raw == null ? (element.getAttribute("data-writer-shape") === "rounded" ? 14 : 0) : Math.max(0, Math.min(100, Number(raw) || 0)); }, renderHTML: a => ({ "data-writer-corner-radius": String(a["writerCornerRadius"] ?? 0) }) },
      writerBorderStyle: { default: "solid", parseHTML: element => element.getAttribute("data-writer-border-style") || "solid", renderHTML: a => ({ "data-writer-border-style": String(a["writerBorderStyle"] || "solid") }) },
      writerShadow: { default: "none", parseHTML: element => element.getAttribute("data-writer-shadow") || "none", renderHTML: a => ({ "data-writer-shadow": String(a["writerShadow"] || "none") }) },
      writerOpacity: { default: 100, parseHTML: element => Number(element.getAttribute("data-writer-opacity")) || 100, renderHTML: a => ({ "data-writer-opacity": String(a["writerOpacity"] ?? 100) }) },
      writerBrightness: { default: 100, parseHTML: element => Number(element.getAttribute("data-writer-brightness")) || 100, renderHTML: a => ({ "data-writer-brightness": String(a["writerBrightness"] ?? 100) }) },
      writerContrast: { default: 100, parseHTML: element => Number(element.getAttribute("data-writer-contrast")) || 100, renderHTML: a => ({ "data-writer-contrast": String(a["writerContrast"] ?? 100) }) },
      writerSaturation: { default: 100, parseHTML: element => Number(element.getAttribute("data-writer-saturation")) || 100, renderHTML: a => ({ "data-writer-saturation": String(a["writerSaturation"] ?? 100) }) },
      writerHue: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-hue")) || 0, renderHTML: a => ({ "data-writer-hue": String(a["writerHue"] ?? 0) }) },
      writerTemperature: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-temperature")) || 0, renderHTML: a => ({ "data-writer-temperature": String(a["writerTemperature"] ?? 0) }) },
      writerBlur: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-blur")) || 0, renderHTML: a => ({ "data-writer-blur": String(a["writerBlur"] ?? 0) }) },
      writerOverlayText: { default: "", parseHTML: element => element.getAttribute("data-writer-overlay-text") || "", renderHTML: a => ({ "data-writer-overlay-text": String(a["writerOverlayText"] || "") }) },
      writerOverlayColor: { default: "#ffffff", parseHTML: element => element.getAttribute("data-writer-overlay-color") || "#ffffff", renderHTML: a => ({ "data-writer-overlay-color": String(a["writerOverlayColor"] || "#ffffff") }) },
      writerOverlayShape: { default: "none", parseHTML: element => element.getAttribute("data-writer-overlay-shape") || "none", renderHTML: a => ({ "data-writer-overlay-shape": String(a["writerOverlayShape"] || "none") }) },
      writerGlow: { default: "none", parseHTML: element => element.getAttribute("data-writer-glow") || "none", renderHTML: a => ({ "data-writer-glow": String(a["writerGlow"] || "none") }) },
      writerSoftEdges: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-soft-edges")) || 0, renderHTML: a => ({ "data-writer-soft-edges": String(a["writerSoftEdges"] ?? 0) }) },
      writerReflection: { default: false, parseHTML: element => element.getAttribute("data-writer-reflection") === "true", renderHTML: a => ({ "data-writer-reflection": String(Boolean(a["writerReflection"])) }) },
      writerGroupId: { default: "", parseHTML: element => element.getAttribute("data-writer-group-id") || "", renderHTML: a => ({ "data-writer-group-id": String(a["writerGroupId"] || "") }) },
      writerOffsetX: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-offset-x")) || 0, renderHTML: a => ({ "data-writer-offset-x": String(a["writerOffsetX"] ?? 0) }) },
      writerOffsetY: { default: 0, parseHTML: element => Number(element.getAttribute("data-writer-offset-y")) || 0, renderHTML: a => ({ "data-writer-offset-y": String(a["writerOffsetY"] ?? 0) }) },
    };
  },
});
const paragraphs = (text: string) => stripMarkdown(text).split(/\n/).map(line => ({ type: "paragraph", ...(line ? { content: [{ type: "text", text: line }] } : {}) }));

function withWriterSourcePath(html: string, sourcePath: string) {
  const withoutMarkers = html.replace(/<span\b[^>]*data-bersa-source-path="[^"]+"[^>]*>\s*<\/span>/gi, "");
  const { html: body, layout } = extractLayout(withoutMarkers);
  const parsed = new DOMParser().parseFromString(body, "text/html");
  parsed.body.querySelectorAll("[data-bersa-source-path]").forEach(node => node.remove());
  const pages = parsed.body.querySelectorAll<HTMLElement>("section[data-writer-page]");
  let page = pages.item(pages.length - 1);
  if (!page) {
    page = parsed.createElement("section");
    page.setAttribute("data-writer-page", "");
    page.setAttribute("data-page-id", "source-page");
    while (parsed.body.firstChild) page.appendChild(parsed.body.firstChild);
    parsed.body.appendChild(page);
  }
  const marker = parsed.createElement("span");
  marker.hidden = true;
  marker.setAttribute("data-bersa-source-path", sourcePath);
  marker.setAttribute("data-bersa-source-format", "pdf");
  page.appendChild(marker);
  const normalized = parsed.body.innerHTML;
  return layout ? attachLayout(normalized, layout) : normalized;
}

const WriterDocument = Node.create({ name: "doc", topNode: true, content: "writerPage+" });
const emptyWriterDocument = { type: "doc", content: [{ type: "writerPage", attrs: { pageId: "writer-page-1" }, content: [{ type: "paragraph" }] }] };

// Les anciens documents sans ces propriétés gardent leur présentation historique.
// Ces valeurs ne s'appliquent qu'à la restauration d'un document existant.
const LEGACY_WRITER_PAGE_SETTINGS: PageSettings = {
  ...DEFAULT_WRITER_PAGE_SETTINGS,
  footerText: "", pageNumbers: false, pageNumberPosition: "footer", pageNumberAlign: "center", footerAlign: "center",
};

// Le document natif créé dans BERSA Writer est un document Word (.docx).
// Remplace une extension connue au lieu d'empiler .docx.docx.
type WriterFileExtension = "docx" | "docm" | "dotx" | "dotm" | "odt" | "rtf" | "pdf" | "txt" | "md" | "html" | "htm" | "csv" | "png" | "jpg" | "jpeg" | "jpe" | "gif" | "webp";
const withDocumentExtension = (value: string, extension: WriterFileExtension) => {
  const base = (value || "Document_BERSA").trim().replace(/\.(?:docx?|docm|dotx|dotm|odt|rtf|pdf|txt|md|html?|csv|png|jpe?g|jpe|gif|webp)$/i, "").replace(/[.\s]+$/g, "");
  const safe = (base.replace(/[^a-zA-Z0-9_-]/g, "_") || "Document_BERSA").slice(0, 180);
  return safe + "." + extension;
};

async function readLatestWriterLocalValue(key: string): Promise<string | null> {
  let localValue: string | null = null;
  try { localValue = localStorage.getItem(key); } catch {}
  const indexedValue = await readWriterLocalDraft(key);
  return reconcileWriterLocalValues(localValue, indexedValue);
}

export function HomeEditor({ embedded = false }: { embedded?: boolean }) {
  const nav = useNavigate();
  const { quota, setQuota } = useDailyQuota();
  const [action, setAction] = useState("generate");
  const [hasWriterSelection, setHasWriterSelection] = useState(false);
  const [textPanelRequest, setTextPanelRequest] = useState(0);
  const [tab, setTab] = useState(embedded ? "Mise en forme" : "Assistant");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const openFileInput = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<PageSettings>(DEFAULT_WRITER_PAGE_SETTINGS);
  const documentBasePageSettings = useRef<PageSettings>(DEFAULT_WRITER_PAGE_SETTINGS);
  const deskRef = useRef<HTMLDivElement | null>(null);
  const preserveImportedSectionSettings = useRef(false);
  // Un document explicitement transmis à l’ouverture prime sur le brouillon local précédent.
  const hasIncomingDocumentOnMount = useRef(false);
  // Conserver la charge initiale entre les reprises d'effet React (StrictMode inclus) :
  // takeDocumentFile() consomme le fichier et sessionStorage est nettoyé au premier passage.
  const initialIncomingDocument = useRef<{
    file: File | null;
    id: string | null;
    html: string | null;
    title: string | null;
  } | null>(null);
  const incomingDocumentOpened = useRef(false);
  const previousPageLayoutSettings = useRef<PageSettings | null>(null);
  const [activeStructuralPageIndex, setActiveStructuralPageIndex] = useState(0);
  const syncingVisiblePageSettings = useRef(false);
  const lastVisibleSettingsPage = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [deskEl, setDeskEl] = useState<HTMLDivElement | null>(null);
  const [fitText, setFitText] = useState(true);
  const [fitMode, setFitMode] = useState<WriterFitMode>("auto");
  const [baseScale, setBaseScale] = useState(0.435);
  const baseScaleRef = useRef(baseScale);
  baseScaleRef.current = baseScale;
  const minimumZoom = (reference = baseScaleRef.current, mode: WriterFitMode = fitMode) => writerMinimumDisplayZoom(deskRef.current?.clientWidth || window.innerWidth, settings.orientation, settings.format, reference, 16, mode);
  const fitPaper = (mode: WriterFitMode = "auto") => {
    const desk = deskRef.current;
    if (!desk) return;
    setFitMode(mode);
    setFitText(true);
    const fit = writerViewportFit(desk.clientWidth, desk.clientHeight, settings.orientation, settings.format, mode);
    setBaseScale(fit.scale);
    setSettings(s => ({ ...s, viewMode: "page", zoom: `${mode === "page" ? 100 : writerMinimumDisplayZoom(desk.clientWidth, settings.orientation, settings.format, fit.scale, 16, mode)}%` }));
    requestAnimationFrame(() => { desk.scrollLeft = fit.scrollLeft; desk.scrollTop = 0; });
  };
  const [recording, setRecording] = useState(false);
  const [audio, setAudio] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [transcribing, setTranscribing] = useState(false);
  const recorder = useRef<Awaited<ReturnType<typeof recordWav>> | null>(null);
   const [footnotes, setFootnotes] = useState<FootnoteItem[]>([]);
    const [promptInput, setPromptInput] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  // Historique des demandes posées à l'Assistant
  const [history, setHistory] = useState<Array<{ id: string; prompt: string; action: string; time: string }>>([]);
  const conversationRef = useRef<Array<{ role: "user" | "assistant"; content: string }>>([]);
  // Décalage pour remonter la capsule au-dessus du clavier virtuel mobile
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  // Affichage aéré et épuré (sans encombrement)
  
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [dockPanelOpen, setDockPanelOpen] = useState(false);
  const [statusPanel, setStatusPanel] = useState<"stats" | "zoom" | null>(null);
  useEffect(() => {
    if (statusPanel !== "zoom") return;
    const timeout = window.setTimeout(() => setStatusPanel(current => current === "zoom" ? null : current), 5000);
    return () => window.clearTimeout(timeout);
  }, [statusPanel]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [showHistory, setShowHistory] = useState(false);
  const [openAssistantTools, setOpenAssistantTools] = useState(false);
  
  
  const [generatedResponse, setGeneratedResponse] = useState("");
  const [showResultCard, setShowResultCard] = useState(false);
  const [resultSelection, setResultSelection] = useState<{ from: number; to: number; text: string; wholeDocument: boolean } | null>(null);
  const [improvePreview, setImprovePreview] = useState(false);
  const [translateLanguage, setTranslateLanguage] = useState("Anglais");
  const [copied, setCopied] = useState(false);
    // Gestion de l'enregistrement Word/PDF et dossier mobile
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showShareFileModal, setShowShareFileModal] = useState(false);
  const [preparedShareFile, setPreparedShareFile] = useState<{ blob: Blob; name: string } | null>(null);
  const [preparingShareFile, setPreparingShareFile] = useState(false);
  const [docFileName, setDocFileName] = useState("Mon_Document_BERSA");
  const [exportFormat, setExportFormat] = useState<"docx" | "pdf" | "txt">("docx");
  const [preparedDocument, setPreparedDocument] = useState<{ blob: Blob; name: string } | null>(null);
  const [preparingDocument, setPreparingDocument] = useState(false);
  const [documentRevision, setDocumentRevision] = useState(0);
  const [cloudId, setCloudId] = useState<string | null>(null);
  const cloudIdRef = useRef<string | null>(null);
  const cloudUpdatedAtRef = useRef<string | null>(null);
  useEffect(() => {
    cloudIdRef.current = cloudId;
    if (!cloudId) cloudUpdatedAtRef.current = null;
  }, [cloudId]);
  const [cloudState, setCloudState] = useState("");
  const [sourceFilePath, setSourceFilePath] = useState("");
  const [versions, setVersions] = useState<Array<{ id: string; title: string; created_at: string }> | null>(null);
  const [writerDrafts, setWriterDrafts] = useState<WriterOpenDraft[]>([]);
  const closedWriterDraftIds = useRef<Set<string>>(new Set());
  const [writerDraftsLoading, setWriterDraftsLoading] = useState(false);
  const [showDocumentProperties, setShowDocumentProperties] = useState(false);
  const [showWriterShareManager, setShowWriterShareManager] = useState(false);
  const [documentCreatedAt, setDocumentCreatedAt] = useState<string | null>(null);
  const [documentModifiedAt, setDocumentModifiedAt] = useState<string | null>(null);
  const Frame = (embedded ? (({ children }: any) => <>{children}</>) : AppShell) as React.ComponentType<{
    children: ReactNode;
    minimal?: boolean;
    title?: string;
    onTitleChange?: (val: string) => void;
    documentActions?: DocumentMenuActions;
  }>;

  // Protection abonnement Standard pour les documents académiques
  const [isAcademicGenerated, setIsAcademicGenerated] = useState(false);
  const [hasStandardPlan, setHasStandardPlan] = useState<boolean | null>(null);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [subscriptionActionName, setSubscriptionActionName] = useState("enregistrer");

  const checkStandardSubscription = async (): Promise<boolean> => {
    if (hasStandardPlan !== null) return hasStandardPlan;
    try {
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes?.user) return false;
      const { data: sub } = await supabase
        .from("subscriptions")
        .select("id")
        .eq("user_id", userRes.user.id)
        .eq("status", "active")
        .gt("expires_at", new Date().toISOString())
        .limit(1);
      const active = Boolean(sub && sub.length > 0);
      setHasStandardPlan(active);
      return active;
    } catch {
      return false;
    }
  };

  const verifyStandardAccess = async (action: "copier" | "couper" | "enregistrer" | "exporter"): Promise<boolean> => {
    if (!isAcademicGenerated) return true;
    const ok = await checkStandardSubscription();
    if (!ok) {
      setSubscriptionActionName(action);
      setShowSubscriptionModal(true);
      return false;
    }
    return true;
  };

  useEffect(() => {
    const updateOffset = () => {
      const vv = window.visualViewport;
      if (!vv) return;

      // Calcul universel : écart entre la hauteur totale et la zone visible actuelle
      const layoutHeight = window.innerHeight;
      const visibleBottom = vv.height + vv.offsetTop;
      const rawOffset = Math.max(0, layoutHeight - visibleBottom);

      // Seuil de 120px pour ignorer le masquage mineur des barres de navigation
      if (rawOffset > 120 || vv.height < layoutHeight * 0.78) {
        setKeyboardOffset(rawOffset);
      } else {
        setKeyboardOffset(0);
      }
    };

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener("resize", updateOffset);
      vv.addEventListener("scroll", updateOffset);
    }
    window.addEventListener("resize", updateOffset);
    window.addEventListener("scroll", updateOffset);
    // Mesurer dès le montage : le clavier peut déjà être ouvert au rendu du dock.
    updateOffset();
    

   // Approche WPS Word : accompagnement doux du focus centré sur le curseur
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".writer-page-node")) {
        setAssistantOpen(false);
        setStatusPanel(null);
        setTimeout(() => {
          const selection = window.getSelection();
          const node = selection?.anchorNode;
          const element = (node?.nodeType === 1 ? node : node?.parentElement) as HTMLElement | null;
          if (element && deskRef.current?.contains(element)) {
            const rect = element.getBoundingClientRect();
            const visibleBottom = (window.visualViewport?.height || window.innerHeight) - 90;
            if (rect.top < 75 || rect.bottom > visibleBottom) {
              element.scrollIntoView({ block: "nearest", behavior: "smooth" });
            } 
          }
        }, 100);
      }
    };    

    const onFocusOut = () => {
      setTimeout(updateOffset, 150);
    };
    
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      if (vv) {
        vv.removeEventListener("resize", updateOffset);
        vv.removeEventListener("scroll", updateOffset);
      }
      window.removeEventListener("resize", updateOffset);
      window.removeEventListener("scroll", updateOffset);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  // Origine du document (génération académique) : détectée une seule fois au montage.
  useEffect(() => {
    try {
      const origin = sessionStorage.getItem("bersa-document-origin") || localStorage.getItem("bersa_current_draft_origin");
      if (origin === "academic_generation") setIsAcademicGenerated(true);
    } catch {}
  }, []);

  // Le contrôle doit être synchrone pendant l’événement presse-papiers :
  // preventDefault() appelé après une requête réseau ne peut plus bloquer la copie.
  useEffect(() => {
    if (!isAcademicGenerated) return;
    if (hasStandardPlan === null) void checkStandardSubscription();
    const handleClipboard = (e: ClipboardEvent) => {
      if (hasStandardPlan === true) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setSubscriptionActionName(e.type === "cut" ? "couper" : "copier");
      setShowSubscriptionModal(true);
    };
    document.addEventListener("copy", handleClipboard, true);
    document.addEventListener("cut", handleClipboard, true);
    return () => {
      document.removeEventListener("copy", handleClipboard, true);
      document.removeEventListener("cut", handleClipboard, true);
    };
  }, [isAcademicGenerated, hasStandardPlan]);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [WriterLocaleAttributes, StarterKit.configure({ document: false, link: false, underline: false, orderedList: false, heading: { levels: [1, 2, 3, 4, 5, 6] }, undoRedo: { depth: 100, newGroupDelay: 500 } }), WriterDocument, WriterPageNode, WriterCharacterFormat, TextStyleKit, WriterLink.configure({ openOnClick: false, autolink: false, linkOnPaste: false }), TextAlign.configure({ types: ["heading", "paragraph", "tableCell", "tableHeader"] }), WriterImage.configure({ allowBase64: true }), WriterShape, WriterTextBox, WriterTable.configure({ resizable: true }), WriterTableRow, WriterTableCell, WriterTableHeader, Highlight.configure({ multicolor: true }), PageBreak, Footnote, Endnote, AutoPages, KeepBlockStyle, Subscript, Superscript, Underline, OrderedListStyle, ParagraphIndent, WriterLayout, Bookmark, CommentMark, InsertionMark, DeletionMark, TrackChanges],
    content: emptyWriterDocument,
    onUpdate: ({ editor: e }) => {
      refreshToc(e);
      renumberFootnotes(e);
      setFootnotes(collectFootnotes(e));
      setDocumentRevision(n => n + 1);
      setDocumentModifiedAt(new Date().toISOString());
    },
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Texte à rédiger",
        "aria-multiline": "true",
        class: "writer-document-root",
      },
      handleDOMEvents: {
        click: (view, event) => {
          const target = event.target;
          if (!(target instanceof Element)) return false;
          const link = target.closest<HTMLAnchorElement>('a[href^="#writer-pos-"]');
          if (!link || !navigateToTocTarget(view, link.getAttribute("href") || "")) return false;
          event.preventDefault();
          return true;
        },
        contextmenu: (_view, event) => {
          const target = event.target;
          if (target instanceof Element && target.closest(".writer-page-node, .a4-page")) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
    },
  });

  // Les commandes proposées suivent le contexte réel : sélection ou document entier.
  useEffect(() => {
    if (!editor) { setHasWriterSelection(false); return; }
    const updateSelectionContext = () => {
      const { from, to } = editor.state.selection;
      setHasWriterSelection(from !== to && editor.state.doc.textBetween(from, to, "\n").trim().length > 0);
    };
    updateSelectionContext();
    editor.on("selectionUpdate", updateSelectionContext);
    return () => { editor.off("selectionUpdate", updateSelectionContext); };
  }, [editor]);
  // Toute modification des réglages de feuille est répercutée dans le modèle ProseMirror,
  // afin que les attributs pageSettings restent synchronisés avec l'interface et l'enregistrement.
  useEffect(() => {
    if (!editor) return;
    const previous = previousPageLayoutSettings.current;
    previousPageLayoutSettings.current = settings;
    if (preserveImportedSectionSettings.current) {
      preserveImportedSectionSettings.current = false;
      return;
    }
    // Un changement de page visible actualise la barre, mais ne doit pas
    // être réécrit comme une commande de mise en page.
    if (syncingVisiblePageSettings.current) {
      syncingVisiblePageSettings.current = false;
      return;
    }
    // Un changement de zoom, d'affichage ou de langue ne doit jamais
    // uniformiser les réglages natifs des différentes sections Word.
    const changedKeys = getWriterPageLayoutChangedKeys(previous, settings);
    if (changedKeys.length) {
      // Ne recopier que le paramètre explicitement modifié : un changement
      // d'orientation ne doit pas écraser les marges propres des autres sections.
      persistWriterPageSettings(editor, settings, activeStructuralPageIndex, changedKeys);
    }
  }, [editor, settings, activeStructuralPageIndex]);

  // L'impression navigateur doit respecter le même format, l'orientation et les marges que le papier affiché.
  // Le style est généré depuis les réglages actifs, sans modifier le contenu du document.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const style = document.createElement("style");
    style.dataset["bersaWriterPrintPage"] = "true";
    const format = WRITER_PAPER_FORMATS.includes(settings.format) ? settings.format : "A4";
    const paper = writerPageSize(format, settings.orientation);
    const widthMm = (paper.width * 25.4 / 96).toFixed(2);
    const heightMm = (paper.height * 25.4 / 96).toFixed(2);
    style.textContent = `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [settings.format, settings.orientation, settings.margin]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dom.setAttribute("lang", settings.spellcheckLanguage || "fr-FR");
    editor.view.dom.setAttribute("spellcheck", String(settings.spellcheck !== false));
  }, [editor, settings.spellcheckLanguage, settings.spellcheck]);

  useEffect(() => {
    const desk = deskRef.current;
    if (!desk || !editor || !fitText) return;
      const applyFit = () => {
      const fit = writerViewportFit(desk.clientWidth, desk.clientHeight, settings.orientation, settings.format, fitMode);
      setBaseScale(fit.scale);
      const nextZoom = `${fitMode === "page" ? 100 : writerMinimumDisplayZoom(desk.clientWidth, settings.orientation, settings.format, fit.scale, 16, fitMode)}%`;
      setSettings(s => s.zoom === nextZoom ? s : { ...s, zoom: nextZoom });
      requestAnimationFrame(() => { desk.scrollLeft = fit.scrollLeft; });
    };
    applyFit();
    const late = window.setTimeout(applyFit, 400);
    const resize = new ResizeObserver(applyFit);
    resize.observe(desk);
    return () => { resize.disconnect(); window.clearTimeout(late); };
  }, [editor, deskEl, fitText, fitMode, settings.orientation, settings.margin, settings.format]);

  useEffect(() => {
    const sheet = editor?.view.dom;
    if (!sheet) return;
    sheet.dispatchEvent(new CustomEvent("writer-layout-change", { bubbles: true }));
    if (fitText && deskRef.current) deskRef.current.scrollLeft = writerTextFit(deskRef.current.clientWidth, settings.orientation, settings.margin, settings.format).scrollLeft;
  }, [editor, settings.zoom, settings.orientation, settings.margin, settings.format, fitText]);

  useEffect(() => {
    if (!editor || incomingDocumentOpened.current) return;
    let cancelled = false;
    if (!initialIncomingDocument.current) {
      initialIncomingDocument.current = {
        id: sessionStorage.getItem("bersa-document-id"),
        html: sessionStorage.getItem("bersa-document-html"),
        file: takeDocumentFile(),
        title: sessionStorage.getItem("bersa-document-title"),
      };
      for (const key of ["bersa-document-id", "bersa-document-html", "bersa-document-title"]) sessionStorage.removeItem(key);
    }
    const { id, html, file, title } = initialIncomingDocument.current;
    hasIncomingDocumentOnMount.current = hasIncomingDocumentOnMount.current || Boolean(file || id || html);
    if (title) setDocFileName(title);
    const open = async () => {
      if (file || id || html) documentGeneration.current += 1;
      try {
        if (file) {
          const result = await importDocumentFile(file);
          if (cancelled) return;
          if ("warnings" in result && result.warnings?.length) {
            const warningList = result.warnings.slice(0, 4).join(" ; ");
            const remaining = result.warnings.length > 4 ? " ; +" + (result.warnings.length - 4) + " autre(s)" : "";
            toast.warning("Document ouvert avec restaurations incomplètes : " + warningList + remaining + ". Vérifiez sa mise en page avant modification ou export.");
          }
          setIsAcademicGenerated(false);
          try { sessionStorage.removeItem("bersa-document-origin"); localStorage.removeItem("bersa_current_draft_origin"); } catch {}
          const annotatedHtml = annotateImportedWritingHtml(result.html);
          let savedHtml = result.layout ? attachLayout(annotatedHtml, result.layout) : annotatedHtml;
          let sourcePathForDoc = "";
          setSourceFilePath("");
          const importedLayout = extractLayout(savedHtml).layout;
          // Afficher le document dès que son contenu est prêt : l'authentification
          // réseau ne doit jamais bloquer l'ouverture locale d'un fichier importé.
          loadWithLayout(savedHtml);
          incomingDocumentOpened.current = true;
          applyImportedWritingProfile(editor, savedHtml, setSettings);
          const { data } = await supabase.auth.getUser();
          if (cancelled) return;
          if (data.user && /\.pdf$/i.test(file.name)) {
            try {
              sourcePathForDoc = await uploadCommunity(data.user.id, file);
              setSourceFilePath(sourcePathForDoc);
            } catch { toast.warning("Le texte du PDF est importé ; la copie PDF originale n’a pas pu être conservée."); }
          }
          savedHtml = attachLayout(editor.getHTML(), importedLayout ?? layoutOf());
          if (sourcePathForDoc) savedHtml = withWriterSourcePath(savedHtml, sourcePathForDoc);
          const importedBaseName = file.name.replace(/\.[^.]+$/, "") || "Document_BERSA";
          const sourceExtension = (file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || "docx").toLowerCase();
          const supportedSourceExtensions: WriterFileExtension[] = ["docx", "docm", "dotx", "dotm", "odt", "rtf", "pdf", "txt", "md", "html", "htm", "csv", "png", "jpg", "jpeg", "jpe", "gif", "webp"];
          const importedExtension: WriterFileExtension = supportedSourceExtensions.includes(sourceExtension as WriterFileExtension) ? sourceExtension as WriterFileExtension : "docx";
          const importedCloudTitle = withDocumentExtension(importedBaseName, importedExtension).slice(0, 200);
          const importedCloudCategory = "general";
          const importedFingerprint = importedCloudTitle + "\u0000" + importedCloudCategory + "\u0000" + savedHtml;
          setDocFileName(importedBaseName);
          setCloudId(null);
          try { localStorage.removeItem("bersa_writer_active_local_draft_id"); } catch {}
          lastCloud.current = importedFingerprint;
          if (data.user) {
            localStorage.removeItem("bersa_current_draft_" + data.user.id);
            const { data: saved, error } = await supabase.from("user_docs").insert({ title: importedCloudTitle, content: savedHtml, category: importedCloudCategory, word_count: countWriterWords(editor.getText()), user_id: data.user.id }).select("id,updated_at").single();
            if (error || !saved) { lastCloud.current = ""; toast.error("Fichier ouvert, mais non enregistré en ligne."); }
            else { setCloudId(saved.id); cloudIdRef.current = saved.id; cloudUpdatedAtRef.current = saved.updated_at; lastCloud.current = importedFingerprint; toast.success("Format reconnu : ouverture dans le lecteur adapté."); nav({ to: "/lecteur/$id", params: { id: saved.id } }); }
          } else lastCloud.current = "";
        } else if (id) {
          const { data, error } = await supabase.from("user_docs").select("content,title,category,updated_at").eq("id", id).single();
          if (error || !data) throw new Error("Document indisponible.");
          if (!cancelled) {
            const sourcePath = data.content.match(/data-bersa-source-path="([^"]+)"/)?.[1] ?? "";
            loadWithLayout(data.content);
            incomingDocumentOpened.current = true;
            setDocFileName(data.title);
            setCloudId(id);
            cloudIdRef.current = id;
            cloudUpdatedAtRef.current = data.updated_at;
            try { localStorage.removeItem("bersa_writer_active_local_draft_id"); } catch {}
            setSourceFilePath(sourcePath);
            lastCloud.current = "";
            const academic = data.category === "academic";
            setIsAcademicGenerated(academic);
            try { if (academic) localStorage.setItem("bersa_current_draft_origin", "academic_generation"); else localStorage.removeItem("bersa_current_draft_origin"); } catch {}
          }
        } else if (html) {
          loadWithLayout(html);
          incomingDocumentOpened.current = true;
        }
      } catch (error) { toast.error(error instanceof Error ? error.message : "Ouverture impossible."); }
    };
    void open();
    return () => { cancelled = true; };
  }, [editor]);
  useEffect(() => {
    const assistantPrompt = sessionStorage.getItem("bersa-assistant-prompt");
    if (assistantPrompt) {
      setPromptInput(assistantPrompt);
      setOpenAssistantTools(true);
      sessionStorage.removeItem("bersa-assistant-prompt");
    }
  }, []);
  useEffect(() => {
    if (!audio) { setAudioUrl(""); return; }
    const url = URL.createObjectURL(audio);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audio]);
   const currentEditorUserId = useRef<string>("");

  useEffect(() => {
    void supabase.auth.getSession().then(async ({ data }) => {
      // getSession lit la session déjà persistée sur l’appareil sans appeler le réseau.
      // L’identifiant reste donc disponible pour restaurer le brouillon local hors ligne.
      const uid = data.session?.user.id ?? "";
      currentEditorUserId.current = uid;
      if (!editor || !uid) return;
      if (!shouldRestoreWriterDraftOnInitialLoad(hasIncomingDocumentOnMount.current, !editor.getText().trim())) {
        window.dispatchEvent(new Event("writer-local-draft-ready"));
        return;
      }
      const draftKey = `bersa_current_draft_${uid}`;
      let savedDraft: string | null = null;
      try { savedDraft = localStorage.getItem(draftKey); } catch {}
      if (!savedDraft) savedDraft = await readWriterLocalDraft(draftKey);
      if (savedDraft) {
        try { localStorage.setItem(draftKey, savedDraft); } catch {
          // IndexedDB reste la copie principale si le quota localStorage est dépassé.
        }
      }
      if (savedDraft && !editor.getText().trim()) {
        try {
          const draft = parseWriterDraft(savedDraft);
          editor.commands.setContent(normalizeWriterDocumentJson(draft.document));
          if (draft.settings) {
            const language = typeof draft.settings["spellcheckLanguage"] === "string" ? draft.settings["spellcheckLanguage"] as string : "fr-FR";
            editor.view.dom.setAttribute("lang", language);
            setSettings(current => ({ ...current, ...LEGACY_WRITER_PAGE_SETTINGS, ...draft.settings, spellcheckLanguage: language } as PageSettings));
          }
        } catch {}
      }
      // Le brouillon peut être vide : attendre l'identification évite de perdre
      // les réglages d'une feuille blanche avant que l'utilisateur soit connu.
      window.dispatchEvent(new Event("writer-local-draft-ready"));
    });
  }, [editor]);

  // Brouillon local isolé par utilisateur : sauvegarde différée après chaque modification,
  // avec écriture immédiate lorsque l'application passe en arrière-plan.
  useEffect(() => {
    if (!editor) return;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const persistLocalDraft = async () => {
      const now = new Date().toISOString();
      // Capturer le document et écrire la copie de secours synchrone avant
      // toute lecture IndexedDB : pagehide peut suspendre la page immédiatement.
      const snapshotHtml = attachLayout(editor.getHTML(), layoutOf());
      const snapshotText = editor.getText();
      const uid = currentEditorUserId.current;
      const primaryKey = uid ? `bersa_current_draft_${uid}` : null;
      const primaryJson = uid ? serializeWriterDraft(editor.getJSON(), settings) : null;
      let localStorageSaved = false;
      if (primaryKey && primaryJson !== null) {
        try {
          if (primaryJson !== localStorage.getItem(primaryKey)) {
            localStorage.setItem(primaryKey, primaryJson);
          }
          localStorageSaved = true;
        } catch {
          // IndexedDB prend le relais si le document dépasse le quota localStorage.
        }
        setDocumentModifiedAt(now);
        void saveWriterLocalDraft(primaryKey, primaryJson).then(indexedDbSaved => {
          setSaveState(indexedDbSaved || localStorageSaved ? "saved" : "idle");
        });
      }
      // Si le document ouvert provient de la liste des brouillons locaux,
      // mettre à jour cette entrée à chaque modification, sans attendre un
      // nouveau clic sur Enregistrer. Cela conserve aussi sa mise en page A4.
      try {
        const activeLocalId = await readLatestWriterLocalValue("bersa_writer_active_local_draft_id");
        if (activeLocalId) {
          const localKey = "bersa_writer_draft_" + activeLocalId;
          const previousRaw = await readLatestWriterLocalValue(localKey);
          if (previousRaw) {
            const previous = JSON.parse(previousRaw) as { createdAt?: string; [key: string]: unknown };
            const updated = {
              ...previous,
              title: docFileName,
              content: snapshotHtml,
              createdAt: previous.createdAt || now,
              updatedAt: now,
              wordCount: countWriterWords(snapshotText),
              category: isAcademicGenerated ? "academic" : "general",
            };
            const serialized = JSON.stringify(updated);
            try { localStorage.setItem(localKey, serialized); } catch {
              // Le brouillon complet reste conservé dans IndexedDB si localStorage est saturé.
            }
            void saveWriterLocalDraft(localKey, serialized);
            const rawIndex = await readLatestWriterLocalValue("bersa_writer_drafts_index");
            const index = rawIndex ? JSON.parse(rawIndex) as string[] : [];
            if (!index.includes(activeLocalId)) {
              index.unshift(activeLocalId);
              const nextIndex = JSON.stringify(index.slice(0, 40));
              try { localStorage.setItem("bersa_writer_drafts_index", nextIndex); } catch {}
              void saveWriterLocalDraft("bersa_writer_drafts_index", nextIndex);
            }
          }
        }
      } catch {
        // L'échec du brouillon secondaire ne doit pas interrompre l'autosauvegarde principale.
      }
    };
    const scheduleLocalDraft = () => {
      setSaveState("saving");
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(persistLocalDraft, 500);
    };
    const flushLocalDraft = () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = undefined;
      persistLocalDraft();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushLocalDraft();
    };
    editor.on("update", scheduleLocalDraft);
    window.addEventListener("writer-local-draft-ready", scheduleLocalDraft);
    window.addEventListener("pagehide", flushLocalDraft);
    document.addEventListener("visibilitychange", onVisibilityChange);
    scheduleLocalDraft();
    return () => {
      if (saveTimer) clearTimeout(saveTimer);
      editor.off("update", scheduleLocalDraft);
      window.removeEventListener("writer-local-draft-ready", scheduleLocalDraft);
      window.removeEventListener("pagehide", flushLocalDraft);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [editor, settings, docFileName, isAcademicGenerated]);
  
  // Zoom à deux doigts (et Ctrl + molette) sur le papier : le texte se ré-agence proportionnellement, sans flou.
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk) return;
    let start = 0, base = 1;
    const read = () => Number(desk.style.getPropertyValue("--writer-zoom")) || 1;
      const apply = (z: number, x: number, y: number) => {
      const old = read();
      // Le geste tactile suit exactement la même plage 20–400 % que le zoom
      // du ruban. La référence d'ajustement écran reste constante pendant le geste.
      const reference = Number.isFinite(baseScaleRef.current) && baseScaleRef.current > 0
        ? baseScaleRef.current
        : 0.435;
      const minimum = writerMinimumDisplayZoom(desk.clientWidth, settings.orientation, settings.format, reference, 16, fitMode);
      const next = Math.min(reference * 4, Math.max(reference * minimum / 100, z));
      const horizontal = (desk.scrollLeft + x) * next / old - x;
      const vertical = (desk.scrollTop + y) * next / old - y;
      desk.style.setProperty("--writer-zoom", String(next));
      desk.scrollLeft = horizontal; desk.scrollTop = vertical;
      return next * 100;
    };

    const dist = (t: TouchList) => { const a = t.item(0), b = t.item(1); return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0; };
    const onStart = (e: TouchEvent) => { 
      if (e.touches.length === 2) { 
        setFitText(false);
        start = dist(e.touches); 
        base = read(); 
      } 
    };
    const onMove = (e: TouchEvent) => { 
      const a = e.touches.item(0), b = e.touches.item(1); 
      if (a && b && start) { 
        e.preventDefault(); 
        const rect = desk.getBoundingClientRect(); 
        apply(base * dist(e.touches) / start, (a.clientX + b.clientX) / 2 - rect.left, (a.clientY + b.clientY) / 2 - rect.top); 
      } 
    };
    const onEnd = (e: TouchEvent) => { 
      if (start && e.touches.length < 2) { 
        start = 0; 
        const v = Math.max(writerMinimumDisplayZoom(desk.clientWidth, settings.orientation, settings.format, baseScaleRef.current, 16, fitMode), scaleToDisplayZoom(read(), baseScaleRef.current)); 
        setSettings(s => ({ ...s, zoom: `${v}%` })); 
      } 
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = desk.getBoundingClientRect();
      const mode = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? desk.clientHeight : 1;
      const next = apply(read() * Math.exp(-e.deltaY * mode * 0.0015), e.clientX - rect.left, e.clientY - rect.top) / 100;
      setFitText(false);
      setSettings(s => ({ ...s, zoom: `${Math.max(writerMinimumDisplayZoom(desk.clientWidth, settings.orientation, settings.format, baseScaleRef.current, 16, fitMode), scaleToDisplayZoom(next, baseScaleRef.current))}%` }));
    };
    desk.addEventListener("touchstart", onStart, { passive: true });
    desk.addEventListener("touchmove", onMove, { passive: false });
    desk.addEventListener("touchend", onEnd);
    desk.addEventListener("touchcancel", onEnd);
    desk.addEventListener("wheel", onWheel, { passive: false });
    return () => { desk.removeEventListener("touchstart", onStart); desk.removeEventListener("touchmove", onMove); desk.removeEventListener("touchend", onEnd); desk.removeEventListener("touchcancel", onEnd); desk.removeEventListener("wheel", onWheel); };
  }, [editor, deskEl, settings.orientation, settings.format]);
  // Maintien automatique de la session lors du retour sur l’application
  useEffect(() => {
    const keepSessionAlive = () => {
      if (document.visibilityState === "visible") {
        void supabase.auth.getSession().then(({ data }) => {
          if (data.session?.expires_at && data.session.expires_at * 1000 < Date.now() + 300000) {
            void supabase.auth.refreshSession();
          }
        });
      }
    };
    window.addEventListener("focus", keepSessionAlive);
    document.addEventListener("visibilitychange", keepSessionAlive);
    return () => {
      window.removeEventListener("focus", keepSessionAlive);
      document.removeEventListener("visibilitychange", keepSessionAlive);
    };
  }, []);
  const layoutOf = () => ({ version: 2 as const, headerText: settings.headerText, footerText: settings.footerText, firstHeaderText: settings.firstHeaderText, firstFooterText: settings.firstFooterText, evenHeaderText: settings.evenHeaderText, evenFooterText: settings.evenFooterText, differentOddEvenPages: !!settings.differentOddEvenPages, headerAlign: settings.headerAlign, footerAlign: settings.footerAlign, headerDistance: settings.headerDistance, footerDistance: settings.footerDistance, pageNumbers: !!settings.pageNumbers, pageNumberPosition: settings.pageNumberPosition, differentFirstPage: !!settings.differentFirstPage, margin: settings.margin, orientation: settings.orientation, format: settings.format, pageInsets: settings.pageInsets, columns: settings.columns, columnEqualWidth: settings.columnEqualWidth, columnDefinitions: settings.columnDefinitions, columnGap: settings.columnGap, columnSeparator: settings.columnSeparator, pageBorder: settings.pageBorder, pageBorderColor: settings.pageBorderColor, pageColor: settings.pageColor, lineSpacing: settings.lineSpacing, watermark: settings.watermark, lineNumbers: settings.lineNumbers, ruler: settings.ruler, viewMode: settings.viewMode, nightMode: settings.nightMode, eyeCare: settings.eyeCare, spellcheck: settings.spellcheck, spellcheckLanguage: settings.spellcheckLanguage, showComments: settings.showComments, showRevisions: settings.showRevisions, showMarks: settings.showMarks, fontFamily: settings.fontFamily, fontSize: settings.fontSize, pageNumberAlign: settings.pageNumberAlign, pageNumberFormat: settings.pageNumberFormat });

  const docxExportOptions = () => {
    const marginPx = writerMarginPixels(settings.margin);
    return {
      marginCm: marginPx / 37.8,
      pageInsets: settings.pageInsets,
      lineSpacing: Number(settings.lineSpacing) || 1.15,
      fontFamily: settings.fontFamily || "Aptos",
      fontSize: settings.fontSize || "11pt",
      landscape: settings.orientation === "Paysage",
      headerText: settings.headerText,
      footerText: settings.footerText,
      firstHeaderText: settings.firstHeaderText,
      firstFooterText: settings.firstFooterText,
      evenHeaderText: settings.evenHeaderText,
      evenFooterText: settings.evenFooterText,
      differentOddEvenPages: !!settings.differentOddEvenPages,
      headerAlign: settings.headerAlign,
      footerAlign: settings.footerAlign,
      headerDistance: settings.headerDistance,
      footerDistance: settings.footerDistance,
      pageNumbers: !!settings.pageNumbers,
      differentFirstPage: !!settings.differentFirstPage,
      pageNumberAlign: settings.pageNumberAlign,
      pageNumberPosition: settings.pageNumberPosition,
      pageNumberFormat: settings.pageNumberFormat,
      format: settings.format,
      columns: settings.columns,
      columnEqualWidth: settings.columnEqualWidth,
      columnDefinitions: settings.columnDefinitions,
      columnGap: settings.columnGap,
      columnSeparator: settings.columnSeparator,
      pageBorder: settings.pageBorder,
      pageBorderColor: settings.pageBorderColor,
      pageColor: settings.pageColor,
      lineNumbers: !!settings.lineNumbers,
      watermark: settings.watermark,
      title: resolveWriterDocumentBaseName(docFileName, editor?.getText() ?? ""),
      language: (() => { const profile = detectDocumentWritingProfile(editor?.getText() ?? ""); return profile.confidence === "low" || profile.language === "und" ? "fr-FR" : profile.language; })(),
      direction: detectDocumentWritingProfile(editor?.getText() ?? "").direction,
      // Les propriétés OOXML du séparateur sont stockées dans les métadonnées
      // importées du document. Les relire au moment de l'export évite de les
      // remplacer par les valeurs par défaut de l'interface.
      ...(() => {
        const importedLayout = editor ? extractLayout(editor.getHTML()).layout : null;
        return {
          footnoteSeparatorColor: importedLayout?.footnoteSeparatorColor,
          footnoteSeparatorWidth: importedLayout?.footnoteSeparatorWidth,
          footnoteSeparatorSpace: importedLayout?.footnoteSeparatorSpace,
        };
      })(),
    };
  };

  const loadWithLayout = (raw: string) => {
    if (!editor) return;
    const sourcePath = raw.match(/data-bersa-source-path="([^"]+)"/)?.[1];
    const preparedRaw = sourcePath ? withWriterSourcePath(raw, sourcePath) : raw;
    const { html: body, layout } = extractLayout(preparedRaw);
    // Les versions récentes stockent aussi la mise en page dans les attributs
    // natifs writerPage. Cette source reste récupérable même si le commentaire
    // BERSA_LAYOUT a été supprimé par un éditeur tiers ou un ancien export.
    const nativePageSettingsByPage = extractWriterPageSettingsByPageFromHtml(body);
    const nativePageSettings = nativePageSettingsByPage[0] ?? extractWriterPageSettingsFromHtml(body);
    const hasSectionSpecificPageSettings = hasDistinctWriterPageSettings(nativePageSettingsByPage);
    let content = sanitizeDocumentHtml(body);
    if (layout && layout.version !== 2) {
      const parsed = new DOMParser().parseFromString(content, "text/html");
      parsed.body.querySelectorAll<HTMLElement>("p[style],h1[style],h2[style],h3[style]").forEach(element => {
        const legacyValue = element.style.lineHeight;
        if (legacyValue) element.style.lineHeight = normalizeLegacyLineSpacing(legacyValue) || legacyValue;
      });
      content = parsed.body.innerHTML;
    }
    editor.commands.setContent(normalizeWriterDocumentHtml(content), { parseOptions: { preserveWhitespace: "full" } });
    // Un nouveau fichier ne doit jamais hériter de la position de lecture
    // du document précédent (par exemple une ancienne page 12).
    resetWriterViewportToFirstPage(deskRef.current);
    // Les documents Word peuvent conserver des identifiants de notes non contigus
    // (par exemple après suppression de notes dans Word). La pagination et les
    // ancres Writer utilisent une numérotation continue : normaliser les nœuds
    // ProseMirror avant de reconstruire la liste affichée.
    renumberFootnotes(editor);
    // setContent peut être silencieux selon la version de TipTap : synchroniser
    // explicitement la couche des notes pour les documents importés/restaurés.
    setFootnotes(collectFootnotes(editor));
    if (layout || nativePageSettings) {
      const version = layout?.version ?? 2;
      const savedSettings = layout
        ? Object.fromEntries(Object.entries(layout).filter(([key]) => key !== "version"))
        : {};
      // Les attributs de page sont la copie native la plus proche du document ;
      // ils complètent l'ancien commentaire et priment sur ses valeurs obsolètes.
      const restoredSettings = { ...savedSettings, ...(nativePageSettings ?? {}) };
      const language = typeof restoredSettings["spellcheckLanguage"] === "string"
        ? restoredSettings["spellcheckLanguage"] as string
        : "fr-FR";
      const baseSettings = { ...LEGACY_WRITER_PAGE_SETTINGS, ...savedSettings, spellcheckLanguage: language, lineSpacing: (version === 2 ? savedSettings["lineSpacing"] : normalizeLegacyLineSpacing(savedSettings["lineSpacing"] as string | undefined)) || LEGACY_WRITER_PAGE_SETTINGS.lineSpacing } as PageSettings;
      documentBasePageSettings.current = baseSettings;
      const nextSettings = { ...baseSettings, ...(nativePageSettings ?? {}) } as PageSettings;
      editor.view.dom.setAttribute("lang", language);
      // Le premier rendu React ne doit pas recopier les réglages de la 1re feuille
      // sur les autres lorsque le document contient plusieurs mises en page natives.
      preserveImportedSectionSettings.current = hasSectionSpecificPageSettings;
      setSettings(nextSettings);
      if (!hasSectionSpecificPageSettings) persistWriterPageSettings(editor, nextSettings);
    } else {
      preserveImportedSectionSettings.current = false;
      editor.view.dom.setAttribute("lang", "fr-FR");
      documentBasePageSettings.current = LEGACY_WRITER_PAGE_SETTINGS;
      setSettings(LEGACY_WRITER_PAGE_SETTINGS);
      persistWriterPageSettings(editor, LEGACY_WRITER_PAGE_SETTINGS);
    }
  };
    
  // Une seule voie cloud pour l'autosauvegarde et l'enregistrement après export local.
  const lastCloud = useRef("");
  const documentGeneration = useRef(0);
  const cloudSaveInFlight = useRef(false);
  const cloudSaveNow = useRef<(() => Promise<boolean>) | null>(null);
  useEffect(() => {
    if (!editor) return;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let pendingSave = false;
    const scheduleCloudSave = (delay = 3500) => {
      if (disposed) return;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { saveTimer = undefined; void persistCloud(); }, delay);
    };
    const persistCloud = async (): Promise<boolean> => {
      if (disposed) return false;
      if (cloudSaveInFlight.current) {
        pendingSave = true;
        setCloudState("Enregistrement en attente…");
        scheduleCloudSave(1200);
        return false;
      }
      cloudSaveInFlight.current = true;
      pendingSave = false;
      const generation = documentGeneration.current;
      // La rédaction reste locale hors réseau : ne pas lancer de requête Auth/Cloud
      // inutile et annoncer clairement que la synchronisation attend le retour d’Internet.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!disposed && generation === documentGeneration.current) {
          setCloudState("Hors ligne — brouillon conservé sur cet appareil");
        }
        cloudSaveInFlight.current = false;
        return false;
      }
      try {
        const baseHtml = attachLayout(editor.getHTML(), layoutOf());
        const html = sourceFilePath ? withWriterSourcePath(baseHtml, sourceFilePath) : baseHtml;
        const title = withDocumentExtension(docFileName, "docx").slice(0, 200);
        const category = isAcademicGenerated ? "academic" : "general";
        const fingerprint = title + "\u0000" + category + "\u0000" + html;
        if (!editor.getText().trim()) {
          if (!disposed && generation === documentGeneration.current) setCloudState("Feuille vide — rien à synchroniser");
          return false;
        }
        if (fingerprint === lastCloud.current) {
          if (!disposed && generation === documentGeneration.current) setCloudState("Document enregistré en ligne");
          return true;
        }
        const { data: u } = await supabase.auth.getUser();
        if (generation !== documentGeneration.current) return false;
        if (!u.user) {
          if (!disposed) setCloudState("Hors ligne : non connecté");
          return false;
        }
        if (!disposed) setCloudState("Enregistrement en ligne…");
        const row = {
          title,
          content: html,
          category,
          word_count: countWriterWords(editor.getText()),
          updated_at: new Date().toISOString(),
        };
        if (cloudId && !cloudUpdatedAtRef.current) {
          const current = await supabase.from("user_docs").select("updated_at").eq("id", cloudId).eq("user_id", u.user.id).maybeSingle();
          if (current.error || !current.data?.updated_at) {
            if (!disposed) setCloudState("Document indisponible : rouvrez-le avant de continuer.");
            return false;
          }
          cloudUpdatedAtRef.current = current.data.updated_at;
        }
        const expectedUpdatedAt = cloudUpdatedAtRef.current;
        if (cloudId && !expectedUpdatedAt) {
          if (!disposed) setCloudState("Révision du document indisponible : rouvrez-le avant de continuer.");
          return false;
        }
        const res = cloudId
          ? await supabase.from("user_docs").update(row).eq("id", cloudId).eq("user_id", u.user.id).eq("updated_at", expectedUpdatedAt as string).select("id,updated_at").single()
          : await supabase.from("user_docs").insert({ ...row, user_id: u.user.id }).select("id,updated_at").single();
        if (generation !== documentGeneration.current) return false;
        if (res.error || !res.data) {
          if (!disposed) setCloudState("Document modifié ailleurs : rouvrez-le pour récupérer la dernière version.");
          return false;
        }
        lastCloud.current = fingerprint;
        setCloudId(res.data.id);
        cloudIdRef.current = res.data.id;
        cloudUpdatedAtRef.current = res.data.updated_at;
        if (!disposed) setCloudState("Enregistré en ligne à " + new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
        return true;
      } catch {
        if (!disposed && generation === documentGeneration.current) setCloudState("Échec de l'enregistrement en ligne");
        return false;
      } finally {
        cloudSaveInFlight.current = false;
        if (pendingSave && !disposed && generation === documentGeneration.current) {
          pendingSave = false;
          scheduleCloudSave(1200);
        }
      }
    };
    const saveImmediately = async () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = undefined;
      return persistCloud();
    };
    cloudSaveNow.current = saveImmediately;
    const onUpdate = () => scheduleCloudSave();
    const onOffline = () => {
      if (!disposed) setCloudState("Hors ligne — brouillon conservé sur cet appareil");
    };
    const onOnline = () => {
      if (!disposed) {
        setCloudState("Connexion rétablie — synchronisation en cours…");
        scheduleCloudSave(0);
      }
    };
    editor.on("update", onUpdate);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    if (typeof navigator !== "undefined" && !navigator.onLine) onOffline();
    const safetyTimer = setInterval(() => scheduleCloudSave(0), 20000);
    scheduleCloudSave(20000);
    return () => {
      disposed = true;
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (cloudSaveNow.current === saveImmediately) cloudSaveNow.current = null;
      if (saveTimer) clearTimeout(saveTimer);
      clearInterval(safetyTimer);
      editor.off("update", onUpdate);
    };
  }, [editor, cloudId, docFileName, sourceFilePath, settings, isAcademicGenerated]);

  const saveVersion = async () => {
    if (!editor || !(await verifyStandardAccess("enregistrer"))) return;
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) { toast.error("Connectez-vous pour garder des versions."); return; }
    const stamp = new Date().toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const { error: e } = await supabase.from("user_docs").insert({ user_id: u.user.id, title: `${withDocumentExtension(docFileName, "docx").replace(/\.docx$/i, "").slice(0, 140)} — version ${stamp}.docx`, content: attachLayout(editor.getHTML(), layoutOf()), category: "version", word_count: countWriterWords(editor.getText()) });
    if (e) toast.error("Version non enregistrée."); else toast.success("Version enregistrée");
  };
  const openVersions = async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { toast.error("Connectez-vous pour consulter vos versions."); return; }
    const { data, error: e } = await supabase.from("user_docs")
      .select("id,title,created_at")
      .eq("user_id", auth.user.id)
      .eq("category", "version")
      .order("created_at", { ascending: false })
      .limit(30);
    if (e) { toast.error("Historique indisponible."); return; }
    setVersions(data ?? []);
  };
  const restoreVersion = async (id: string) => {
    if (!editor || !window.confirm("Remplacer le texte actuel par cette version ?")) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { toast.error("Connectez-vous pour restaurer une version."); return; }
    const { data, error } = await supabase.from("user_docs")
      .select("content")
      .eq("id", id)
      .eq("user_id", auth.user.id)
      .eq("category", "version")
      .single();
    if (error || !data) { toast.error("Cette version est indisponible dans votre espace."); return; }
    documentGeneration.current += 1;
    lastCloud.current = "";
    loadWithLayout(data.content);
    toast.success("Version restaurée");
    setVersions(null);
  };
  const openSaveModal = async (format?: "docx" | "pdf" | "txt", checkStandard = true) => {
    if ((checkStandard || isAcademicGenerated) && !(await verifyStandardAccess("exporter"))) return;
    if (format) setExportFormat(format);
    setShowSaveModal(true);
  };
  const exportPdf = () => { void openSaveModal("pdf"); };

  const refreshWriterDrafts = async () => {
    // Une actualisation explicite réaffiche les documents précédemment retirés de la liste.
    // Le Set reste actif pendant chaque chargement pour éviter qu'une requête déjà en cours
    // ne réinsère un document juste après que l'utilisateur a fermé sa vignette.
    closedWriterDraftIds.current.clear();
    setWriterDraftsLoading(true);
    const localDrafts: WriterOpenDraft[] = [];
    try {
      const rawIndex = await readLatestWriterLocalValue("bersa_writer_drafts_index");
      const index: string[] = rawIndex ? JSON.parse(rawIndex) : [];
      for (const id of index) {
        const draftKey = "bersa_writer_draft_" + id;
        const raw = await readLatestWriterLocalValue(draftKey);
        if (!raw) continue;
        try {
          const draft = JSON.parse(raw) as { title?: string; updatedAt?: string; wordCount?: number; content?: string };
          localDrafts.push({
            id: "local:" + id,
            title: draft.title || "Document local",
            updatedAt: draft.updatedAt || new Date().toISOString(),
            wordCount: Number(draft.wordCount) || 0,
            previewText: String(draft.content || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 220),
            previewHtml: sanitizeDocumentHtml(String(draft.content || "")).slice(0, 16000),
          });
        } catch {}
      }
    } catch {}
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        setWriterDrafts(localDrafts.filter(draft => !closedWriterDraftIds.current.has(draft.id)));
        if (!localDrafts.length) toast.info("Aucun brouillon local. Connectez-vous pour afficher les documents enregistrés dans votre espace.");
        return;
      }
      const { data, error } = await supabase.from("user_docs")
        .select("id,title,updated_at,word_count,category,content")
        .eq("user_id", auth.user.id)
        .neq("category", "version")
        .order("updated_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      const cloudDrafts = (data ?? []).map(item => ({
        id: item.id,
        title: item.title,
        updatedAt: item.updated_at || new Date().toISOString(),
        wordCount: Number(item.word_count) || 0,
        previewHtml: sanitizeDocumentHtml(String(item.content || "")).slice(0, 16000),
        previewText: String(item.content || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 220),
      }));
      const combinedDrafts = [...localDrafts, ...cloudDrafts.filter(item => !localDrafts.some(local => local.title === item.title))];
      setWriterDrafts(combinedDrafts.filter(draft => !closedWriterDraftIds.current.has(draft.id)));
    } catch {
      setWriterDrafts(localDrafts.filter(draft => !closedWriterDraftIds.current.has(draft.id)));
      if (!localDrafts.length) toast.error("Impossible de charger les brouillons enregistrés.");
    } finally {
      setWriterDraftsLoading(false);
    }
  };

  const openWriterDraft = async (id: string) => {
    if (!editor || !id) return;
    try {
      if (id.startsWith("local:")) {
        const localId = id.slice("local:".length);
        const draftKey = "bersa_writer_draft_" + localId;
        const raw = await readLatestWriterLocalValue(draftKey);
        if (!raw) throw new Error("Brouillon local introuvable.");
        const draft = JSON.parse(raw) as { content: string; title: string; createdAt?: string; updatedAt?: string; category?: string };
        documentGeneration.current += 1;
        lastCloud.current = "";
        setCloudId(null);
        setDocFileName(draft.title || "Mon_Document_BERSA");
        setSourceFilePath("");
        setIsAcademicGenerated(draft.category === "academic");
        setDocumentCreatedAt(draft.createdAt || null);
        setDocumentModifiedAt(draft.updatedAt || null);
        try { localStorage.setItem("bersa_writer_active_local_draft_id", localId); } catch {}
        void saveWriterLocalDraft("bersa_writer_active_local_draft_id", localId);
        loadWithLayout(draft.content);
        setCloudState("Brouillon local ouvert");
        toast.success("Brouillon local ouvert dans BERSA Writer.");
        return;
      }
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { toast.error("Connectez-vous pour ouvrir ce document."); return; }
      const { data, error } = await supabase.from("user_docs")
        .select("content,title,category,created_at,updated_at")
        .eq("id", id)
        .eq("user_id", auth.user.id)
        .single();
      if (error || !data) throw error || new Error("Document introuvable.");
      documentGeneration.current += 1;
      lastCloud.current = "";
      setDocFileName(data.title.replace(/\.docx?$/i, "").replace(/\.(pdf|txt)$/i, ""));
      setCloudId(id);
      cloudIdRef.current = id;
      cloudUpdatedAtRef.current = data.updated_at;
      try { localStorage.removeItem("bersa_writer_active_local_draft_id"); } catch {}
      setSourceFilePath(data.content.match(/data-bersa-source-path="([^"]+)"/)?.[1] ?? "");
      setIsAcademicGenerated(data.category === "academic");
      setDocumentCreatedAt(data.created_at || null);
      setDocumentModifiedAt(data.updated_at || null);
      loadWithLayout(data.content);
      setCloudState("Document ouvert");
      toast.success("Document ouvert dans BERSA Writer.");
    } catch {
      toast.error("Ce document n’a pas pu être ouvert.");
    }
  };

  const saveLocalWriterDraft = async (): Promise<boolean> => {
    if (!editor) return false;
    try {
      let storedActiveId: string | null = null;
      try { storedActiveId = localStorage.getItem("bersa_writer_active_local_draft_id"); } catch {}
      const id = storedActiveId || (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "local-" + Date.now());
      const now = new Date().toISOString();
      const draftKey = "bersa_writer_draft_" + id;
      const previousRaw = await readLatestWriterLocalValue(draftKey);
      const previousDraft = previousRaw ? JSON.parse(previousRaw) as { createdAt?: string } : null;
      const draft = {
        title: docFileName,
        content: attachLayout(editor.getHTML(), layoutOf()),
        createdAt: previousDraft?.createdAt || now,
        updatedAt: now,
        wordCount: countWriterWords(editor.getText()),
        category: isAcademicGenerated ? "academic" : "general",
      };
      const serialized = JSON.stringify(draft);
      const indexedDbSaved = await saveWriterLocalDraft(draftKey, serialized);
      let localDraftSaved = false;
      try { localStorage.setItem(draftKey, serialized); localDraftSaved = true; } catch {
        // Les documents volumineux sont conservés dans IndexedDB.
      }
      const rawIndex = await readLatestWriterLocalValue("bersa_writer_drafts_index");
      const index: string[] = rawIndex ? JSON.parse(rawIndex) : [];
      if (!index.includes(id)) index.unshift(id);
      const serializedIndex = JSON.stringify(index.slice(0, 40));
      const indexedDbIndexSaved = await saveWriterLocalDraft("bersa_writer_drafts_index", serializedIndex);
      let localIndexSaved = false;
      try { localStorage.setItem("bersa_writer_drafts_index", serializedIndex); localIndexSaved = true; } catch {}
      try { localStorage.setItem("bersa_writer_active_local_draft_id", id); } catch {}
      await saveWriterLocalDraft("bersa_writer_active_local_draft_id", id);
      if (!(indexedDbSaved || localDraftSaved) || !(indexedDbIndexSaved || localIndexSaved)) {
        throw new Error("Le stockage local n'a pas confirmé l'enregistrement complet.");
      }
      toast.success("Brouillon enregistré sur cet appareil.");
      return true;
    } catch {
      toast.error("Le stockage local est saturé ou indisponible. Exportez le document pour conserver une copie.");
      return false;
    }
  };

  const formatDocumentSize = (bytes: number) => {
    if (bytes < 1024) return bytes + " octets";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2).replace(".", ",") + " Ko";
    return (bytes / (1024 * 1024)).toFixed(2).replace(".", ",") + " Mo";
  };

  const handleOpenLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file || !editor) { input.value = ""; return; }
    documentGeneration.current += 1;
    try {
      const result = await importDocumentFile(file);
      if ("warnings" in result && result.warnings?.length) {
        const warningList = result.warnings.slice(0, 4).join(" ; ");
        const remaining = result.warnings.length > 4 ? " ; +" + (result.warnings.length - 4) + " autre(s)" : "";
        toast.warning("Document ouvert avec restaurations incomplètes : " + warningList + remaining + ". Vérifiez sa mise en page avant modification ou export.");
      }
      const cleanTitle = file.name.replace(/\.[^.]+$/, "") || "Document_BERSA";
      setDocFileName(cleanTitle);
      setCloudId(null);
      lastCloud.current = "";
      try { localStorage.removeItem("bersa_writer_active_local_draft_id"); } catch {}
      setDocumentCreatedAt(new Date().toISOString());
      setDocumentModifiedAt(new Date().toISOString());
      setSourceFilePath("");
      setIsAcademicGenerated(false);
      try { sessionStorage.removeItem("bersa-document-origin"); localStorage.removeItem("bersa_current_draft_origin"); } catch {}
      const annotatedHtml = annotateImportedWritingHtml(result.html);
      loadWithLayout(result.layout ? attachLayout(annotatedHtml, result.layout) : annotatedHtml);
      applyImportedWritingProfile(editor, annotatedHtml, setSettings);
      let localUid: string | null = currentEditorUserId.current || null;
      if (!localUid) {
        try { const { data: authData } = await supabase.auth.getUser(); localUid = authData.user?.id ?? null; } catch {}
      }
      if (localUid) { try { localStorage.removeItem("bersa_current_draft_" + localUid); } catch {} }
      toast.success("Document « " + file.name + " » ouvert dans BERSA Writer.");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Impossible d’ouvrir ce fichier."); }
    finally { input.value = ""; }
  };

  // Navigation fluide entre l'appel et la note
  const scrollToTarget = (targetId: string) => {
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("bg-primary/20", "transition-colors");
      setTimeout(() => {
        el.classList.remove("bg-primary/20");
      }, 1500);
    }
  };
  // Analyse des pièces jointes
  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    for (const file of Array.from(list).slice(0, Math.max(0, 3 - files.length))) {
      try {
        const attachment = await readAttachment(file);
        setFiles((previous) => [...previous, attachment]);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Fichier illisible.");
      }
    }
  };
  // Insertion dans le papier : disparaît d'un coup dès que le texte est inséré
  const insertIntoPaper = (mode: "auto" | "append" | "replace" = "auto") => {
    if (!editor || !generatedResponse.trim()) return;
    if (!improvePreview) {
      const firstLine = generatedResponse.trim().split("\n")[0]!.replace(/^[#*\s]+|[*:]+$/g, "").trim();
      if (firstLine && firstLine.length <= 110 && firstLine.split(/\s+/).length <= 16) setDocFileName(firstLine);
      const { from, to } = editor.state.selection;
      const selected = editor.state.doc.textBetween(from, to, "\n");
      const hasSelection = from !== to && selected.trim();
      if (mode === "replace" || (mode === "auto" && hasSelection)) {
        editor.chain().focus().setTextSelection({ from, to }).insertContent(paragraphs(generatedResponse)).run();
        toast.success("Texte inséré avec succès.");
      } else if (editor.getText().trim().length > 0) {
        editor.chain().focus("end").insertContent(paragraphs("\n\n" + generatedResponse)).run();
        toast.success("Texte inséré à la suite du document.");
      } else {
        editor.commands.setContent(normalizeWriterDocumentJson({ type: "doc", content: paragraphs(generatedResponse) }));
        toast.success("Texte inséré sur le papier.");
      }
    } else {
      const snapshotIsValid = resultSelection && (resultSelection.wholeDocument
        ? editor.getText() === resultSelection.text
        : resultSelection.to <= editor.state.doc.content.size - 1
          && editor.state.doc.textBetween(resultSelection.from, resultSelection.to, "\n") === resultSelection.text);
      if (resultSelection && !snapshotIsValid) {
        toast.error("Le document ou le passage d’origine a changé pendant la génération. Relancez l’amélioration avant de modifier le texte.");
        return;
      }
      const target = resultSelection && !resultSelection.wholeDocument
        ? { from: resultSelection.from, to: resultSelection.to }
        : null;
      const hasTarget = Boolean(target && target.from !== target.to);
      if (mode === "replace") {
        if (hasTarget && target) {
          editor.chain().focus().setTextSelection(target).insertContent(paragraphs(generatedResponse)).run();
        } else {
          editor.chain().focus().selectAll().insertContent(paragraphs(generatedResponse)).run();
        }
        toast.success(hasTarget ? "Sélection remplacée." : "Document remplacé par le résultat.");
      } else if (mode === "append" && hasTarget && target) {
        editor.chain().focus().setTextSelection({ from: target.to, to: target.to })
          .insertContent(paragraphs("\n\n" + generatedResponse)).run();
        toast.success("Résultat inséré après la sélection.");
      } else if (editor.getText().trim().length > 0) {
        editor.chain().focus("end").insertContent(paragraphs("\n\n" + generatedResponse)).run();
        toast.success("Résultat inséré à la suite du document.");
      } else {
        editor.commands.setContent(normalizeWriterDocumentJson({ type: "doc", content: paragraphs(generatedResponse) }));
        toast.success("Résultat inséré sur le papier.");
      }
    }
    setShowResultCard(false);
    setGeneratedResponse("");
    setResultSelection(null);
    setImprovePreview(false);
  };
  const prepareDocument = async (format: "docx" | "pdf" | "txt" = exportFormat) => {
    if (!editor) return null;
    const baseName = resolveWriterDocumentBaseName(docFileName, editor.getText());
    if (baseName !== docFileName) setDocFileName(baseName);
    const name = withDocumentExtension(baseName, format).replace(/\.(?:docx|pdf|txt)$/i, "");
    const marginPx = writerMarginPixels(settings.margin);
    let blob: Blob;
    if (format === "docx") {
      const { buildDocx } = await import("@/lib/docx-export");
      blob = await buildDocx(editor.getJSON(), docxExportOptions());
    } else if (format === "pdf") {
      const { buildPdf } = await import("@/lib/pdf-export");
      blob = await buildPdf(editor.getHTML(), { title: baseName, marginPx, lineSpacing: Number(settings.lineSpacing) || 1.15, fontFamily: settings.fontFamily || "Aptos", fontSize: settings.fontSize || "11pt",
        landscape: settings.orientation === "Paysage", pageInsets: settings.pageInsets, headerText: settings.headerText, footerText: settings.footerText,
        evenHeaderText: settings.evenHeaderText, evenFooterText: settings.evenFooterText,
        differentOddEvenPages: !!settings.differentOddEvenPages,
        pageNumbers: !!settings.pageNumbers, differentFirstPage: !!settings.differentFirstPage,
        firstHeaderText: settings.firstHeaderText, firstFooterText: settings.firstFooterText,
        headerAlign: settings.headerAlign, footerAlign: settings.footerAlign,
        headerDistance: settings.headerDistance, footerDistance: settings.footerDistance,
        pageNumberAlign: settings.pageNumberAlign, pageNumberPosition: settings.pageNumberPosition, pageNumberFormat: settings.pageNumberFormat, columns: settings.columns, columnGap: settings.columnGap, columnSeparator: settings.columnSeparator, format: settings.format, pageBorder: settings.pageBorder, pageBorderColor: settings.pageBorderColor, pageColor: settings.pageColor, watermark: settings.watermark, language: (() => { const profile = detectDocumentWritingProfile(editor.getText()); return profile.confidence === "low" || profile.language === "und" ? "fr-FR" : profile.language; })(), direction: detectDocumentWritingProfile(editor.getText()).direction });
    } else {
      blob = new Blob([editor.getText({ blockSeparator: "\n\n" })], { type: "text/plain;charset=utf-8" });
    }
    return { blob, name: `${name}.${format}` };
  };

  useEffect(() => {
    if (!showSaveModal || !editor) return;
    let active = true;
    setPreparedDocument(null);
    setPreparingDocument(true);
    void prepareDocument().then(file => { if (active) setPreparedDocument(file); })
      .catch(error => {
        if (!active) return;
        const message = error instanceof Error ? error.message : "";
        const staleModule = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(message);
        if (staleModule) {
          toast.error("Le module d’export appartient à une ancienne version de l’application.", {
            description: "Enregistrez d’abord une copie locale de votre document, puis actualisez BERSA Writer pour charger les modules compatibles.",
            duration: Infinity,
            action: {
              label: "Enregistrer puis actualiser",
              onClick: async () => {
                const saved = await saveLocalWriterDraft();
                if (saved) window.location.reload();
              },
            },
          });
        } else {
          toast.error(message ? `Préparation du document impossible : ${message}` : "Préparation du document impossible.");
        }
      })
      .finally(() => { if (active) setPreparingDocument(false); });
    return () => { active = false; };
  }, [showSaveModal, exportFormat, docFileName, editor, documentRevision, settings]);

  const handleSaveDocument = async () => {
    if (!editor) return;
    try {
      // Le fichier local est prioritaire : le sélecteur du téléphone s'ouvre
      // avant toute opération réseau et ne dépend pas d'une session BERSA.
      const file = preparedDocument || await prepareDocument();
      if (!file) return;
      const result = await saveDeviceFile(file.blob, file.name);
      if (result === "cancelled") {
        toast.info("Enregistrement annulé. Votre document reste ouvert.");
        return;
      }
      setShowSaveModal(false);
      saveLocalWriterDraft();

      // Réutilise la même sauvegarde cloud que l'autosauvegarde, sans seconde écriture concurrente.
      const cloudSaved = await cloudSaveNow.current?.();
      if (!cloudSaved) toast.warning("Fichier enregistré sur l’appareil ; copie BERSA en ligne non confirmée.");

      if (result === "saved") toast.success("Document enregistré dans le dossier choisi. Votre feuille reste ouverte.");
      else if (result === "shared") toast.success("Document transmis depuis le menu de partage. Votre feuille reste ouverte.");
      else toast.success("Document téléchargé sur l’appareil (dossier Téléchargements). Votre feuille reste ouverte.");
    } catch {
      toast.error("Enregistrement impossible. Votre document reste ouvert ; réessayez.");
    }
  };

  const openShareFileDialog = async () => {
    if (!editor) return;
    setPreparedShareFile(null);
    setShowShareFileModal(true);
    setPreparingShareFile(true);
    try {
      const prepared = await prepareDocument("docx");
      setPreparedShareFile(prepared);
    } catch (error) {
      toast.error(error instanceof Error ? "Préparation du partage impossible : " + error.message : "Préparation du partage impossible.");
    } finally {
      setPreparingShareFile(false);
    }
  };

  const handleSharePreparedDocument = () => {
    const prepared = preparedShareFile;
    if (!prepared) return;
    const title = prepared.name.replace(/\.(?:docx|pdf|txt)$/i, "");
    const file = new File([prepared.blob], prepared.name, { type: prepared.blob.type || "application/octet-stream" });
    if (typeof navigator.share === "function") {
      let canShareFile = true;
      try {
        if (typeof navigator.canShare === "function") canShareFile = navigator.canShare({ files: [file] });
      } catch { canShareFile = false; }
      if (canShareFile) {
        try {
          void navigator.share({ title, files: [file] }).then(() => {
            setShowShareFileModal(false);
            toast.success("Document transmis au menu de partage de votre appareil.");
          }).catch(error => {
            if ((error as Error)?.name !== "AbortError") toast.error("Le partage du fichier a échoué. Vous pouvez réessayer.");
          });
          return;
        } catch {
          // Repli vers une copie locale si le navigateur refuse le partage de fichiers.
        }
      }
    }
    void saveDeviceFile(prepared.blob, prepared.name).then(result => {
      if (result === "cancelled") return;
      setShowShareFileModal(false);
      if (result === "saved") toast.info("Le fichier est dans le dossier choisi ; joignez-le depuis vos fichiers.");
      else toast.info("Le fichier est prêt dans vos téléchargements ; joignez-le depuis vos fichiers.");
    }).catch(() => toast.error("Impossible de préparer le fichier pour le partage."));
  };

  const shareGeneratedText = async () => {
    if (!generatedResponse) return;
    try {
      if (navigator.share) await navigator.share({ title: docFileName, text: generatedResponse });
      else { await navigator.clipboard.writeText(generatedResponse); toast.success("Texte copié pour le partage."); }
    } catch {}
  };
  const copyGeneratedText = async () => {
    if (!generatedResponse) return;
    try {
      await navigator.clipboard.writeText(generatedResponse);
      setCopied(true);
      toast.success("Texte copié dans le presse-papier.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Impossible de copier.");
    }
  };

  async function run(chosen = action, isRegenerate = false, override?: string, fromImprovePanel = improvePreview) {
    if (!editor || busy) return;
    setImprovePreview(fromImprovePanel);
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to, "\n");
    setResultSelection(from !== to && selected.trim() ? { from, to, text: selected, wholeDocument: false } : { from: 0, to: 0, text: editor.getText(), wholeDocument: true });
    const rawText = override ? override : isRegenerate
      ? lastPrompt
      : (promptInput.trim() || writingTarget(editor.getText(), { from, to, text: selected }).trim());
    const text = rawText.trim();
        // Génération automatique du titre à partir de la consigne posée
    if (text && !override) {
      const topic = text.split(/[\n.?!]/)[0]!
        .replace(/^(s'il te pla[iî]t|stp)[,\s]*/i, "")
        .replace(/^(peux-tu|pourrais-tu|merci de|je veux|je voudrais)\s+/i, "")
        .replace(/^(r[ée]dige[rz]?(-moi)?|[ée]cri[st](-moi)?|fai[st](-moi)?|g[ée]n[èe]re[rz]?|donne(-moi)?|pr[ée]pare[rz]?|cr[ée]e[rz]?|produi[st])\s+/i, "")
        .replace(/^(un|une|le|la|les|des|l')\s*/i, "")
        .replace(/[«»"']/g, "").trim();
      const words = topic.split(/\s+/).slice(0, 8).join(" ");
      const generatedTitle = words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
      if (generatedTitle && (docFileName === "Mon_Document_BERSA" || !docFileName.trim())) {
        setDocFileName(generatedTitle);
      }
    }
    if (!text) { toast.error("Écrivez votre consigne sur le papier ou dans le champ."); return; }
    if (files.some(file => file.type === "other")) { toast.info("Les pièces jointes non analysables ne sont pas transmises à l’Assistant."); }

    setBusy(true);
    setError("");
    setGeneratedResponse("");
    setShowResultCard(true);
    setLastPrompt(text);
    setPromptInput("");
    const previousConversation = conversationRef.current.slice(-10);
    const documentContext = editor.getText().trim().slice(0, 12000);
    const requestBody = JSON.stringify({
      action: chosen,
      text,
      phase: chosen === "outline" ? "plan" : "generation",
      surface: "writer",
      attachments: files.filter(f => f.type !== "other"),
      messages: previousConversation,
      documentContext,
    });
      try {
      let token = "";
      try {
        const { data } = await supabase.auth.getSession();
        let session = data.session;
        if (session && session.expires_at && session.expires_at * 1000 < Date.now() + 300000) {
          const refreshed = await supabase.auth.refreshSession();
          if (refreshed.data.session) session = refreshed.data.session;
        }
        token = session?.access_token || "";
      } catch {
        // En cas de coupure de session, continue avec l'accès direct
      }

      setHistory(prev => [
        {
          id: String(Date.now()),
          prompt: text.length > 120 ? text.slice(0, 120) + "…" : text,
          action: chosen,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
        ...prev.slice(0, 9),
      ]);

      const reqHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (token) {
        reqHeaders["Authorization"] = `Bearer ${token}`;
      }
      
      let response = await fetch("/api/writer", {
        method: "POST",
        headers: reqHeaders,
        body: requestBody,
      });

      // Si le jeton avait expiré pendant l'attente, renouvellement immédiat et nouvel essai automatique
      if (response.status === 401) {
        const refreshed = await supabase.auth.refreshSession();
        if (refreshed.data.session?.access_token) {
          token = refreshed.data.session.access_token;
          reqHeaders["Authorization"] = `Bearer ${token}`;
          response = await fetch("/api/writer", {
            method: "POST",
            headers: reqHeaders,
            body: requestBody,
          });
        }
      }

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(errText);
      }          
      if (!response.body) throw new Error("Réponse vide de l'Assistant.");

      let reply = "", failure = "";
      const parser = createParser({
        onEvent(event) {
          try {
            const item = JSON.parse(event.data);
            if (item.type === "quota") setQuota({ used: item.used, limit: item.limit });
            if (item.type === "delta") {
              reply += item.text;
              setGeneratedResponse(stripMarkdown(reply));
            }
            if (item.type === "error") failure = item.message;
          } catch {}
        },
      });
      const reader = response.body.getReader(), decoder = new TextDecoder();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        parser.feed(decoder.decode(chunk.value, { stream: true }));
      }
      // Vide le tampon UTF-8 final : le dernier fragment SSE peut être coupé entre deux octets.
      parser.feed(decoder.decode());
      if (failure) throw new Error(failure);
      if (!reply.trim()) throw new Error("L’Assistant n’a pas produit de texte.");
      const nextConversation: Array<{ role: "user" | "assistant"; content: string }> = [
        ...previousConversation,
        { role: "user", content: text },
        { role: "assistant", content: reply.trim() },
      ];
      conversationRef.current = nextConversation.slice(-12);
      if (isRegenerate) {
        const t = (reply.trim().split("\n")[0] || "").replace(/^[#*\s]+/, "").slice(0, 90) || "Texte régénéré";
        void supabase.from("user_docs").insert({ title: `${t} (version régénérée)`, category: "general", content: paragraphs(reply).map((n: any) => `<p>${String(n.content?.[0]?.text ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;")}</p>`).join(""), word_count: countWriterWords(reply) });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Assistant indisponible.";
      setImprovePreview(false);
      setResultSelection(null);
      setError(message);
      const match = message.match(/QUOTA_EXHAUSTED.*\((\d+)\/(\d+)\)/);
      if (match) setQuota({ used: Number(match[1]), limit: Number(match[2]) });
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecord() {
    try {
      if (recording && recorder.current) {
        const recorded = await recorder.current.stop();
        setAudio(recorded);
        recorder.current = null;
        setRecording(false);
        await transcribeAudio(recorded);
      } else {
        recorder.current = await recordWav();
        setRecording(true);
      }
    } catch {
      setRecording(false);
      toast.error("Microphone refusé ou indisponible. Autorisez l’enregistrement dans votre navigateur.");
    }
  }

  async function transcribeAudio(recorded = audio) {
    if (!recorded || !editor) return;
    setTranscribing(true);
      try {
      let { data } = await supabase.auth.getSession();
      let session = data.session;
      if (!session || (session.expires_at && session.expires_at * 1000 < Date.now() + 300000)) {
        const refreshed = await supabase.auth.refreshSession();
        if (refreshed.data.session) session = refreshed.data.session;
      }
      if (!session?.access_token) throw new Error("Connectez-vous pour transcrire.");
      const form = new FormData();
      form.append("file", recorded);
      let response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: form,
      });
      if (response.status === 401) {
        const refreshed = await supabase.auth.refreshSession();
        if (refreshed.data.session?.access_token) {
          response = await fetch("/api/transcribe", {
            method: "POST",
            headers: { Authorization: `Bearer ${refreshed.data.session.access_token}` },
            body: form,
          });
        }
      }
      if (!response.ok) {
        const problem = await response.text();
        throw new Error(problem || "Transcription indisponible.");
      }    
      if (!response.body) throw new Error("Transcription vide.");
      let transcript = "";
      let failure = "";
      const parser = createParser({
        onEvent(event) {
          if (event.data === "[DONE]") return;
          try {
            const item = JSON.parse(event.data);
            if (item.type === "transcript.text.delta") transcript += item.delta ?? "";
            if (item.type === "transcript.text.done") transcript = item.text ?? transcript;
            if (item.type === "error") failure = item.message ?? item.error?.message ?? "Transcription interrompue.";
          } catch {}
        },
      });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        parser.feed(decoder.decode(chunk.value, { stream: true }));
      }
      if (failure) throw new Error(failure);
      if (!transcript.trim()) throw new Error("Aucune parole reconnue.");
      editor.chain().focus().insertContent(paragraphs(transcript)).run();
      await run("generate");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Transcription impossible.");
    } finally {
      setTranscribing(false);
    }
  }

  const remaining = quota ? Math.max(0, quota.limit - quota.used) : null;
  const resultActionLabel = assistantActions.find(([id]) => id === action)?.[1] ?? "Assistant";
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);

  // Le total vient d'AutoPages ; la page courante vient de la position réellement
  // visible dans le conteneur de défilement, et non du curseur (qui peut rester
  // sur une page éloignée pendant que l'utilisateur parcourt le document).
  useEffect(() => {
    if (!editor?.view?.dom) return;
    lastVisibleSettingsPage.current = null;
    syncingVisiblePageSettings.current = false;
    setActiveStructuralPageIndex(0);
    const dom = editor.view.dom as HTMLElement;
    const scrollParents: HTMLElement[] = [];
    let ancestor = dom.parentElement;
    while (ancestor) {
      const style = window.getComputedStyle(ancestor);
      if (isWriterVerticalScrollContainer(style.overflowY)) {
        scrollParents.push(ancestor);
      }
      ancestor = ancestor.parentElement;
    }
    const updatePages = () => setTotalPages(Math.max(1, Number(dom.dataset["pages"]) || 1));
    const updateVisiblePage = () => {
      updatePages();
      const scrollRoot = scrollParents.find(parent => parent.clientHeight > 0 && parent.scrollHeight > parent.clientHeight + 1);
      const viewportTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
      const viewportHeight = scrollRoot ? scrollRoot.clientHeight : window.innerHeight;
      const targetY = viewportTop + Math.max(1, viewportHeight) * 0.42;
      const pageLimit = Math.max(1, Number(dom.dataset["pages"]) || 1);
      const markers = Array.from(dom.querySelectorAll<HTMLElement>(
        ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
      )).map(marker => ({
        nextPage: Number(marker.dataset["nextPage"]),
        top: marker.getBoundingClientRect().top,
      }));
      const visiblePage = resolveWriterVisiblePage(pageLimit, targetY, markers);
      setCurrentPage(visiblePage);
      const surface = dom.querySelector<HTMLElement>(`[data-writer-page-surface="${visiblePage}"]`);
      const sourceIndex = Number(surface?.dataset["writerSourcePageIndex"]);
      const structuralPages = Array.from(dom.querySelectorAll<HTMLElement>(
        "section[data-writer-page], .writer-page-node, .a4-page",
      ));
      const resolvedIndex = Number.isSafeInteger(sourceIndex) && sourceIndex >= 0
        ? Math.min(sourceIndex, Math.max(0, structuralPages.length - 1))
        : 0;
      setActiveStructuralPageIndex(resolvedIndex);
      if (lastVisibleSettingsPage.current !== resolvedIndex && structuralPages.length) {
        lastVisibleSettingsPage.current = resolvedIndex;
        const readSettings = (element: HTMLElement | undefined): Record<string, unknown> | null => {
          const raw = element?.dataset["pageSettings"];
          if (!raw) return null;
          try {
            const parsed: unknown = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? parsed as Record<string, unknown>
              : null;
          } catch { return null; }
        };
        const pageSettings = readSettings(structuralPages[resolvedIndex]);
        {
          const current = settingsRef.current;
          const next = resolveWriterPageSettingsForDisplay(documentBasePageSettings.current, pageSettings) as PageSettings;
          if (JSON.stringify(current) !== JSON.stringify(next)) {
            syncingVisiblePageSettings.current = true;
            setSettings(next);
          }
        }
      }
    };
    updateVisiblePage();
    const onScroll = () => updateVisiblePage();
    scrollParents.forEach(parent => parent.addEventListener("scroll", onScroll, { passive: true }));
    window.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(updateVisiblePage);
    observer.observe(dom);
    scrollParents.forEach(parent => observer.observe(parent));
    // AutoPages publie le nombre de pages après sa mesure asynchrone.
    const pageObserver = new MutationObserver(updateVisiblePage);
    pageObserver.observe(dom, { attributes: true, attributeFilter: ["data-pages", "data-page-settings"], subtree: true });
    // Un remplacement du contenu peut garder le même nombre de pages :
    // observer les enfants directs du document pour recharger la section active.
    const structureObserver = new MutationObserver(() => {
      lastVisibleSettingsPage.current = null;
      updateVisiblePage();
    });
    structureObserver.observe(dom, { childList: true });
    window.addEventListener("resize", updateVisiblePage);
    dom.addEventListener("writer-layout-change", updateVisiblePage);
    return () => {
      scrollParents.forEach(parent => parent.removeEventListener("scroll", onScroll));
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
      pageObserver.disconnect();
      structureObserver.disconnect();
      window.removeEventListener("resize", updateVisiblePage);
      dom.removeEventListener("writer-layout-change", updateVisiblePage);
    };
  }, [editor]);

      const documentMenuActions = {
    onSave: () => { void openSaveModal(undefined, false); },
    onSaveAs: () => { void openSaveModal(); },
    onSaveAsWord: () => { void openSaveModal("docx"); },
    onSaveAsPdf: () => { void openSaveModal("pdf"); },
    onSaveAsTxt: () => { void openSaveModal("txt"); },
    onNewDoc: () => {
      if (!editor) return;
      if (confirm("Créer un nouveau document vierge ? Les modifications non enregistrées seront effacées.")) {
        documentGeneration.current += 1;
        setIsAcademicGenerated(false);
        try { sessionStorage.removeItem("bersa-document-origin"); localStorage.removeItem("bersa_current_draft_origin"); } catch {}
        editor.commands.setContent(emptyWriterDocument);
        setDocFileName("Mon_Document_BERSA");
        setDocumentCreatedAt(new Date().toISOString());
        setDocumentModifiedAt(new Date().toISOString());
        try { localStorage.removeItem("bersa_writer_active_local_draft_id"); } catch {}
        setCloudId(null);
        lastCloud.current = "";
        setSourceFilePath("");
        setCloudState("");
        setSaveState("idle");
        setSettings(DEFAULT_WRITER_PAGE_SETTINGS);
        const uid = currentEditorUserId.current;
        if (uid) localStorage.removeItem("bersa_current_draft_" + uid);
        toast.success("Feuille blanche A4 prête.");
      }
    },
    onOpenFile: () => openFileInput.current?.click(),
    onRename: () => {
      const next = prompt("Nouveau nom du document :", docFileName)?.trim();
      if (next) { setDocFileName(next); toast.success("Document renommé."); }
    },
    onShare: () => { void openShareFileDialog(); },
    onShareLink: async () => {
      if (!editor || !(await verifyStandardAccess("exporter"))) return;
      const savedOnline = cloudSaveNow.current ? await cloudSaveNow.current() : false;
      if (!savedOnline || !cloudIdRef.current) {
        toast.info("Attendez la fin de l’enregistrement en ligne, puis réessayez de partager le document.");
        return;
      }
      setShowWriterShareManager(true);
    },
    onDuplicate: async () => {
      if (!editor || !(await verifyStandardAccess("copier"))) return;
      const { data } = await supabase.auth.getUser();
      if (!data.user) { toast.error("Connectez-vous pour dupliquer ce document."); return; }
      const { error: duplicateError } = await supabase.from("user_docs").insert({
        user_id: data.user.id,
        title: withDocumentExtension(docFileName + " (Copie)", "docx"),
        content: attachLayout(editor.getHTML(), layoutOf()),
        word_count: countWriterWords(editor.getText()),
        category: isAcademicGenerated ? "academic" : "general"
      });
      if (duplicateError) { toast.error("La copie n’a pas pu être enregistrée."); return; }
      toast.success("Copie enregistrée dans vos documents.");
    },
    onDelete: async () => {
      if (!editor || !confirm("Supprimer ce document enregistré et vider la feuille ? Cette action est définitive.")) return;
      const documentId = cloudId;
      if (documentId) {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) { toast.error("Reconnectez-vous pour supprimer le document enregistré."); return; }
        const { data: deleted, error: deleteError } = await supabase.from("user_docs").delete().eq("id", documentId).eq("user_id", auth.user.id).select("id").single();
        if (deleteError || !deleted) { toast.error("Le document n’a pas été supprimé de votre espace ; la feuille reste intacte."); return; }
      }
      let activeLocalDraftId: string | null = null;
      try { activeLocalDraftId = localStorage.getItem("bersa_writer_active_local_draft_id"); } catch {}
      documentGeneration.current += 1;
      setIsAcademicGenerated(false);
      try { sessionStorage.removeItem("bersa-document-origin"); localStorage.removeItem("bersa_current_draft_origin"); } catch {}
      setSettings(DEFAULT_WRITER_PAGE_SETTINGS);
      editor.commands.setContent(emptyWriterDocument);
      setDocFileName("Mon_Document_BERSA");
      setCloudId(null);
      lastCloud.current = "";
      setSourceFilePath("");
      setCloudState("");
      setSaveState("idle");
      try {
        if (activeLocalDraftId) localStorage.removeItem("bersa_writer_draft_" + activeLocalDraftId);
        localStorage.removeItem("bersa_writer_active_local_draft_id");
        const uid = currentEditorUserId.current;
        if (uid) localStorage.removeItem("bersa_current_draft_" + uid);
        localStorage.removeItem("bersa-home-draft");
      } catch {}
      toast.success(documentId || activeLocalDraftId ? "Document supprimé de votre espace et de la feuille." : "Contenu effacé de la feuille.");
    },
  };

    const assistantActionIcon = (id: string) => {
    switch (id) {
      case "generate": return <WandSparkles className="h-4 w-4" />;
      case "rephrase": return <Replace className="h-4 w-4" />;
      case "outline": return <ListTree className="h-4 w-4" />;
      case "expand": return <Expand className="h-4 w-4" />;
      case "summarize": return <ListChecks className="h-4 w-4" />;
      case "correct": return <SpellCheck className="h-4 w-4" />;
      case "humanize": return <Sparkles className="h-4 w-4" />;
      case "improve": return <PenTool className="h-4 w-4" />;
      case "clarify": return <Lightbulb className="h-4 w-4" />;
      case "develop_ideas": return <Expand className="h-4 w-4" />;
      case "tone": return <Sparkles className="h-4 w-4" />;
      case "punctuation": return <SpellCheck className="h-4 w-4" />;
      case "structure": return <ListTree className="h-4 w-4" />;
      case "shorten": return <ListChecks className="h-4 w-4" />;
      case "references": return <BookOpen className="h-4 w-4" />;
      case "translate": return <Languages className="h-4 w-4" />;
      case "suggest": return <Lightbulb className="h-4 w-4" />;
      case "continue": return <ArrowUp className="h-4 w-4" />;
      case "academic": return <GraduationCap className="h-4 w-4" />;
      case "cv": return <BriefcaseBusiness className="h-4 w-4" />;
      default: return <Sparkles className="h-4 w-4" />;
    }
  };

  const paperSize = writerPageSize(settings.format, settings.orientation);
  const marginPx = writerMarginPixels(settings.margin);
  const rulerCentimeterCount = writerRulerCentimeterCount(paperSize.width, marginPx);
  const headerTextLines = Math.max(0, ...[settings.headerText, settings.firstHeaderText].filter(Boolean).map(value => String(value).split("\n").length));
  const footerTextLines = Math.max(0, ...[settings.footerText, settings.firstFooterText].filter(Boolean).map(value => String(value).split("\n").length));
  const pageNumberInHeader = settings.pageNumberPosition === "header";
  const headerSharesPageNumberLine = pageNumberInHeader && settings.pageNumbers && headerTextLines === 1 && settings.headerAlign === "left" && settings.pageNumberAlign === "right";
  const footerSharesPageNumberLine = !pageNumberInHeader && settings.pageNumbers && footerTextLines > 0 && settings.footerAlign === "left" && settings.pageNumberAlign === "right";
  const headerLines = Math.max(1, headerTextLines + (pageNumberInHeader && settings.pageNumbers && headerTextLines > 0 && !headerSharesPageNumberLine ? 1 : 0));
  const footerLines = Math.max(1, footerTextLines + (!pageNumberInHeader && settings.pageNumbers && footerTextLines > 0 && !footerSharesPageNumberLine ? 1 : 0));
  const pageReserves = writerPageReserves(
    marginPx,
    settings.headerDistance || "1.25cm",
    settings.footerDistance || "1.25cm",
    Math.max(30, headerLines * 14.4 + 14.7),
    Math.max(30, footerLines * 14.4 + 14.7),
  );

  const pageInk = settings.nightMode ? "#f8fafc" : settings.eyeCare ? "#3f3422" : writerInkForColor(settings.pageColor || "#ffffff");
    return (
    <Frame minimal title={docFileName} onTitleChange={setDocFileName} documentActions={documentMenuActions}>
      <section aria-label="Assistant — éditeur Word" className={`home-editor mx-auto max-w-6xl sm:px-3 ${embedded ? "home-editor-embedded" : ""}`}>

                {/* Historique : s'affiche seulement si vous cliquez sur l'horloge dans la capsule */}
        {showHistory && history.length > 0 && (
          <div className="no-print mx-auto my-1.5 max-w-[794px] rounded-xl border border-border bg-card/95 p-2 text-xs shadow-md backdrop-blur-sm">
            <div className="mb-1.5 flex items-center justify-between border-b border-border/40 pb-1">
              <span className="font-semibold text-primary">
                Historique des demandes ({history.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[11px] text-muted-foreground hover:text-destructive transition-colors"
                >
                  Effacer
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="rounded p-0.5 hover:bg-muted text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
              {history.map(item => (
                <div key={item.id} className="flex items-start justify-between gap-2 rounded bg-muted/50 px-2 py-1 text-[11px]">
                  <span className="truncate text-foreground font-medium flex-1">
                    « {item.prompt} »
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {item.time}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <input ref={fileInput} type="file" multiple className="hidden" onChange={e => { void addFiles(e.target.files); e.target.value = ""; }} />
        <input
  ref={openFileInput}
  type="file"
  accept={WRITER_IMPORT_ACCEPT}
  className="hidden"
  onChange={handleOpenLocalFile}
/>

        {tab === "Insérer" && (
          <p className="no-print px-2 py-1 text-[11px] text-muted-foreground">
            3 fichiers, 5 Mo chacun · Analyse : texte, PDF, Word (.docx), OpenDocument (.odt), images PNG/JPEG/WebP.
          </p>
        )}
        {files.length > 0 && (
          <div className="no-print flex gap-1 overflow-x-auto py-1">
            {files.map((f, i) => (
              <span key={`${f.name}-${i}`} className="flex shrink-0 items-center gap-1 border bg-card pl-2 text-xs">
                {f.name}{f.type === "other" && " · non analysable"}
                <Button type="button" size="icon" variant="ghost" aria-label={`Retirer ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>
                  <X className="h-3 w-3" />
                </Button>
              </span>
            ))}
          </div>
        )}

        {!embedded && (
          <WriterDesktopCommandBar
              editor={editor}
              onBack={() => { const index = Number(window.history.state?.__TSR_index ?? 0); if (index > 0) window.history.back(); else void nav({ to: "/", replace: true }); }}
              drafts={writerDrafts}
              draftsLoading={writerDraftsLoading}
              onRefreshDrafts={() => { void refreshWriterDrafts(); }}
              onOpenDraft={id => { void openWriterDraft(id); }}
              onCloseDraft={id => {
                closedWriterDraftIds.current.add(id);
                setWriterDrafts(current => current.filter(draft => draft.id !== id));
              }}
              onSave={() => { void openSaveModal(undefined, false); }}
              onSaveAs={() => { void openSaveModal(); }}
              onNew={documentMenuActions.onNewDoc!}
              onOpenFile={documentMenuActions.onOpenFile!}
              onRename={documentMenuActions.onRename!}
              onShare={documentMenuActions.onShare!}
              onShareLink={documentMenuActions.onShareLink!}
              onDelete={documentMenuActions.onDelete}
              onExportPdf={() => { void openSaveModal("pdf"); }}
              onVersions={() => { void openVersions(); }}
              onProperties={() => setShowDocumentProperties(true)}
          />
        )}
        {/* Desk d'écriture A4 rigide */}
        <div
          ref={el => { deskRef.current = el; setDeskEl(el); }}
          style={{ 
            ["--writer-line" as string]: settings.lineSpacing || "1.15",
            ["--writer-font-family" as string]: settings.fontFamily || "Aptos",
            ["--writer-font-size" as string]: settings.fontSize || "11pt",
            ["--writer-margin-scale" as string]: String(writerMarginScale(settings.margin)),
            ["--writer-page-padding-x" as string]: `${marginPx}px`,
            ["--writer-page-color" as string]: settings.pageColor || "#ffffff",
            ["--writer-print-page-color" as string]: settings.pageColor || "#ffffff",
            ["--writer-print-ink" as string]: writerInkForColor(settings.pageColor || "#ffffff"),
            ["--writer-page-width" as string]: `${paperSize.width}px`,
            ["--writer-page-height" as string]: `${paperSize.height}px`,
            ["--writer-page-padding-top" as string]: `${pageReserves.top}px`,
            ["--writer-page-padding-bottom" as string]: `${pageReserves.bottom}px`,
            ["--writer-ink" as string]: pageInk, 
            ["--writer-header-distance" as string]: settings.headerDistance || "1.25cm",
            ["--writer-footer-distance" as string]: settings.footerDistance || "1.25cm", 
            ["--writer-zoom" as string]: String(displayZoomToScale(parseFloat(settings.zoom) || 100, baseScale)),
            ["--writer-column-count" as string]: String(Math.max(1, Math.min(12, Math.floor(settings.columns || 1)))),
            ["--writer-column-gap" as string]: `${Math.max(8, Math.min(72, settings.columnGap ?? 24))}px`,
            ["--writer-column-rule" as string]: settings.columnSeparator ? "1px solid #cbd5e1" : "none"
          } as React.CSSProperties}
          className={`bersa-writer-workspace writer-paper-desk view-${settings.viewMode} margin-${settings.margin} orientation-${settings.orientation} format-${settings.format} zoom-${settings.zoom.replace("%", "")} cols-${settings.columns || 1}${settings.pageBorder ? " page-border" : ""}${settings.nightMode ? " writer-night" : ""}${settings.eyeCare ? " writer-eye-care" : ""}${settings.showComments === false ? " hide-comments" : ""}${settings.showRevisions === false ? " hide-revisions" : ""}${settings.showMarks ? " show-marks" : ""}`}
          onClickCapture={e => {
            const target = e.target;
            if (!(target instanceof Element)) return;
            const anchor = target.closest<HTMLAnchorElement>("a.footnote-link, a.a4-footnote-backlink, a.endnote-link, a[href^=\"#endnote-ref-\"]");
            const hash = anchor?.getAttribute("href");
            if (!hash?.startsWith("#")) return;
            // Intercepter avant ProseMirror et le navigateur : un lien de note
            // ne doit jamais déclencher une navigation vers la route d'accueil.
            e.preventDefault();
            e.stopPropagation();
            const targetId = hash.slice(1);
            const localTarget = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[id]"))
              .find(element => element.id === targetId);
            localTarget?.scrollIntoView({ behavior: "smooth", block: "center" });
            if (localTarget) {
              localTarget.classList.add("bg-primary/20", "transition-colors");
              window.setTimeout(() => localTarget.classList.remove("bg-primary/20"), 1500);
            }
          }}
        >

          {settings.ruler && (
            <div className="bersa-writer-ruler no-print mx-auto mb-2" aria-hidden="true">
              {Array.from({ length: rulerCentimeterCount }).map((_, i) => (
                <div key={i} className="bersa-writer-ruler-tick">
                  <span>{i + 1}</span>
                </div>
              ))}
            </div>
          )}

          <WriterPaper editor={editor} settings={settings} setSettings={setSettings} footnotes={footnotes}>
            <EditorContent editor={editor} className="writer-editor-content" />
          </WriterPaper>
          {settings.viewMode === "multiple" && (
            <WriterMultipagePreview
              editor={editor}
              settings={settings}
              onSelectPage={page => {
                setSettings(current => ({ ...current, viewMode: "page" }));
                requestAnimationFrame(() => {
                  const source = editor?.view.dom;
                  const desk = source?.closest<HTMLElement>(".writer-paper-desk, .a4-desk");
                  const markers = Array.from(source?.querySelectorAll<HTMLElement>(
                    ".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]",
                  ) || []);
                  const marker = markers.find(item => Number(item.dataset["nextPage"]) === page);
                  const firstPage = source?.querySelector<HTMLElement>(".writer-page-node, .a4-page");
                  if (page > 1 && marker && desk && firstPage && source) {
                    const sourceStyle = getComputedStyle(source);
                    const pageWidthCss = Number.parseFloat(sourceStyle.getPropertyValue("--writer-page-width")) || firstPage.offsetWidth;
                    const zoomScale = pageWidthCss > 0 ? firstPage.getBoundingClientRect().width / pageWidthCss : 1;
                    const topPadding = Number.parseFloat(sourceStyle.getPropertyValue("--writer-page-padding-top")) || 0;
                    const pageTop = marker.getBoundingClientRect().bottom - topPadding * zoomScale;
                    desk.scrollTo({
                      top: desk.scrollTop + pageTop - desk.getBoundingClientRect().top - 12,
                      behavior: "smooth",
                    });
                    return;
                  }
                  const target = page === 1
                    ? firstPage
                    : source?.querySelectorAll<HTMLElement>(".writer-page-node, .a4-page")[page - 1];
                  target?.scrollIntoView({ block: "start", behavior: "smooth" });
                });
              }}
            />
          )}
          <WriterPaperControls editor={editor} />
          <WriterSelectionTools
            editor={editor}
            keyboardOffset={keyboardOffset}
            spellcheckEnabled={settings.spellcheck !== false}
            translate={(language: string) => {
              if (!editor) return;
              const { from, to } = editor.state.selection;
              const selected = editor.state.doc.textBetween(from, to, "\n").trim() || editor.getText().trim();
              if (!selected) { toast.info("Écrivez ou sélectionnez d\u0027abord le texte à traduire."); return; }
              setAction("translate");
              void run("translate", false, `Traduis fidèlement en ${language} le texte suivant, sans commentaire, en gardant les paragraphes :\n\n${selected}`);
            }}
            improve={(id: string, request: string) => {
              setAction(id);
              void run(id, false, request, true);
            }}
            openHistory={() => void openVersions()}
            openTextPanel={() => setTextPanelRequest(value => value + 1)}
          />
          <WriterMobileCommandDock
            documentKey={cloudId || docFileName}
            editor={editor}
            settings={settings}
            setSettings={update => {
              const next = typeof update === "function" ? update(settings) : update;
              const paperGeometryChanged = next.orientation !== settings.orientation || next.format !== settings.format;
              setFitText(paperGeometryChanged);
              setSettings(next);
            }}
            fitPaper={fitPaper}
            fitMode={fitMode}
            fitActive={fitText}
            attach={() => openFileInput.current?.click()}
            correct={() => { setAction("correct"); void run("correct"); }}
            translate={(lang: string) => {
              if (!editor) return;
              const { from, to } = editor.state.selection;
              const selected = editor.state.doc.textBetween(from, to, "\n").trim() || editor.getText().trim();
              if (!selected) { toast.info("Écrivez ou sélectionnez d'abord le texte à traduire."); return; }
              setAction("translate");
              void run("translate", false, `Traduis fidèlement en ${lang} le texte suivant, sans commentaire, en gardant les paragraphes :\n\n${selected}`);
            }}
            exportPdf={() => void exportPdf()}
            exportDocument={format => void openSaveModal(format)}
            saveVersion={() => void saveVersion()}
            openVersions={() => void openVersions()}
            cloudState={cloudState}
            keyboardOffset={keyboardOffset}
            openTextPanelRequest={textPanelRequest}
            assistantChatOpen={assistantOpen}
            onPanelVisibilityChange={setDockPanelOpen}
            openAssistantPanel={openAssistantTools}
            assistantPanel={
              <section className="writer-mobile-assistant-section" aria-label="Amélioration intelligente">
                <div className="writer-mobile-group-title"><Sparkles className="h-4 w-4" /> Amélioration intelligente</div>
                <div className="writer-mobile-assistant-options">
                  <label>Traduire vers
                    <select value={translateLanguage} onChange={event => setTranslateLanguage(event.target.value)}>
                      {["Français", "Anglais", "Lingala", "Swahili", "Espagnol", "Portugais", "Allemand", "Arabe"].map(language => <option key={language} value={language}>{language}</option>)}
                    </select>
                  </label>
                </div>
                <div className="writer-dock-action-grid" aria-label="Commandes intelligentes en deux colonnes">
                  {contextualAssistantActions(hasWriterSelection).map(([id, label]) => (
                    <button key={id} type="button" aria-label={label} title={label} disabled={busy || transcribing || recording} onMouseDown={event => event.preventDefault()} onClick={() => {
                      if (!editor) return;
                      const { from, to } = editor.state.selection;
                      const selectedText = editor.state.doc.textBetween(from, to, "\n");
                      const sourceText = writingTarget(editor.getText(), { from, to, text: selectedText }).trim();
                      if (!sourceText) { toast.info("Écrivez ou sélectionnez d'abord le texte à améliorer."); return; }
                      const request = id === "translate"
                        ? `Traduis fidèlement en ${translateLanguage} le texte suivant. Conserve les paragraphes, le registre et les noms propres, sans commentaire :\n\n${sourceText}`
                        : sourceText;
                      setAction(id);
                      void run(id, false, request, true);
                    }} className={`writer-ai-action writer-dock-action ${id === "humanize" ? "is-humanize" : ""}`}>
                      {assistantActionIcon(id)}<span>{label}</span>
                    </button>
                  ))}
                </div>
              </section>
            }
          />
          {versions && (
            <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 p-3 sm:items-center" onClick={() => setVersions(null)}>
              <div className="w-full max-w-md rounded-xl bg-card p-4 shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">Historique des versions</h3><Button type="button" size="sm" variant="ghost" onClick={() => setVersions(null)}>Fermer</Button></div>
                {versions.length === 0 ? <p className="text-sm text-muted-foreground">Aucune version enregistrée.</p> : (
                  <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
                    {versions.map(v => <li key={v.id} className="rounded-md border border-border/60 px-2.5 py-2"><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{v.title}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{new Date(v.created_at).toLocaleString("fr-FR")}</p></div><Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => void restoreVersion(v.id)}>Restaurer</Button></div></li>)}
                  </ul>
                )}
              </div>
            </div>
          )}
        
        </div>

        <div className="no-print writer-document-count" data-revision={documentRevision} aria-live="polite">
          Texte intégral : {editor?.getText().length ?? 0}
        </div>

          {!embedded && !assistantOpen && !dockPanelOpen && (
            <button type="button" onClick={() => {
              (document.activeElement as HTMLElement | null)?.blur?.();
              setKeyboardOffset(0);
              setStatusPanel(null);
              setAssistantOpen(true);
            }} className="no-print fixed right-3 bottom-[calc(92px+env(safe-area-inset-bottom))] z-[76] flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent text-foreground shadow-none transition-transform active:scale-95" aria-label="Ouvrir l'assistant BERSA" title="Assistant BERSA"><Sparkles size={18} strokeWidth={2.1} style={{ color: "#8b5cf6", filter: "drop-shadow(0 1px 3px rgba(139,92,246,.35))" }} /></button>
          )}
          {/* Boutons flottants persistants (mobile et ordinateur) style capsule, restant au-dessus du clavier */}
                  {/* Espace de commande & Résultats ChatGPT / WPS Word */}
        {typeof document !== "undefined" && createPortal(
        <div
          hidden={!embedded && !assistantOpen && !showResultCard}
          className={`no-print home-editor-commands border border-border bg-background p-2 shadow-2xl backdrop-blur-md transition-all duration-150 ease-out ${
            embedded
              ? "mx-auto w-full max-w-[794px] rounded-2xl mb-2"
              : "fixed left-1/2 w-[calc(100vw-1rem)] max-w-[768px] z-[78] rounded-2xl"
          }`}
          style={{
            left: embedded ? undefined : "50%",
            right: embedded ? undefined : "auto",
            bottom: embedded ? undefined : "calc(8px + env(safe-area-inset-bottom))",
            top: "auto",
            transform: embedded ? undefined : "translate3d(-50%, 0, 0)",
            maxHeight: embedded ? undefined : "min(68dvh, 560px)",
            overflowY: embedded ? undefined : "auto",
            boxSizing: "border-box",
          }}
        >
          <button type="button" onClick={() => setAssistantOpen(false)} className="absolute -top-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow hover:text-primary" aria-label="Fermer l'assistant" title="Fermer l'assistant"><span className="text-lg font-bold leading-none">×</span></button>
          {/* FENÊTRE DE RÉSULTAT STYLE CHATGPT / WPS WORD AI */}
          {showResultCard && (generatedResponse || busy) && (
            <div className="mb-2 rounded-xl border border-border bg-muted p-2.5 shadow-md" aria-live="polite">
              {/* En-tête du résultat */}
              <div className="mb-2 flex items-center justify-between border-b border-border/40 pb-1.5">
                <span className="flex items-center gap-1.5 text-xs font-bold text-primary">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  {busy ? (action === "generate" ? "Assistant en cours…" : `${resultActionLabel} en cours…`) : (action === "generate" ? "Réponse de l’Assistant" : `Résultat : ${resultActionLabel}`)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setShowResultCard(false); setResultSelection(null); setImprovePreview(false); }}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Fermer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Contenu du texte généré avec défilement pour grands textes */}
              <div className="max-h-72 overflow-y-auto pr-1 text-[15px] sm:text-base text-foreground whitespace-pre-wrap leading-relaxed select-text scrollbar-thin">
                {generatedResponse || <span className="text-muted-foreground italic flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Rédaction de votre demande…</span>}
              </div>
              {/* BOUTON INSÉRER : apparaît d'un coût puis disparaît dès que le texte est inséré */}
              {generatedResponse && !busy && (
                <div className="writer-result-actions mt-2 flex items-center justify-end gap-1.5 border-t border-border/40 pt-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void shareGeneratedText()} className="h-8 rounded-lg text-xs gap-1 px-2.5" title="Partager">
                    <Share2 className="h-3.5 w-3.5" /><span>Partager</span>
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void copyGeneratedText()} className="h-8 rounded-lg text-xs gap-1 px-2.5" title="Copier">
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}<span>{copied ? "Copié" : "Copier"}</span>
                  </Button>
                  {improvePreview ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => insertIntoPaper("replace")}
                        className="h-8 px-3 rounded-lg bg-[#0a192f] text-white hover:bg-[#1e3a8a] text-xs font-bold gap-1.5 shadow"
                      >
                        <FileDown className="h-4 w-4 text-amber-400" />
                        <span>Remplacer</span>
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => insertIntoPaper("append")} className="h-8 rounded-lg text-xs gap-1 border-border/70">
                        <Plus className="h-3.5 w-3.5" /><span>Insérer après</span>
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => { setShowResultCard(false); setGeneratedResponse(""); setResultSelection(null); setImprovePreview(false); }} className="h-8 rounded-lg text-xs">
                        Annuler
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => insertIntoPaper("auto")}
                      className="h-8 px-3 rounded-lg bg-[#0a192f] text-white hover:bg-[#1e3a8a] text-xs font-bold gap-1.5 shadow"
                    >
                      <FileDown className="h-4 w-4 text-amber-400" />
                      <span>Insérer</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void run(action, true)}
                    className="h-8 rounded-lg text-xs gap-1 border-border/70"
                    title="Régénérer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Régénérer</span>
                  </Button>
                </div>
              )}
               </div>
                )}
          {/* Badge du document joint visible dans l'item de demande façon ChatGPT */}
          {files.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto px-1 pb-1.5 pt-1">
              {files.map((f, idx) => (
                <span
                  key={idx}
                  className="relative flex shrink-0 items-center gap-2 rounded-xl border border-border bg-muted/70 py-1.5 pl-1.5 pr-5 text-[11px]"
                >
                  {f.type === "image" ? <img src={`data:${(f as any).mediaType};base64,${f.content}`} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground"><FileText className="h-4 w-4" /></span>}
                  <span className="flex flex-col leading-tight"><span className="max-w-[120px] truncate font-semibold text-foreground">{f.name}</span><span className="text-[10px] uppercase text-muted-foreground">{f.name.split(".").pop()}</span></span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute right-1 top-0.5 text-muted-foreground hover:text-destructive font-bold text-xs"
                    title="Retirer ce document"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {/* Zone de saisie supérieure auto-agrandissante */}
          <textarea
            value={promptInput}
            onChange={(e) => {
              setPromptInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !busy) {
                e.preventDefault();
                void run();
              }
            }}
            placeholder="Écrivez votre consigne ou texte à rédiger..."
            rows={1}
            className="w-full resize-none bg-transparent px-2 py-1.5 text-[15px] sm:text-base text-foreground placeholder:text-muted-foreground focus:outline-none min-h-[32px] max-h-28"
          />

          {/* Rangée inférieure : Trombone à gauche, Commandes & Quota à droite */}
          <div className="flex items-center justify-between gap-2 pt-1">
            {/* COIN GAUCHE */}
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-full border-border/70 hover:bg-muted text-primary shrink-0 shadow-sm"
                title="Ajouter un document (Word, PDF, texte, image)"
                aria-label="Ajouter un document"
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>

              {history.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full text-muted-foreground hover:bg-muted shrink-0"
                  onClick={() => setShowHistory(!showHistory)}
                  title={`Historique (${history.length})`}
                >
                  <History className="h-4 w-4" />
                </Button>
              )}

              {files.length > 0 && (
                <span className="text-[10px] text-muted-foreground font-semibold">
                  {files.length} doc{files.length > 1 ? "s" : ""}
                </span>
              )}
            </div>

            {/* COIN DROIT */}
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full hover:bg-muted shrink-0"
                title="Consigne audio"
                onClick={() => void toggleRecord()}
                disabled={transcribing || busy}
              >
                {recording ? <Square className="h-4 w-4 text-destructive" /> : <Mic className="h-4 w-4 text-primary" />}
              </Button>

              {lastPrompt && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full text-slate-600 hover:bg-slate-100 shrink-0"
                  onClick={() => void run(action, true)}
                  disabled={busy}
                  title="Régénérer"
                >
                  <RotateCcw className={`h-4 w-4 ${busy ? "animate-spin text-primary" : ""}`} />
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                className="h-8 w-8 p-0 rounded-full bg-foreground text-background hover:bg-foreground/85 shrink-0"
                onClick={() => void run()}
                disabled={busy || recording || transcribing}
                aria-label="Envoyer"
              >
                {busy ? <Square className="h-3 w-3 fill-current" /> : <ArrowUp className="h-4 w-4 stroke-[2.5]" />}
              </Button>

              <div className="h-5 w-[1px] bg-border/60 mx-0.5" />

              <Link
                to="/abonnements"
                className="flex h-8 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-primary hover:bg-primary/10 transition-colors shrink-0"
                title={quota ? `${remaining} conversations restantes sur ${quota.limit}` : "Formules d'abonnement"}
              >
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold">
                  {remaining !== null ? `${remaining}` : "0"}
                </span>
              </Link>
            </div>
          </div>
        </div>, embedded ? document.querySelector(".home-editor-embedded") ?? document.body : document.body)}
        {audioUrl && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <audio controls src={audioUrl} className="h-9 min-w-0 max-w-full flex-1" />
            <Button type="button" size="sm" variant="outline" onClick={() => void transcribeAudio()} disabled={transcribing}>
              <FileAudio className="h-4 w-4" />{transcribing ? "Transcription…" : "Transcrire"}
            </Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Supprimer l’audio" onClick={() => setAudio(null)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}

        {error && (
          <div role="alert" className="mt-2 border border-destructive p-3 text-sm text-destructive">
            {error.startsWith("QUOTA_EXHAUSTED") ? `Limite quotidienne atteinte : ${quota?.used}/${quota?.limit} utilisées. Renouvellement à 00:00 UTC.` : error}
          </div>
        )}

        {quota && remaining !== null && remaining <= Math.max(3, Math.ceil(quota.limit * 0.2)) && (
          <details className="mt-2 border p-2 text-xs">
            <summary className="cursor-pointer">
              {remaining === 0 ? "Limite atteinte" : `${remaining} conversations restantes`} · Options d’abonnement
            </summary>
            <PlanQuickList />
          </details>
        )}
       {/* Modale d'enregistrement avec proposition du dossier sur le téléphone */}
        {showDocumentProperties && (
          <div role="dialog" aria-modal="true" aria-label="Propriétés du document" className="no-print fixed inset-0 z-[95] flex items-center justify-center bg-foreground/50 p-4">
            <section className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold">Propriétés du document</h3>
                <button type="button" aria-label="Fermer" onClick={() => setShowDocumentProperties(false)} className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Nom</dt><dd className="max-w-[65%] truncate text-right font-medium">{withDocumentExtension(docFileName, "docx")}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Taille estimée</dt><dd className="font-medium">{formatDocumentSize(new Blob([editor?.getHTML() || ""]).size)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Nombre de mots</dt><dd className="font-medium">{countWriterWords(editor?.getText() || "")}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Date de création</dt><dd className="text-right font-medium">{documentCreatedAt ? new Date(documentCreatedAt).toLocaleString("fr-FR") : "Document actuel"}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Dernière modification</dt><dd className="text-right font-medium">{new Date(documentModifiedAt || Date.now()).toLocaleString("fr-FR")}</dd></div>
              </dl>
              <div className="mt-4 flex justify-end"><Button type="button" onClick={() => setShowDocumentProperties(false)}>Fermer</Button></div>
            </section>
          </div>
        )}
        {showShareFileModal && (
          <div role="dialog" aria-modal="true" aria-label="Partager le document" className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-2xl">
              <div className="mb-3 flex items-center justify-between border-b pb-2">
                <h3 className="flex items-center gap-2 font-serif text-base font-bold text-primary"><Share2 className="h-4 w-4" />Partager le document</h3>
                <button type="button" aria-label="Fermer le partage" onClick={() => setShowShareFileModal(false)} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
              </div>
              <p className="text-sm text-muted-foreground">Une copie Word (.docx) sera préparée. Vous pourrez ensuite choisir une application de votre téléphone pour l’envoyer. Votre feuille reste ouverte dans BERSA Writer.</p>
              <p role="status" className="mt-3 break-all text-xs text-muted-foreground">{preparingShareFile ? "Préparation du fichier Word…" : preparedShareFile?.name || "Le fichier n’a pas pu être préparé."}</p>
              <div className="mt-4 flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setShowShareFileModal(false)}>Annuler</Button>
                <Button type="button" className="flex-1" disabled={preparingShareFile || !preparedShareFile} onClick={handleSharePreparedDocument}><Share2 className="mr-1 h-4 w-4" />Partager</Button>
              </div>
            </div>
          </div>
        )}
        {showSaveModal && (
          <div role="dialog" aria-modal="true" aria-label="Enregistrer le document" className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-2xl">
              <div className="mb-3 flex items-center justify-between border-b pb-2">
                <h3 className="flex items-center gap-2 font-serif text-base font-bold text-primary">
                  <Save className="h-4 w-4 text-amber-500" />
                  Enregistrer le document
                </h3>
                <button
                  type="button"
                  onClick={() => setShowSaveModal(false)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold text-foreground">Nom du document :</label>
                  <input
                    type="text"
                    value={docFileName}
                    onChange={(e) => setDocFileName(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-hidden"
                    placeholder="Mon_Document_BERSA"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-foreground">Format d'export :</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "docx", label: "Word (.docx)" },
                      { id: "pdf", label: "PDF (.pdf)" },
                      { id: "txt", label: "Texte (.txt)" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setExportFormat(f.id as any)}
                        className={`rounded-lg border px-2 py-1.5 text-center font-medium transition-colors ${
                          exportFormat === f.id
                            ? "border-primary bg-primary/10 text-primary font-bold"
                            : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p role="status" className="text-sm text-muted-foreground">{preparingDocument ? "Préparation du document…" : preparedDocument?.name || ""}</p>

                <div className="mt-4 flex gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowSaveModal(false)}
                    className="flex-1 h-8 rounded-lg text-xs"
                  >
                    Annuler
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={preparingDocument || !preparedDocument}
                    onClick={() => void handleSaveDocument()}
                    className="min-w-0 flex-1 h-10 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Enregistrer
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}  
                {/* ========================================================= */}
        {/* Barre d'état inférieure permanente BERSA WRITER (Word/WPS) */}
        {/* ========================================================= */}
        <div className={`bersa-writer-statusbar no-print ${assistantOpen ? "assistant-chat-active" : ""}`} aria-label="Informations du document et zoom">
          <div className={`writer-status-control writer-status-stats ${statusPanel === "stats" ? "is-open" : ""}`}>
            {statusPanel === "stats" && (
              <div className="writer-status-popover" role="region" aria-label="Détails de la page et du texte">
                <strong>Document</strong>
                <span>Page {currentPage} sur {totalPages}</span>
                <span>{countWriterWords(editor?.getText() ?? "")} mots</span><span className="writer-status-separator">·</span><span>Taille : {formatDocumentSize(new Blob([editor?.getHTML() || ""]).size)}</span>
                <span>{editor?.getText().length || 0} caractères</span>
              </div>
            )}
            <button type="button" className="writer-status-trigger" aria-expanded={statusPanel === "stats"} aria-label="Afficher les informations de page et de mots" onClick={() => setStatusPanel(value => value === "stats" ? null : "stats")}>
              <span>Page {currentPage}/{totalPages}</span><span className="writer-status-separator">·</span><span>Mots : {countWriterWords(editor?.getText() ?? "")}</span><span className="writer-status-separator">·</span><span>Taille : {formatDocumentSize(new Blob([editor?.getHTML() || ""]).size)}</span>
            </button>
          </div>
          <div className={`writer-status-control writer-status-zoom ${statusPanel === "zoom" ? "is-open" : ""}`}>
            {statusPanel === "zoom" && (
              <div className="writer-status-popover writer-status-zoom-popover" role="region" aria-label="Réglages du zoom">
                <strong>Zoom du document</strong>
                <div className="writer-status-zoom-actions">
                  <button type="button" aria-label="Réduire le zoom" onClick={() => { setFitText(false); setSettings(s => ({ ...s, zoom: `${Math.max(minimumZoom(), (parseFloat(s.zoom) || 100) - 10)}%` })); }}>−</button>
                  <span>{Math.round(parseFloat(settings.zoom) || 100)}%</span>
                  <button type="button" aria-label="Augmenter le zoom" onClick={() => { setFitText(false); setSettings(s => ({ ...s, zoom: `${Math.min(400, (parseFloat(s.zoom) || 100) + 10)}%` })); }}>+</button>
                </div>
                <input aria-label="Régler le zoom" type="range" min={minimumZoom()} max="400" step="5" value={Math.max(minimumZoom(), Math.round(parseFloat(settings.zoom) || 100))} onChange={e => { setFitText(false); setSettings(s => ({ ...s, zoom: `${Math.max(minimumZoom(), Number(e.target.value))}%` })); }} />
              </div>
            )}
            <button type="button" className="writer-status-trigger" aria-expanded={statusPanel === "zoom"} aria-label="Afficher les réglages du zoom" onClick={() => setStatusPanel(value => value === "zoom" ? null : "zoom")}>
              <span>Zoom</span><strong>{Math.round(parseFloat(settings.zoom) || 100)}%</strong>
            </button>
          </div>
        </div>
      </section>
      <WriterShareManager open={showWriterShareManager} onOpenChange={setShowWriterShareManager} documentId={cloudId} documentTitle={docFileName} />
      {showSubscriptionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-foreground">Abonnement Standard BERSA requis</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              La première génération de votre mémoire ou thèse est offerte. Pour {subscriptionActionName} ce document complet, veuillez souscrire à l'abonnement Standard.
            </p>
            <div className="pt-2 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => setShowSubscriptionModal(false)}
                className="flex-1 px-3 py-2 rounded-lg border border-input text-xs font-semibold hover:bg-muted transition-colors"
              >
                Continuer la lecture
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSubscriptionModal(false);
                  window.location.href = "/abonnements";
                }}
                className="flex-1 px-3 py-2 rounded-lg bg-royal hover:bg-royal/90 text-royal-foreground text-xs font-bold transition-colors shadow-sm"
              >
                Prendre l'abonnement
              </button>
            </div>
          </div>
        </div>
      )}
    </Frame>
  );
}
