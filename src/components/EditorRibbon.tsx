import { useState, useRef, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Camera, Copy, Lock, FlipHorizontal, FlipVertical, ImagePlus, Layers } from "lucide-react";
import type { Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  Bold, Italic, BarChart3, Underline, Strikethrough, Subscript, Superscript, Scissors, ClipboardCopy, ChevronLeft, ChevronRight,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered, IndentIncrease, IndentDecrease, AlignVerticalSpaceAround, ListX,
  Eraser, Table as TableIcon, Image as ImageIcon, Link2, Search, Replace, Printer, Download,
  Save, Sparkles, Sliders, Type, FileText, Layout, BookOpen, CheckSquare, Eye,
  Plus, Trash2, MessageSquare, Columns, Combine, Split, ZoomIn, ZoomOut, File as FileIcon, FilePlus, FilePlus2, Columns2, FolderOpen, HelpCircle, Paintbrush, ClipboardPaste, Highlighter, WrapText, ScanText, Bookmark as BookmarkIcon, Calendar, Hash, Paperclip as PaperclipIcon, PanelTop, PanelBottom, RectangleHorizontal, CaseSensitive, Minus, X, Signature, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, Pilcrow, Sigma, Stamp, RectangleVertical, Square, Crop, Palette, Maximize, PenLine, RotateCcw, RotateCw, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ArrowLeftRight, TextCursorInput, MoveHorizontal, ArrowDownToLine, Rows3, SquareDashed, PaintBucket, Grid3X3, Globe, Workflow, Monitor, PanelsTopLeft
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { changeCase, pageGeometry, setParagraphLayout, removeLeadingParagraphWhitespace, insertBlankParagraphAfter, removeTopLevelBlankParagraphs, findPreviousSiblingOrderedList, collectBookmarks, findBookmarkRange, buildWriterSectionLayout } from "@/lib/writer-layout";
import { changeIndent, cycleMultilevelListStyle, toggleNumberedList, findTextMatches, replaceAllText } from "@/lib/writer-commands";
import { insertFootnote, collectFootnotes, applyFootnoteOptions, deleteFootnote } from "@/lib/footnotes";
import { importDocumentFile, queueDocumentFile, WRITER_IMPORT_ACCEPT } from "@/lib/document-import";
import { insertWriterPagesAtSelection } from "@/lib/writer-page-node";
import { TOC_TITLE, tocLines, refreshToc, removeToc } from "@/lib/toc";
import { SHAPES, SYMBOLS, shapeSrc, setTracking, isTracking, acceptAll, rejectAll, listComments, removeComment, updateComment, listTrackedInsertions, listTrackedDeletions, acceptTrackedInsertion, rejectTrackedInsertion, acceptTrackedDeletion, rejectTrackedDeletion, type Source, type CitationStyle, parseSources, citationStyleStorageKey, parseCitationStyle, citation, bibliographyHtml } from "@/lib/review-marks";
import { updateWriterCharacterFormat } from "@/lib/writer-character-format";
import { WRITER_PAPER_FORMATS, writerPaperLabel, type WriterFitMode, type WriterPaperFormat, type WriterPageInsets } from "@/lib/writer-viewport";
import { applyWriterTableStyle, applyWriterTableBorders } from "@/lib/writer-table";
import { moveWriterShape } from "@/lib/writer-shape";
import { cropWriterImageToAspect, estimateWriterBackgroundColor } from "@/lib/writer-image-model";
import { duplicateSelectedWriterImage, insertWriterImageCaption } from "@/lib/writer-image-commands";

export type PageSettings = {
  margin: "Normales" | "Étroites" | "Larges";
  orientation: "Portrait" | "Paysage";
  format: WriterPaperFormat;
  pageInsets?: WriterPageInsets | null;
  pageColor?: string | undefined;
  pageNumbers?: boolean;
  pageNumberAlign?: "left" | "center" | "right" | undefined;
  pageNumberPosition?: "header" | "footer" | undefined;
  pageNumberFormat?: "arabic" | "roman" | undefined;
  nightMode?: boolean;
  eyeCare?: boolean;
  spellcheck?: boolean;
  spellcheckLanguage?: string;
  showComments?: boolean;
  showRevisions?: boolean;
  showMarks?: boolean;
  differentFirstPage?: boolean;
  differentOddEvenPages?: boolean;
  evenHeaderText?: string;
  evenFooterText?: string;
  headerDistance?: string;
  footerDistance?: string;
  firstHeaderText?: string;
  firstFooterText?: string;
  headerAlign?: "left" | "center" | "right";
  footerAlign?: "left" | "center" | "right";
  zoom: string;
  ruler: boolean;
  watermark: string;
  lineNumbers: boolean;
  viewMode: "page" | "multiple" | "lecture" | "web" | "plan";
  headerText: string;
  footerText: string;
  lineSpacing?: string;
  fontFamily?: string;
  fontSize?: string;
  columns?: number;
  columnEqualWidth?: boolean;
  columnDefinitions?: Array<{ width: string; space: string }>;
  columnGap?: number;
  columnSeparator?: boolean;
  pageBorder?: boolean;
  pageBorderColor?: string;
};

export function EditorRibbon({
  documentKey,
  editor,
  tab,
  setTab,
  settings,
  setSettings,
  fitPaper,
  attach,
  correct,
  translate,
  exportPdf,
  exportDocument,
  saveVersion,
  openVersions,
  cloudState,
  initialSubcategory,
  hideTabs = false,
  menuPresentation = false,
}: {
  documentKey: string;
  editor: Editor | null;
  tab: string;
  setTab: (tab: string) => void;
  settings: PageSettings;
  setSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
  fitPaper?: (mode?: WriterFitMode) => void;
  attach: () => void;
  correct: () => void;
  translate?: (lang: string) => void;
  exportPdf: () => void;
  exportDocument?: (format: "docx" | "txt") => void;
  saveVersion: () => void;
  openVersions: () => void;
  cloudState: string;
  initialSubcategory?: string | null;
  hideTabs?: boolean;
  menuPresentation?: boolean;
}) {
  const navigate = useNavigate();
  const [, force] = useState(0);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    if (tab !== "Formes" || !initialSubcategory) return;
    const familyBySubcategory: Record<string, string> = {
      "Formes géométriques": "Géométriques",
      "Étoiles": "Étoiles",
      "Flèches": "Flèches",
      "Bulles": "Bulles",
      "Organigrammes": "Organigrammes",
      "Bannières": "Bannières",
      "Dessin libre": "Lignes et courbes",
    };
    setShapeFamily(familyBySubcategory[initialSubcategory] || "Toutes");
    // « Dessin libre » dans Insérer > Formes doit ouvrir le vrai canevas tactile,
    // et non seulement filtrer la galerie sur les lignes et courbes.
    if (initialSubcategory === "Dessin libre") {
      inkDrawingPoints.current = [];
      inkDrawingPointerId.current = null;
      setInkDrawingPath("");
      setInkToolMode("manuscrit");
      setInkDrawingOpen(true);
    }
  }, [tab, initialSubcategory]);
  const [activeMenu, setActiveMenu] = useState<string>(["Accueil", "Paragraphe", "Pages", "Colonnes", "Commentaire", "Textes", "Équation et symboles", "Insérer", "Mise en page", "En-tête", "Pied de page", "Table des matières", "Formes", "Tableau", "Image", "Zone de texte", "Références", "Révision", "Révision linguistique", "Écrire", "Afficher", "Fichier"].includes(tab) ? tab : "Accueil");
  const [copiedFormat, setCopiedFormat] = useState<{ marks: Array<{ type: string; attrs: Record<string, unknown> }>; attrs: Record<string, unknown> } | null>(null);
  const [styleEditorOpen, setStyleEditorOpen] = useState(false);
  const [styleDraft, setStyleDraft] = useState({ fontFamily: "Aptos", fontSize: "11", color: "#202020", bold: false, italic: false, underline: false, smallCaps: false, doubleStrike: false, letterSpacing: "" });
  const [fontSizeDraft, setFontSizeDraft] = useState("11");
  const formatSelectionBookmark = useRef<any>(null);
  const captureFormatSelection = () => {
    if (editor) formatSelectionBookmark.current = editor.state.selection.getBookmark();
  };
  const restoreFormatSelection = () => {
    if (!editor || !formatSelectionBookmark.current) return false;
    try {
      const selection = formatSelectionBookmark.current.resolve(editor.state.doc);
      editor.view.dispatch(editor.state.tr.setSelection(selection));
      return true;
    } catch {
      // Si le document a changé de structure, conserver la sélection courante plutôt que viser une mauvaise plage.
      return false;
    }
  };
  const runWithFormatSelection = (action: () => void) => {
    restoreFormatSelection();
    action();
  };
  const applyWriterParagraphLayout = (attrs: Record<string, unknown>) => {
    restoreFormatSelection();
    return editor ? setParagraphLayout(editor, attrs) : false;
  };

  const [scanning, setScanning] = useState(false);
  const scanInput = useRef<HTMLInputElement>(null);
  const objectInput = useRef<HTMLInputElement>(null);
  const openWithInput = useRef<HTMLInputElement>(null);
  const [findText, setFindText] = useState("");
  const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [cropDraft, setCropDraft] = useState({ top: "0", right: "0", bottom: "0", left: "0" });
  const [imageInfo, setImageInfo] = useState<{ format: string; width: number | null; height: number | null } | null>(null);
  const [confirmImageDelete, setConfirmImageDelete] = useState(false);
  const [imageSelectionDialog, setImageSelectionDialog] = useState<{ mode: "group" | "distribute"; title: string; count: number } | null>(null);
  const [imageSelectionDraft, setImageSelectionDraft] = useState("");
  const [tableRows, setTableRows] = useState("3");
  const [tableCols, setTableCols] = useState("3");
  const [findOpen, setFindOpen] = useState(false);
  const [activeFindIndex, setActiveFindIndex] = useState(-1);
  const [speaking, setSpeaking] = useState(false);
  const [readPage, setReadPage] = useState(1);
  const [navigationPaneOpen, setNavigationPaneOpen] = useState(false);
  const [navigationQuery, setNavigationQuery] = useState("");
  const [tocMaxLevel, setTocMaxLevel] = useState("6");
  const [tocTitleLevel, setTocTitleLevel] = useState("3");
  const [tocSettingsOpen, setTocSettingsOpen] = useState(false);
  const sourceStorageKey = `bersa_writer_sources_v1:${encodeURIComponent(documentKey || "document")}`;
  const sourceStorageKeyRef = useRef(sourceStorageKey);
  const [loadedSourceStorageKey, setLoadedSourceStorageKey] = useState(sourceStorageKey);
  const [sources, setSources] = useState<Source[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      return parseSources(window.localStorage.getItem(sourceStorageKey) ?? window.localStorage.getItem("bersa_writer_sources_v1"));
    } catch { return []; }
  });
  const citationStyleKey = citationStyleStorageKey(documentKey);
  const citationStyleKeyRef = useRef(citationStyleKey);
  const [loadedCitationStyleKey, setLoadedCitationStyleKey] = useState(citationStyleKey);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(() => {
    try {
      return typeof window === "undefined" ? "apa" : parseCitationStyle(window.localStorage.getItem(citationStyleKey));
    } catch { return "apa"; }
  });
  const [sourceFormOpen, setSourceFormOpen] = useState(false);
  const [sourceDraft, setSourceDraft] = useState({ author: "", year: String(new Date().getFullYear()), title: "", publisher: "", url: "", doi: "" });
  const [shapeFamily, setShapeFamily] = useState("Toutes");
  const [inkColor, setInkColor] = useState("#facc15");
  const [inkWidth, setInkWidth] = useState("2");
  const [inkDrawingOpen, setInkDrawingOpen] = useState(false);
  const [inkToolMode, setInkToolMode] = useState<"stylet" | "crayon" | "manuscrit">("manuscrit");
  const [inkDrawingPath, setInkDrawingPath] = useState("");
  const inkDrawingPoints = useRef<Array<Array<[number, number]>>>([]);
  const inkDrawingPointerId = useRef<number | null>(null);
  const [tableBorderColor, setTableBorderColor] = useState("#1e293b");
  const [tableBorderWidth, setTableBorderWidth] = useState("1");
  const [tableBorderStyle, setTableBorderStyle] = useState<"solid" | "dashed" | "dotted" | "double">("solid");
  useEffect(() => () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  const [replaceText, setReplaceText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === "undefined" || sourceStorageKeyRef.current === sourceStorageKey) return;
    const previousKey = sourceStorageKeyRef.current;
    sourceStorageKeyRef.current = sourceStorageKey;
    try {
      // Lorsqu'un brouillon reçoit son identifiant cloud, transférer ses sources
      // depuis sa clé provisoire vers sa clé définitive, sans effacer l'ancien jeu.
      const nextStored = window.localStorage.getItem(sourceStorageKey);
      const previousStored = window.localStorage.getItem(previousKey);
      const legacyStored = window.localStorage.getItem("bersa_writer_sources_v1");
      setSources(parseSources(nextStored ?? previousStored ?? legacyStored));
    } catch { setSources([]); }
    setLoadedSourceStorageKey(sourceStorageKey);
  }, [sourceStorageKey]);

  useEffect(() => {
    // Ne jamais écrire les anciennes sources sous la nouvelle clé pendant
    // le rendu intermédiaire du changement de document.
    if (typeof window === "undefined" || loadedSourceStorageKey !== sourceStorageKey) return;
    try { window.localStorage.setItem(sourceStorageKey, JSON.stringify(sources)); } catch { /* Les sources restent disponibles pendant la session si le stockage est indisponible. */ }
  }, [sources, sourceStorageKey, loadedSourceStorageKey]);

  useEffect(() => {
    if (typeof window === "undefined" || citationStyleKeyRef.current === citationStyleKey) return;
    citationStyleKeyRef.current = citationStyleKey;
    try {
      setCitationStyle(parseCitationStyle(window.localStorage.getItem(citationStyleKey)));
    } catch { setCitationStyle("apa"); }
    setLoadedCitationStyleKey(citationStyleKey);
  }, [citationStyleKey]);

  useEffect(() => {
    // Éviter d'écraser le style du document suivant pendant le changement de clé.
    if (typeof window === "undefined" || loadedCitationStyleKey !== citationStyleKey) return;
    try { window.localStorage.setItem(citationStyleKey, citationStyle); } catch { /* Le style reste actif pour la session. */ }
  }, [citationStyle, citationStyleKey, loadedCitationStyleKey]);

  useEffect(() => {
    if (!editor) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const fn = () => { clearTimeout(t); t = setTimeout(() => refreshToc(editor, false, Number(tocMaxLevel) || 6), 800); };
    editor.on("update", fn);
    return () => { clearTimeout(t); editor.off("update", fn); };
  }, [editor, tocMaxLevel]);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      force(x => x + 1);
      setFontSizeDraft(String(parseFloat(String(editor.getAttributes("textStyle")["fontSize"] || settings.fontSize || "11")) || 11));
      // Le contexte de sélection peut ouvrir automatiquement les outils spécialisés,
      // mais une sélection de texte ordinaire ne doit jamais remplacer l’onglet
      // choisi explicitement par l’utilisateur (notamment Image).
      if (editor.isActive("image")) setActiveMenu("Image");
      else if (editor.isActive("writerShape")) setActiveMenu("Formes");
      else if (editor.isActive("writerTextBox")) setActiveMenu("Zone de texte");
      else if (editor.isActive("table")) setActiveMenu("Tableau");
    };
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
    };
  }, [editor, settings.fontSize]);
  if (!editor) return null;
  const findMatches = findText ? findTextMatches(editor, findText) : [];
  const scanFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error("Image trop volumineuse (10 Mo maximum)"); return; }
    setScanning(true);
    try {
      const { recognizeWriterImage } = await import("../lib/writer-image-ocr");
      const text = await recognizeWriterImage(file, 1400);
      if (!text) { toast.info("Aucun texte lisible détecté"); return; }
      editor.chain().focus().insertContent(text.split(/\r?\n/).map(text => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] }))).run();
      toast.success("Texte extrait et inséré");
    } catch { toast.error("Lecture impossible. Vérifiez la connexion et la lisibilité de l’image."); }
    finally { setScanning(false); }
  };
  const note = () => {
    const position = editor.state.selection.from;
    const beforeCount = collectFootnotes(editor).length;
    insertFootnote(editor, "");
    const after = collectFootnotes(editor);
    if (after.length <= beforeCount) { toast.error("La note n’a pas pu être insérée à cet emplacement."); return; }
    const inserted = after.reduce((best, item) => Math.abs(item.pos - position) < Math.abs(best.pos - position) ? item : best, after[0]!);
    toast.success("Note de bas de page ajoutée. Saisissez son contenu.");
    setTimeout(() => { const el = document.querySelector<HTMLElement>(`[data-fn-input="${inserted.number}"]`); el?.scrollIntoView({ block: "center" }); el?.focus({ preventScroll: true }); }, 350);
  };
  const editMargin = (part: "header" | "footer") => {
    document.querySelector<HTMLTextAreaElement>(part === "header" ? ".writer-internal-header" : ".writer-footer-row textarea")?.focus();
    document.querySelector(part === "header" ? ".writer-internal-header" : ".writer-footer-row textarea")?.scrollIntoView({ block: "center" });
  };
  const addBookmark = () => {
    if (editor.state.selection.empty) { toast.info("Sélectionnez d’abord le texte à marquer."); return; }
    const name = window.prompt("Nom du signet :");
    const normalized = name?.trim();
    if (!normalized) return;
    if (bookmarks.some(existing => existing.toLocaleLowerCase("fr-FR") === normalized.toLocaleLowerCase("fr-FR"))) {
      toast.info("Ce nom de signet existe déjà. Choisissez un nom différent.");
      return;
    }
    const added = editor.chain().focus().setMark("bookmark", { name: normalized }).run();
    if (added) { force(x => x + 1); toast.success(`Signet « ${normalized} » ajouté.`); }
    else toast.error("Impossible d’ajouter le signet à cette sélection.");
  };
  const goBookmark = (name: string) => {
    const target = findBookmarkRange(editor, name);
    if (!target) { toast.info("Ce signet n’est plus présent dans le document."); force(x => x + 1); return; }
    editor.chain().focus().setTextSelection(target).scrollIntoView().run();
  };
  const removeSelectedBookmark = () => {
    if (editor.state.selection.empty) { toast.info("Sélectionnez le passage portant le signet à supprimer."); return; }
    if (!editor.isActive("bookmark")) { toast.info("La sélection ne contient aucun signet."); return; }
    const removed = editor.chain().focus().unsetMark("bookmark").run();
    removed ? toast.success("Signet supprimé sans effacer le texte.") : toast.error("Impossible de supprimer ce signet.");
    force(x => x + 1);
  };

  const saveSource = () => {
    const author = sourceDraft.author.trim();
    const year = sourceDraft.year.trim();
    const title = sourceDraft.title.trim();
    if (!author || !/^\\d{4}$/.test(year) || !title) {
      toast.info("Renseignez l’auteur, une année sur quatre chiffres et le titre de la source.");
      return;
    }
    const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `source-${Date.now()}`;
    setSources(current => [...current, { id, author, year, title, publisher: sourceDraft.publisher.trim(), url: sourceDraft.url.trim(), doi: sourceDraft.doi.trim() }]);
    setSourceDraft({ author: "", year: String(new Date().getFullYear()), title: "", publisher: "", url: "", doi: "" });
    setSourceFormOpen(false);
    toast.success("Source bibliographique enregistrée sur cet appareil.");
  };
  const insertSourceCitation = (source: Source) => {
    const inserted = editor.chain().focus().insertContent(citation(source, citationStyle)).run();
    inserted ? toast.success("Citation insérée.") : toast.error("Impossible d’insérer cette citation.");
  };
  const insertSourceBibliography = () => {
    if (!sources.length) { toast.info("Ajoutez d’abord une source bibliographique."); return; }
    const inserted = editor.chain().focus().insertContent(bibliographyHtml(sources, citationStyle)).run();
    inserted ? toast.success(`Bibliographie ${citationStyle.toUpperCase()} insérée.`) : toast.error("Impossible d’insérer la bibliographie.");
  };
  const insertSimpleChart = async () => {
    const labelsInput = window.prompt("Noms des catégories, séparés par des virgules :", "A, B, C");
    if (labelsInput === null) return;
    const valuesInput = window.prompt("Valeurs correspondantes, séparées par des virgules :", "12, 19, 8");
    if (valuesInput === null) return;
    const labels = labelsInput.split(",").map(value => value.trim()).filter(Boolean).slice(0, 8);
    const values = valuesInput.split(",").map(value => Number(value.trim()));
    if (labels.length < 2 || labels.length !== values.length || values.some(value => !Number.isFinite(value) || value < 0)) {
      toast.error("Saisissez 2 à 8 catégories et autant de valeurs positives ou nulles.");
      return;
    }
    const max = Math.max(1, ...values);
    const bars = labels.map((label, index) => {
      const value = values[index] ?? 0;
      const height = Math.round((value / max) * 210);
      const x = 76 + index * (500 / labels.length) + 12;
      const width = Math.max(18, 420 / labels.length - 24);
      const safeLabel = label.replace(/[&<>"]/g, char => char === "&" ? "&amp;" : char === "<" ? "&lt;" : char === ">" ? "&gt;" : "&quot;").slice(0, 18);
      return `<rect x="${x}" y="${270 - height}" width="${width}" height="${height}" rx="5" fill="#3976c6"/><text x="${x + width / 2}" y="292" text-anchor="middle" font-size="13" fill="#263447">${safeLabel}</text><text x="${x + width / 2}" y="${260 - height}" text-anchor="middle" font-size="13" font-weight="700" fill="#263447">${value}</text>`;
    }).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="340" viewBox="0 0 640 340"><rect width="640" height="340" fill="#ffffff"/><path d="M55 270H610" stroke="#64748b" stroke-width="2"/><text x="320" y="32" text-anchor="middle" font-family="Arial" font-size="20" font-weight="700" fill="#263447">Graphique en colonnes</text>${bars}</svg>`;
    // Stocker un PNG plutôt qu'un SVG embarqué : il reste lisible dans les
    // liens partagés, les aperçus et les applications qui bloquent les SVG data.
    const objectUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    try {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Le graphique SVG n’a pas pu être rendu."));
        image.src = objectUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 680;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Le rendu du graphique n’est pas disponible sur cet appareil.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/png");
      const inserted = editor.chain().focus().setImage({ src, alt: "Graphique en colonnes créé dans BERSA Writer" }).run();
      inserted ? toast.success("Graphique inséré dans le document.") : toast.error("Impossible d’insérer le graphique à cet emplacement.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible de préparer le graphique.");
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };
  const insertWordArt = () => {
    const value = window.prompt("Texte décoratif à insérer :");
    if (!value?.trim()) return;
    const sizeInput = window.prompt("Taille du texte (16 à 72 px) :", "32");
    if (sizeInput === null) return;
    const size = Number(sizeInput);
    if (!Number.isInteger(size) || size < 16 || size > 72) {
      toast.error("Choisissez une taille comprise entre 16 et 72 px.");
      return;
    }
    const color = window.prompt("Couleur hexadécimale (ex. #2457A7) :", "#2457A7") || "#2457A7";
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      toast.error("Couleur invalide. Utilisez le format #RRGGBB.");
      return;
    }
    const inserted = editor.chain().focus().insertContent({
      type: "text",
      text: value.trim(),
      marks: [{ type: "bold" }, { type: "textStyle", attrs: { color, fontSize: `${size}px` } }],
    }).run();
    inserted ? toast.success("Texte décoratif inséré.") : toast.error("Impossible d’insérer ce texte ici.");
  };

  const copyFormat = () => {
    const { $from } = editor.state.selection;
    const adjacentMarks = $from.nodeAfter?.marks;
    const marks = adjacentMarks?.length ? adjacentMarks : $from.marks();
    const effectiveMarks = marks.length ? marks : editor.state.storedMarks || [];
    const allowed = new Set(["bold", "italic", "underline", "strike", "subscript", "superscript", "textStyle", "highlight", "writerCharacterFormat"]);
    const paragraphAttrs = Object.fromEntries(["paragraphLine", "paragraphSpacing", "paragraphBefore"].filter(key => key in $from.parent.attrs).map(key => [key, $from.parent.attrs[key]]));
    setCopiedFormat({ marks: effectiveMarks.filter(mark => allowed.has(mark.type.name)).map(m => ({ type: m.type.name, attrs: m.attrs })), attrs: paragraphAttrs });
    toast.success("Mise en forme copiée. Sélectionnez un autre passage puis appliquez-la.");
  };
  const pasteFormat = () => {
    if (!copiedFormat) { toast.info("Copiez d’abord une mise en forme."); return; }
    const chain = editor.chain().focus();
    ["bold", "italic", "underline", "strike", "subscript", "superscript", "textStyle", "highlight", "writerCharacterFormat"].forEach(mark => chain.unsetMark(mark));
    copiedFormat.marks.forEach(m => chain.setMark(m.type, m.attrs));
    const applied = chain.run();
    if (Object.keys(copiedFormat.attrs).length) applyWriterParagraphLayout(copiedFormat.attrs);
    if (applied) toast.success("Mise en forme appliquée."); else toast.info("Sélectionnez le texte à mettre en forme.");
  };
  const openStyleEditor = () => {
    captureFormatSelection();
    const attrs = editor.getAttributes("textStyle");
    setStyleDraft({
      fontFamily: String(attrs["fontFamily"] || settings.fontFamily || "Aptos"),
      fontSize: String(parseFloat(String(attrs["fontSize"] || settings.fontSize || "11")) || 11),
      color: String(attrs["color"] || "#202020"),
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      smallCaps: !!editor.getAttributes("writerCharacterFormat")["smallCaps"],
      doubleStrike: !!editor.getAttributes("writerCharacterFormat")["doubleStrike"],
      letterSpacing: String(editor.getAttributes("writerCharacterFormat")["letterSpacing"] || ""),
    });
    setStyleEditorOpen(true);
  };
  const applyStyleDraft = () => {
    restoreFormatSelection();
    const size = Number(styleDraft.fontSize);
    if (!Number.isFinite(size) || size < 6 || size > 96) { toast.error("La taille doit être comprise entre 6 et 96 points."); return; }
    const chain = editor.chain().focus()
      .setFontFamily(styleDraft.fontFamily)
      .setFontSize(size + "pt")
      .setColor(styleDraft.color);
    if (styleDraft.bold) chain.setBold(); else chain.unsetBold();
    if (styleDraft.italic) chain.setItalic(); else chain.unsetItalic();
    if (styleDraft.underline) chain.setUnderline(); else chain.unsetUnderline();
    const applied = chain.run();
    const hasCharacterEffects = styleDraft.smallCaps || styleDraft.doubleStrike || !!styleDraft.letterSpacing;
    const effectsApplied = hasCharacterEffects
      ? updateWriterCharacterFormat(editor, {
          smallCaps: styleDraft.smallCaps,
          doubleStrike: styleDraft.doubleStrike,
          letterSpacing: styleDraft.letterSpacing || null,
        })
      : editor.chain().focus().unsetMark("writerCharacterFormat").run();
    if (!applied && !effectsApplied) { toast.error("Le style n’a pas pu être appliqué."); return; }
    setSettings(current => ({ ...current, fontFamily: styleDraft.fontFamily, fontSize: size + "pt" }));
    setStyleEditorOpen(false);
    toast.success("Style et effets appliqués au texte sélectionné.");
  };
  const copySelection = async () => {
    const { from, to, empty } = editor.state.selection;
    if (empty) { toast.info("Sélectionnez d’abord le texte à copier."); return; }
    const value = editor.state.doc.textBetween(from, to, "\n");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Presse-papiers indisponible");
      await navigator.clipboard.writeText(value);
      toast.success("Texte copié.");
    } catch { toast.error("Copie impossible. Vérifiez l’autorisation du presse-papiers du navigateur."); }
  };
  const cutSelection = async () => {
    const initialDoc = editor.state.doc;
    const initialSelection = editor.state.selection;
    if (initialSelection.empty) { toast.info("Sélectionnez d’abord le texte à couper."); return; }
    const value = initialDoc.textBetween(initialSelection.from, initialSelection.to, "\n");
    const bookmark = initialSelection.getBookmark();
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Presse-papiers indisponible");
      await navigator.clipboard.writeText(value);
      // Ne jamais supprimer une autre portion si le document a changé pendant l'accès asynchrone.
      const currentSelection = editor.state.selection;
      if (!editor.state.doc.eq(initialDoc) ||
          currentSelection.from !== initialSelection.from || currentSelection.to !== initialSelection.to) {
        toast.error("Le document ou la sélection a changé pendant la copie : aucune suppression effectuée.");
        return;
      }
      const restored = bookmark.resolve(editor.state.doc);
      if (restored.empty || restored.from < 0 || restored.to > editor.state.doc.content.size ||
          editor.state.doc.textBetween(restored.from, restored.to, "\n") !== value) {
        toast.error("La sélection a changé : le texte n’a pas été supprimé.");
        return;
      }
      const removed = editor.chain().focus().setTextSelection({ from: restored.from, to: restored.to }).deleteSelection().run();
      removed ? toast.success("Texte coupé et placé dans le presse-papiers.") : toast.error("Le texte n’a pas pu être supprimé.");
    } catch { toast.error("Coupe impossible. Le texte n’a pas été supprimé."); }
  };
  const pasteSelection = async () => {
    const initialDoc = editor.state.doc;
    const initialSelection = editor.state.selection;
    const bookmark = initialSelection.getBookmark();
    try {
      const value = await navigator.clipboard.readText();
      if (!value) { toast.info("Le presse-papiers est vide."); return; }
      // Le signet n'est pas mappé sur les transactions reçues pendant l'attente du presse-papiers.
      const currentSelection = editor.state.selection;
      if (!editor.state.doc.eq(initialDoc) ||
          currentSelection.from !== initialSelection.from || currentSelection.to !== initialSelection.to) {
        toast.error("Le document ou la sélection a changé pendant la lecture : collage annulé pour éviter une insertion au mauvais endroit.");
        return;
      }
      const restored = bookmark.resolve(editor.state.doc);
      if (restored.from < 0 || restored.to > editor.state.doc.content.size) {
        toast.error("La position d’insertion a changé : collage annulé.");
        return;
      }
      const inserted = editor.chain().focus().setTextSelection({ from: restored.from, to: restored.to }).insertContent(value).run();
      inserted ? toast.success("Texte collé.") : toast.error("Insertion impossible à cet emplacement.");
    } catch { toast.error("Collage impossible. Utilisez aussi la commande Coller du clavier Android."); }
  };
  const clearSelection = () => {
    if (editor.state.selection.empty) { toast.info("Sélectionnez d’abord le texte à effacer."); return; }
    const removed = editor.chain().focus().deleteSelection().run();
    removed ? toast.success("Texte sélectionné effacé.") : toast.error("Impossible d’effacer cette sélection.");
  };
  const applySingleSpacing = () => {
    const ok = applyWriterParagraphLayout({ paragraphLine: "1", paragraphSpacing: "0pt", paragraphBefore: "0pt" });
    ok ? toast.success("Style sans interligne appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
  };
  const imageSubcategoryByCommand: Record<string, string> = {
  "Image depuis la galerie": "Images",
  "Images en ligne": "Images en ligne",
  "Icônes": "Icônes",
  "SmartArt · processus": "SmartArt",
  "Graphiques": "Graphiques",
  "Capture d’écran": "Capture d’écran",
  "Prendre une photo": "Appareil photo",
  "Remplacer l’image sélectionnée": "Images",
  "Dupliquer l’image": "Images",
  "Ajouter une légende": "Images",
  "Rogner librement": "Rogner",
  "Rognage manuel en %": "Rogner",
  "Proportions 1:1, 4:3, 16:9, 3:2": "Rogner",
  "Réinitialiser le rognage": "Rogner",
  "Largeur et hauteur exactes": "Ajuster l’image",
  "Conserver les proportions": "Ajuster l’image",
  "Adapter à la largeur de la page": "Ajuster l’image",
  "Taille originale": "Ajuster l’image",
  "Pivoter à gauche de 90°": "Ajuster l’image",
  "Pivoter à droite de 90°": "Ajuster l’image",
  "Miroir horizontal": "Ajuster l’image",
  "Miroir vertical": "Ajuster l’image",
  "Redresser / orientation initiale": "Ajuster l’image",
  "Devant les autres images": "Ajuster l’image",
  "Derrière les autres images": "Ajuster l’image",
  "Aligner à gauche": "Ajuster l’image",
  "Centrer": "Ajuster l’image",
  "Aligner à droite": "Ajuster l’image",
  "Grouper plusieurs images": "Ajuster l’image",
  "Délier les retouches": "Ajuster l’image",
  "Distribuer horizontalement": "Ajuster l’image",
  "Appliquer une mosaïque": "Ajuster l’image",
  "Mosaïque sur une zone": "Ajuster l’image",
  "Supprimer un fond uni (local)": "Ajuster l’image",
  "Effacer une zone (manuel)": "Ajuster l’image",
  "Renforcer la netteté": "Ajuster l’image",
  "Restaurer l’image originale": "Ajuster l’image",
  "Réinitialiser les retouches": "Ajuster l’image",
  "Titre de l’image (infobulle)": "Ajuster l’image",
  "Texte alternatif (accessibilité)": "Ajuster l’image",
  "Ajouter / modifier un texte sur l’image": "Ajuster l’image",
  "Extraire le texte (OCR)": "Images",
  "Enregistrer l’image": "Images",
  "Informations de l’image": "Images",
  "Supprimer l’image": "Images",
  "Réinitialiser toutes les modifications": "Ajuster l’image"
};
  const row = (icon: React.ReactNode, label: string, action: () => void, active?: boolean) => {
    if (activeMenu === "Image" && initialSubcategory && imageSubcategoryByCommand[label] !== initialSubcategory) return null;
    return <Button type="button" variant={active ? "secondary" : "ghost"} aria-pressed={active} className="writer-tool-row" onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }} onMouseDown={e => e.preventDefault()} onClick={() => { restoreFormatSelection(); action(); }}>{icon}<span>{label}</span><span className="ml-auto text-muted-foreground">›</span></Button>;
  };
  const imageControl = (subcategory: string, content: React.ReactNode) => !initialSubcategory || initialSubcategory === subcategory ? content : null;
  const homeGroupByMenuLabel: Record<string, string | string[]> = {
    "Police": "Police",
    "Mise en forme du texte": "Mise en forme",
    "Titres": "Styles rapides",
    "Couleur et surlignage": "Couleurs",
    "Presse-papiers": "Presse-papiers",
    "Modifier la casse": "Modifier la casse",
    "Reproduire la mise en forme": "Reproduire la mise en forme",
  };
  const paragraphGroupsByMenuLabel: Record<string, string[]> = {
    "Alignement": ["Alignement"],
    "Listes et numérotation": ["Listes et numérotation"],
    "Espacement": ["Espacement"],
    "Retraits et disposition": ["Retraits", "Tabulations", "Direction du texte", "Pagination et continuité", "Bordures et fond"],
  };
  const group = (title: string, children: React.ReactNode) => {
    // Dans le Menu central, chaque groupe n'affiche que ses commandes ciblées.
    // Les raccourcis de la barre inférieure conservent le ruban complet.
    if (activeMenu === "Accueil" && initialSubcategory && homeGroupByMenuLabel[initialSubcategory]) {
      const allowedGroups = homeGroupByMenuLabel[initialSubcategory];
      if (Array.isArray(allowedGroups) ? !allowedGroups.includes(title) : allowedGroups !== title) return null;
    }
    if (activeMenu === "Paragraphe" && initialSubcategory && paragraphGroupsByMenuLabel[initialSubcategory]) {
      if (!paragraphGroupsByMenuLabel[initialSubcategory].includes(title)) return null;
    }
    return <section className="writer-tool-group"><h4>{title}</h4><div className="writer-tool-surface">{children}</div></section>;
  };
  // Les anciens groupes ne doivent plus créer de panneaux visuels :
  // leurs commandes deviennent directement des tuiles indépendantes dans la grille.
  const imageGroup = (_title: string, _icon: React.ReactNode, children: React.ReactNode) => <>{children}</>;
  const homeTile = (icon: React.ReactNode, label: string, action: () => void, active = false) => <Button type="button" variant={active ? "secondary" : "ghost"} aria-label={label} aria-pressed={active} title={label} className="writer-home-tile" onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }} onMouseDown={e => e.preventDefault()} onClick={() => { restoreFormatSelection(); action(); }}>{icon}<span>{label}</span></Button>;
  const columnGlyph = (count: number) => <svg viewBox="0 0 48 42" aria-hidden="true" className="writer-home-column-glyph"><rect x="6" y="3" width="36" height="36" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5"/>{Array.from({length:count-1},(_,i)=><path key={i} d={`M ${6+36*(i+1)/count} 4 V38`} stroke="currentColor" strokeWidth="1.5"/>)}{Array.from({length:count},(_,i)=>{const w=36/count;const x=6+i*w+3;return <g key={i} stroke="currentColor" strokeWidth="1.25"><path d={`M ${x} 10 H ${x+w-6} M ${x} 16 H ${x+w-6} M ${x} 22 H ${x+w-6} M ${x} 28 H ${x+w-6}`}/></g>;})}</svg>;
  const showSubcategory = (...labels: string[]) => !initialSubcategory || labels.includes(initialSubcategory);
  const shapeFamilyBySubcategory: Record<string, string> = { "Formes géométriques": "Géométriques", "Étoiles": "Étoiles", "Flèches": "Flèches", "Bulles": "Bulles", "Organigrammes": "Organigrammes", "Bannières": "Bannières" };
  useEffect(() => { const family = shapeFamilyBySubcategory[initialSubcategory || ""]; if (family) setShapeFamily(family); else if (!initialSubcategory) setShapeFamily("Toutes"); }, [initialSubcategory]);
  const activeShapeFamily = shapeFamily;
  const paragraphAttrs = () => {
    const blockType = editor.state.selection.$from.parent.type.name;
    return editor.getAttributes(blockType === "heading" ? "heading" : "paragraph");
  };

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); setIsFull(false); }
      else { await document.documentElement.requestFullscreen(); setIsFull(true); }
    } catch { toast.error("Plein écran non disponible sur cet appareil"); }
  };
  const openInkDrawing = (mode: "stylet" | "crayon" | "manuscrit") => {
    setInkToolMode(mode);
    inkDrawingPoints.current = [];
    inkDrawingPointerId.current = null;
    setInkDrawingPath("");
    setInkDrawingOpen(true);
  };
  const closeInkDrawing = () => {
    // Fermer annule le brouillon et évite de conserver un pointeur capturé.
    inkDrawingPointerId.current = null;
    inkDrawingPoints.current = [];
    setInkDrawingPath("");
    setInkDrawingOpen(false);
  };
  const tracking = isTracking(editor);
  const pagesCount = Number(editor.view.dom.dataset["pages"]) || 1;
  const goToPage = (n: number) => { const sheet = editor.view.dom; const stride = pageGeometry(sheet.clientWidth, settings.orientation === "Paysage", settings.format).stride; const top = sheet.getBoundingClientRect().top + window.scrollY + (n - 1) * stride; const desk = sheet.closest(".writer-paper-desk"); if (desk && desk.scrollHeight > desk.clientHeight) desk.scrollTo({ top: desk.scrollTop + sheet.getBoundingClientRect().top - desk.getBoundingClientRect().top + (n - 1) * stride, behavior: "smooth" }); else window.scrollTo({ top, behavior: "smooth" }); };
  const bookmarks = collectBookmarks(editor);
  const footnotes = collectFootnotes(editor);
  const headingEls = Array.from(editor.view.dom.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"));
  const comments = listComments(editor);
  const trackedInsertions = listTrackedInsertions(editor);
  const trackedDeletions = listTrackedDeletions(editor);
  const trackedCount = trackedInsertions.length + trackedDeletions.length;
  const writerShapeItems: Array<{ pos: number; shape: string; shapeId: string }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "writerShape") {
      writerShapeItems.push({
        pos,
        shape: String(node.attrs["shape"] || "Dessin"),
        shapeId: String(node.attrs["shapeId"] || ""),
      });
    }
  });
  const selectWriterShape = (pos: number, shape: string) => {
    const selected = editor.chain().focus().setNodeSelection(pos).run();
    selected ? toast.success(`${shape} sélectionné sur la feuille.`) : toast.error("Impossible de sélectionner ce dessin.");
  };
  const insertComment = () => {
    if (editor.state.selection.empty) { toast.info("Sélectionnez d'abord le passage à commenter."); return; }
    const text = window.prompt("Votre commentaire :");
    if (!text) return;
    const author = localStorage.getItem("bersa_review_author");
    const inserted = editor.chain().focus().setMark("comment", { text: author ? `${author} : ${text}` : text }).run();
    if (inserted) { force(x => x + 1); toast.success("Commentaire ajouté."); }
    else toast.error("Impossible d’ajouter le commentaire.");
  };

  const focusReviewComment = (index: number) => {
    const comment = comments[index];
    if (!comment) { toast.info("Aucun commentaire à afficher."); return; }
    editor.chain().focus().setTextSelection({ from: comment.from, to: comment.to }).scrollIntoView().run();
  };
  const navigateReviewComment = (direction: -1 | 1) => {
    if (!comments.length) { toast.info("Aucun commentaire dans ce document."); return; }
    const position = editor.state.selection.from;
    const current = comments.findIndex(comment => position >= comment.from && position <= comment.to);
    const next = current < 0
      ? (direction > 0 ? 0 : comments.length - 1)
      : Math.max(0, Math.min(comments.length - 1, current + direction));
    focusReviewComment(next);
  };

  const btn = (icon: any, label: string, onClick: () => void, active = false, title?: string) => (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="sm"
      className={`h-8 px-2 text-xs font-medium gap-1.5 ${active ? "bg-primary/15 text-primary border border-primary/20" : "text-foreground"}`}
      onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }} onMouseDown={e => e.preventDefault()}
      aria-label={title || label}
      onClick={() => runWithFormatSelection(onClick)}
      title={title || label}
    >
      {icon}
      <span className={menuPresentation ? "inline" : "hidden sm:inline"}>{label}</span>
    </Button>
  );

  const iconOnly = (icon: any, onClick: () => void, active = false, title: string) => (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="icon"
      className={`h-8 w-8 ${active ? "bg-primary/15 text-primary" : "text-foreground"}`}
      onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }} onMouseDown={e => e.preventDefault()}
      aria-label={title}
      onClick={() => runWithFormatSelection(onClick)}
      title={title}
    >
      {icon}
    </Button>
  );

  // Sur Android et dans les WebView, le clic natif direct sur un input
  // file avec capture="environment" est le chemin le plus compatible.
  // Ne pas passer par showPicker(), qui peut ouvrir le sélecteur générique
  // et ignorer la demande de caméra sur certains navigateurs mobiles.
  const openCameraPicker = () => {
    const input = cameraInputRef.current;
    if (!input) { toast.error("Appareil photo indisponible dans cette vue."); return; }
    input.value = "";
    try {
      input.click();
    } catch {
      toast.error("Impossible d’ouvrir la caméra. Vérifiez les autorisations de l’application ou du navigateur.");
    }
  };

  // Insertion d'image locale
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Choisissez un fichier image."); return; }
    if (file.size > 12 * 1024 * 1024) { toast.error("Image trop volumineuse : 12 Mo maximum."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") { toast.error("Lecture de l’image impossible."); return; }
      const inserted = editor.chain().focus().setImage({ src: reader.result }).run();
      if (inserted) toast.success("Image insérée dans le document.");
      else toast.error("L’image n’a pas pu être insérée à cet emplacement.");
    };
    reader.onerror = () => toast.error("Impossible de lire ce fichier image.");
    reader.readAsDataURL(file);
  };

  // Insertion de lien
  const handleInsertLink = () => {
    const raw = window.prompt("Entrez l'adresse du lien URL :", "https://");
    if (!raw?.trim()) return;
    let value = raw.trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
    try {
      const parsed = new URL(value);
      if (!["http:", "https:", "mailto:", "tel:"].includes(parsed.protocol)) throw new Error("Protocole non autorisé");
      editor.chain().focus().setLink({ href: parsed.href }).run();
      toast.success("Lien sécurisé inséré");
    } catch { toast.error("Adresse invalide. Utilisez une adresse HTTPS, HTTP, e-mail ou téléphone."); }
  };

  // Table des matières : un titre « TABLE DES MATIÈRES » suivi d'un paragraphe mis à jour automatiquement
  const handleInsertTOC = () => {
    const maxLevel = Math.max(1, Math.min(6, Number(tocMaxLevel) || 6));
    if (!tocLines(editor, maxLevel).length) { toast.info(`Aucun titre jusqu’au niveau ${maxLevel}. Appliquez les styles Titre 1 à Titre ${maxLevel} dans Paragraphe.`); return; }
    const titleLevel = Math.max(2, Math.min(4, Number(tocTitleLevel) || 3));
    const inserted = editor.chain().focus().insertContent(`<h${titleLevel} style="text-align:center">${TOC_TITLE}</h${titleLevel}><p>…</p>`).run();
    if (!inserted) { toast.error("Impossible d’insérer la table des matières ici."); return; }
    refreshToc(editor, true, maxLevel);
    toast.success("Table des matières insérée — actualisation automatique activée.");
    setTocSettingsOpen(false);
  };
  const activateCropMode = () => {
    if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image dans le document."); return; }
    const control = editor.view.dom.querySelector<HTMLButtonElement>(".writer-image-node.is-selected .writer-image-node-toolbar button[title='Activer ou quitter le mode de rognage']");
    if (!control) { toast.error("Les poignées de rognage ne sont pas disponibles pour cette image."); return; }
    control.click();
  };
  const cropImage = () => {
    if (!editor.isActive("image")) {
      toast.info("Sélectionnez d’abord une image dans le document.");
      return;
    }
    const current = String(editor.getAttributes("image")["writerCrop"] || "0,0,0,0").split(",").map(Number);
    const [top = 0, right = 0, bottom = 0, left = 0] = current;
    setCropDraft({ top: String(top), right: String(right), bottom: String(bottom), left: String(left) });
    setCropDialogOpen(true);
  };
  const applyManualCrop = () => {
    const values = [cropDraft.top, cropDraft.right, cropDraft.bottom, cropDraft.left].map(value => value.trim() === "" ? Number.NaN : Number(value));
    if (values.some(value => !Number.isFinite(value) || value < 0 || value > 90) || values[0]! + values[2]! > 90 || values[1]! + values[3]! > 90) {
      toast.error("Saisissez quatre valeurs entre 0 et 90 ; la somme haut/bas et gauche/droite ne doit pas dépasser 90.");
      return;
    }
    updateSelectedImage({ writerCrop: values.join(",") }, "Rognage de l’image appliqué.");
    setCropDialogOpen(false);
  };

  const applyPageTemplate = (template: string) => {
    const presets: Record<string, Partial<PageSettings>> = {
      standard: { format: "A4", orientation: "Portrait", margin: "Normales", columns: 1, pageNumbers: true, pageNumberAlign: "right", pageNumberFormat: "arabic", headerDistance: "1.25cm", footerDistance: "1.25cm", lineSpacing: "1.5" },
      report: { format: "A4", orientation: "Portrait", margin: "Normales", columns: 1, pageNumbers: true, pageNumberAlign: "right", pageNumberFormat: "arabic", differentFirstPage: true, headerDistance: "1.5cm", footerDistance: "1.5cm", lineSpacing: "1.5" },
      thesis: { format: "A4", orientation: "Portrait", margin: "Larges", columns: 1, pageNumbers: true, pageNumberAlign: "center", pageNumberFormat: "arabic", differentFirstPage: true, headerDistance: "1.5cm", footerDistance: "1.5cm", lineSpacing: "1.5" },
      letter: { format: "A4", orientation: "Portrait", margin: "Normales", columns: 1, pageNumbers: false, differentFirstPage: false, headerDistance: "1cm", footerDistance: "1cm", lineSpacing: "1.15" },
      landscape: { format: "A4", orientation: "Paysage", margin: "Normales", columns: 1, pageNumbers: true, pageNumberAlign: "right", pageNumberFormat: "arabic", headerDistance: "1.25cm", footerDistance: "1.25cm" },
      booklet: { format: "A5", orientation: "Portrait", margin: "Étroites", columns: 1, pageNumbers: true, pageNumberAlign: "center", pageNumberFormat: "arabic", headerDistance: "1cm", footerDistance: "1cm" },
    };
    const preset = presets[template];
    if (!preset) return;
    setSettings(current => ({ ...current, ...preset, ...(preset.margin ? { pageInsets: null } : {}) }));
    toast.success("Modèle de page appliqué. Votre texte est conservé.");
  };

  // Recherche, navigation et remplacement
  const handleFindNavigate = (direction: -1 | 1) => {
    const matches = findTextMatches(editor, findText);
    if (!matches.length) { toast.info("Aucune occurrence trouvée"); return; }
    const current = Math.min(activeFindIndex, matches.length - 1);
    const next = (current + direction + matches.length) % matches.length;
    const match = matches[next];
    if (!match) return;
    setActiveFindIndex(next);
    editor.chain().focus().setTextSelection(match).scrollIntoView().run();
  };

  const handleFindReplace = () => {
    if (!findText) return;
    const n = replaceAllText(editor, findText, replaceText);
    if (!n) { toast.error("Texte introuvable"); return; }
    toast.success(`${n} remplacement(s) effectué(s)`);
  };

  const documentImages: Array<{ node: import("@tiptap/pm/model").Node; pos: number; label: string }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image") {
      const index = documentImages.length + 1;
      const description = String(node.attrs["alt"] || node.attrs["title"] || "").replace(/[\r\n]+/g, " ").trim();
      documentImages.push({ node, pos, label: description ? `Image ${index} — ${description.slice(0, 48)}` : `Image ${index}` });
    }
  });
  const selectedImagePosition = editor.state.selection instanceof NodeSelection ? String(editor.state.selection.from) : "";
  const tableActive = editor.isActive("table");
  const menus: Array<[string, any]> = [["Accueil", Type], ["Paragraphe", Pilcrow], ["Insérer", Plus], ["Mise en page", Layout], ...(tableActive ? [["Tableau", TableIcon] as [string, any]] : []), ["Image", ImageIcon], ["Références", BookOpen], ["Révision linguistique", BookOpen], ["Révision", CheckSquare], ["Écrire", Type], ["Afficher", Eye], ["Fichier", FileText]];
  const moreMenus: Array<[string, any]> = [];
  const curSize = () => parseFloat((editor.getAttributes("textStyle")["fontSize"] as string) || settings.fontSize || "11") || 11;
  const stepSize = (d: number) => { const v = Math.min(96, Math.max(6, curSize() + d)) + "pt"; setSettings((s) => ({ ...s, fontSize: v })); (editor.chain().focus() as any).setFontSize(v).run(); };
  const applyFontSizeDraft = () => {
    restoreFormatSelection();
    const size = Number(fontSizeDraft);
    if (!Number.isFinite(size) || size < 6 || size > 96) { toast.error("La taille doit être comprise entre 6 et 96 points."); setFontSizeDraft(String(curSize())); return; }
    const value = size + "pt";
    setSettings(current => ({ ...current, fontSize: value }));
    editor.chain().focus().setFontSize(value).run();
  };
  const insertOnlineImage = () => {
    const value = window.prompt("Adresse HTTPS de l’image à insérer :");
    if (!value) return;
    let url: URL;
    try { url = new URL(value.trim()); } catch { toast.error("Adresse d’image invalide."); return; }
    if (!["http:", "https:"].includes(url.protocol)) { toast.error("Seules les adresses HTTP ou HTTPS sont acceptées."); return; }
    const inserted = editor.chain().focus().insertContent({ type: "image", attrs: { src: url.toString(), alt: "Image en ligne" } }).run();
    inserted ? toast.success("Image en ligne insérée.") : toast.error("Insertion de l’image impossible.");
  };
  const insertWriterIcon = () => {
    const value = window.prompt("Choisissez une icône : ★ ✓ ⚙ 📌 📊 🔍 🏠 📚 ✉ 📅 ❤️ ⚠", "★");
    if (!value) return;
    const allowed = ["★","✓","⚙","📌","📊","🔍","🏠","📚","✉","📅","❤️","⚠","●","◆","■","▲","☀","☂"];
    if (!allowed.includes(value.trim())) { toast.info("Choisissez un symbole proposé dans la liste."); return; }
    editor.chain().focus().insertContent(value.trim()).run();
    toast.success("Icône insérée.");
  };
  const insertSmartArtProcess = () => {
    const labels = ["Début", "→", "Étape", "→", "Fin"];
    const cells = labels.map((label, index) => ({
      type: "tableCell",
      attrs: { backgroundColor: index % 2 === 0 ? "#DBEAFE" : "#FFFFFF" },
      content: [{ type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: label }] }],
    }));
    const inserted = editor.chain().focus().insertContent({ type: "table", content: [{ type: "tableRow", content: cells }] }).run();
    inserted ? toast.success("Diagramme de processus éditable inséré.") : toast.error("Insertion du diagramme impossible.");
  };
  const captureScreen = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) { toast.info("La capture d’écran système n’est pas disponible sur ce navigateur mobile."); return; }
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement("video");
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context || !canvas.width || !canvas.height) throw new Error("Capture vidéo vide");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/png");
      stream.getTracks().forEach(track => track.stop());
      stream = undefined;
      const inserted = editor.chain().focus().insertContent({ type: "image", attrs: { src, alt: "Capture d’écran" } }).run();
      inserted ? toast.success("Capture d’écran insérée.") : toast.error("Insertion de la capture impossible.");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      toast.info("Capture annulée ou refusée par le navigateur.");
    }
  };
  const insertCoverPage = () => {
    const inserted = editor.chain().focus().insertContent([
      { type: "heading", attrs: { level: 1, textAlign: "center" }, content: [{ type: "text", text: "TITRE DU DOCUMENT" }] },
      { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Sous-titre" }] },
      { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Nom de l’auteur" }] },
      { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Date" }] },
      { type: "pageBreak" },
      { type: "paragraph" },
    ]).run();
    inserted ? toast.success("Page de garde insérée. Remplacez les textes indicatifs.") : toast.error("Impossible d’insérer la page de garde ici.");
  };
  const insertBlankPage = () => {
    const inserted = editor.chain().focus().insertContent([
      { type: "pageBreak", attrs: { forceNextPage: true } },
      { type: "paragraph" },
    ]).run();
    inserted ? toast.success("Page vierge insérée. Le curseur est prêt sur cette page.") : toast.error("Impossible d’insérer une page ici.");
  };
  const insertSectionBreak = () => {
    // Le marqueur garde la géométrie de la section qui se termine.
    // Une modification ultérieure des réglages globaux ne doit pas réécrire
    // rétroactivement les dimensions de cette section lors de l'export Word.
    const sectionLayout = buildWriterSectionLayout(settings);
    const inserted = editor.chain().focus().insertContent([
      { type: "pageBreak", attrs: { sectionBreak: true, sectionLayout, forceNextPage: true } },
      { type: "paragraph" },
    ]).run();
    inserted ? toast.success("Saut de section inséré avec conservation de la mise en page actuelle.") : toast.error("Impossible d’insérer un saut de section ici.");
  };
  const duplicateCurrentPage = () => {
    let pageNode: import("@tiptap/pm/model").Node | null = null;
    let pagePosition = -1;
    for (let depth = editor.state.selection.$from.depth; depth > 0; depth -= 1) {
      const candidate = editor.state.selection.$from.node(depth);
      if (candidate.type.name === "writerPage") {
        pageNode = candidate;
        pagePosition = editor.state.selection.$from.before(depth);
        break;
      }
    }
    if (!pageNode || pagePosition < 0) { toast.info("Placez le curseur dans la page à dupliquer."); return; }
    const duplicate = pageNode.toJSON();
    duplicate.attrs = { ...(duplicate.attrs || {}), pageId: `writer-page-copy-${Date.now()}` };
    const inserted = editor.chain().focus().insertContentAt(pagePosition + pageNode.nodeSize, duplicate).run();
    inserted ? toast.success("Page dupliquée avec son contenu et ses réglages.") : toast.error("Impossible de dupliquer cette page.");
  };
  const askTable = () => setTableDialogOpen(true);
  const convertSelectionToTable = () => {
    const selection = editor.state.selection;
    if (selection.empty) { toast.info("Sélectionnez d’abord un texte séparé par des tabulations, des points-virgules ou des virgules."); return false; }
    const raw = editor.state.doc.textBetween(selection.from, selection.to, "\n").trim();
    const delimiter = raw.includes("\t") ? "\t" : raw.includes(";") ? ";" : ",";
    const rows = raw.split(/\r?\n/).filter(line => line.trim()).map(line => line.split(delimiter).map(value => value.trim()));
    if (!rows.length || !rows.some(row => row.length > 1)) { toast.info("Aucun séparateur de colonnes détecté dans la sélection."); return false; }
    const columnCount = Math.max(...rows.map(row => row.length));
    const content = rows.map((row, rowIndex) => ({
      type: "tableRow",
      content: Array.from({ length: columnCount }, (_, columnIndex) => ({
        type: rowIndex === 0 ? "tableHeader" : "tableCell",
        content: [{ type: "paragraph", content: row[columnIndex] ? [{ type: "text", text: row[columnIndex] }] : [] }],
      })),
    }));
    const inserted = editor.chain().focus().insertContent({ type: "table", content }).run();
    if (inserted) toast.success("Texte converti en tableau éditable.");
    else toast.error("Conversion impossible à cet emplacement.");
    return inserted;
  };
  const insertConfiguredTable = () => {
    const r = Number(tableRows), c = Number(tableCols);
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 1 || c < 1 || r > 50 || c > 20) {
      toast.error("Dimensions invalides : 1 à 50 lignes et 1 à 20 colonnes.");
      return;
    }
    const inserted = editor.chain().focus().insertTable({ rows: r, cols: c, withHeaderRow: true }).run();
    if (!inserted) { toast.error("Insertion impossible. Placez le curseur dans le document puis réessayez."); return; }
    setTableDialogOpen(false);
    toast.success(`Tableau de ${r} lignes et ${c} colonnes inséré.`);
  };
  const insertTablePreset = (rows: number, cols: number) => {
    setTableRows(String(rows)); setTableCols(String(cols));
    const inserted = editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    if (!inserted) { toast.error("Insertion impossible à cet emplacement."); return; }
    setTableDialogOpen(false);
    toast.success(`Modèle ${rows} × ${cols} inséré.`);
  };
  const updateSelectedImage = (attrs: Record<string, unknown>, message: string) => {
    if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image dans la page."); return; }
    const selectedPos = editor.state.selection.from;
    const selectedNode = editor.state.doc.nodeAt(selectedPos);
    const groupId = String(editor.getAttributes("image")["writerGroupId"] || "");
    if (groupId && selectedNode?.type.name === "image" && selectedNode.attrs["writerGroupId"] === groupId) {
      // Le groupe partage les réglages visuels, jamais la source ni l’identité de chaque photo.
      const sharedAttrs = { ...attrs };
      delete sharedAttrs["src"];
      delete sharedAttrs["writerOriginalSrc"];
      delete sharedAttrs["alt"];
      delete sharedAttrs["title"];
      delete sharedAttrs["writerGroupId"];
      let transaction = editor.state.tr;
      let count = 0;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "image" && node.attrs["writerGroupId"] === groupId) {
          transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, ...(pos === selectedPos ? attrs : sharedAttrs) });
          count += 1;
        }
      });
      if (count) { editor.view.dispatch(transaction); toast.success(message + " Groupe synchronisé (" + count + " images), sources conservées séparément."); return; }
    }
    const ok = editor.chain().focus().updateAttributes("image", attrs).run();
    ok ? toast.success(message) : toast.error("Modification de l’image impossible.");
  };
  const getSelectedImageNaturalSize = (): { width: number; height: number } | null => {
    if (!editor.isActive("image")) return null;
    const attrs = editor.getAttributes("image");
    const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node.is-selected .writer-image-node-image");
    const width = image?.naturalWidth || Number(attrs["width"]) || 0;
    const height = image?.naturalHeight || Number(attrs["height"]) || 0;
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
      ? { width, height }
      : null;
  };

  const openImageSelection = (mode: "group" | "distribute", title: string) => {
    let count = 0;
    editor.state.doc.descendants(node => { if (node.type.name === "image") count += 1; });
    if (count < 2) { toast.info("Le document doit contenir au moins deux images."); return; }
    setImageSelectionDraft(Array.from({ length: count }, (_, index) => String(index + 1)).join(","));
    setImageSelectionDialog({ mode, title, count });
  };

  const applyImageSelection = () => {
    if (!imageSelectionDialog) return;
    const tokens = imageSelectionDraft.split(/[,;\\s]+/).filter(Boolean);
    const indexes = Array.from(new Set(tokens.map(value => Number(value) - 1)));
    if (indexes.length < 2 || indexes.some(index => !Number.isInteger(index) || index < 0 || index >= imageSelectionDialog.count)) {
      toast.error(`Sélection invalide. Choisissez au moins deux numéros entre 1 et ${imageSelectionDialog.count}.`);
      return;
    }
    const images: Array<{ node: import("@tiptap/pm/model").Node; pos: number }> = [];
    editor.state.doc.descendants((node, pos) => { if (node.type.name === "image") images.push({ node, pos }); });
    if (images.length !== imageSelectionDialog.count) {
      setImageSelectionDialog(null);
      toast.error("Le document a changé. Ouvrez de nouveau la sélection des images.");
      return;
    }
    const selected = indexes.map(index => images[index]!);
    const mode = imageSelectionDialog.mode;
    setImageSelectionDialog(null);

    if (mode === "group") {
      const groupId = `writer-group-${Date.now()}`;
      let transaction = editor.state.tr;
      selected.forEach(({ node, pos }) => { transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, writerGroupId: groupId }); });
      editor.view.dispatch(transaction);
      toast.success(`${selected.length} images liées : les réglages visuels seront synchronisés, sans fusionner les photos.`);
      return;
    }

    const measured = selected.map(({ node, pos }) => {
      const dom = editor.view.nodeDOM(pos);
      const page = dom instanceof HTMLElement ? dom.closest<HTMLElement>(".writer-page-node-content") : null;
      return { node, pos, dom: dom instanceof HTMLElement ? dom : null, page, rect: dom instanceof HTMLElement ? dom.getBoundingClientRect() : null };
    });
    if (measured.some(item => !item.dom || !item.page || !item.rect)) {
      toast.error("Certaines images ne sont pas mesurables sur la feuille.");
      return;
    }
    const page = measured[0]!.page!;
    if (measured.some(item => item.page !== page)) {
      toast.info("Pour une distribution exacte, sélectionnez des images situées sur la même page.");
      return;
    }
    const items = measured.sort((a, b) => a.rect!.left - b.rect!.left);
    const pageRect = page.getBoundingClientRect();
    const totalWidth = items.reduce((sum, item) => sum + item.rect!.width, 0);
    const available = pageRect.width - totalWidth;
    if (available < 0) {
      toast.error("Les images sont trop larges pour être distribuées sur cette page.");
      return;
    }
    const gap = available / (items.length + 1);
    const screenScale = page.clientWidth > 0 ? pageRect.width / page.clientWidth : 1;
    let cursor = pageRect.left + gap;
    let transaction = editor.state.tr;
    items.forEach(item => {
      const currentOffset = Number(item.node.attrs["writerOffsetX"]) || 0;
      const delta = (cursor - item.rect!.left) / (screenScale || 1);
      transaction = transaction.setNodeMarkup(item.pos, undefined, { ...item.node.attrs, writerOffsetX: Math.round(currentOffset + delta) });
      cursor += item.rect!.width + gap;
    });
    editor.view.dispatch(transaction);
    toast.success(`${items.length} images réparties régulièrement sur la page.`);
  };

  const groupImages = () => openImageSelection("group", "Lier les retouches de plusieurs images");
  const distributeImages = () => openImageSelection("distribute", "Distribuer horizontalement");
  const ungroupImages = () => {
    if (!editor.isActive("image")) { toast.info("Sélectionnez une image du groupe."); return; }
    const groupId = String(editor.getAttributes("image")["writerGroupId"] || "");
    if (!groupId) { toast.info("Cette image n’appartient à aucun groupe."); return; }
    let transaction = editor.state.tr;
    let count = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs["writerGroupId"] === groupId) {
        transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, writerGroupId: "" });
        count += 1;
      }
    });
    editor.view.dispatch(transaction);
    toast.success(`${count} images séparées du groupe.`);
  };

  const imageRange = (icon: React.ReactNode, label: string, attribute: string, min: number, max: number, step: number, unit: string, fallback: number) => {
    const attrs = editor.getAttributes("image");
    const rawValue = Number(attrs[attribute] ?? fallback);
    const value = Number.isFinite(rawValue) ? Math.max(min, Math.min(max, rawValue)) : fallback;
    const disabled = !editor.isActive("image") || (attribute === "writerCornerRadius" && ["circle", "oval"].includes(String(attrs["writerShape"] || "original")));
    const applyValue = (nextValue: number) => {
      if (!editor.isActive("image") || !Number.isFinite(nextValue) || nextValue < min || nextValue > max) return;
      const groupId = String(editor.getAttributes("image")["writerGroupId"] || "");
      if (groupId) {
        let transaction = editor.state.tr;
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === "image" && node.attrs["writerGroupId"] === groupId) {
            transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, [attribute]: nextValue });
          }
        });
        editor.view.dispatch(transaction);
      } else editor.chain().focus().updateAttributes("image", { [attribute]: nextValue }).run();
    };
    return <label className="writer-range-control" title={`${label} : ${min} à ${max}${unit}`}>
      {icon}<span>{label}</span><output>{value}{unit}</output>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} onChange={event => applyValue(Number(event.target.value))} />
      <input className="writer-image-value-input" type="number" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={`Valeur précise : ${label}`} onChange={event => { const next = event.target.valueAsNumber; if (Number.isFinite(next)) applyValue(next); }} />
    </label>;
  };
  const processSelectedImage = async (mode: "mosaic" | "mosaicRegion" | "background" | "erase" | "sharpen") => {
    if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
    const attrs = editor.getAttributes("image");
    const selectedImageSrc = String(attrs["src"] || "");
    const source = selectedImageSrc || String(attrs["writerOriginalSrc"] || "");
    if (!source) { toast.error("Source de l’image introuvable."); return; }
    const image = new window.Image();
    image.crossOrigin = "anonymous";
    const loaded = new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("Image inaccessible au traitement local. Importez-la dans le document.")); });
    image.src = source;
    try {
      await loaded;
      const width = image.naturalWidth, height = image.naturalHeight;
      if (!width || !height || width * height > 12000000) throw new Error("Image trop grande pour le traitement mobile (maximum 12 mégapixels).");
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas indisponible.");
      context.drawImage(image, 0, 0);
      if (mode === "mosaic" || mode === "mosaicRegion") {
        const blockRaw = window.prompt("Taille des pixels mosaïque (4 à 40 px) :", "12");
        if (blockRaw === null) return;
        const block = Number(blockRaw);
        if (!Number.isFinite(block) || block < 4 || block > 40) { toast.error("Choisissez une taille entre 4 et 40 px."); return; }
        let x = 0, y = 0, regionWidth = width, regionHeight = height;
        if (mode === "mosaicRegion") {
          const raw = window.prompt("Zone à pixeliser en pourcentages : x, y, largeur, hauteur (ex. 25,25,20,20)", "25,25,20,20");
          if (raw === null) return;
          const values = raw.split(",").map(Number);
          if (values.length !== 4 || values.some(v => !Number.isFinite(v) || v < 0 || v > 100) || values[0]! + values[2]! > 100 || values[1]! + values[3]! > 100 || values[2]! <= 0 || values[3]! <= 0) { toast.error("Zone invalide. Saisissez x, y, largeur et hauteur entre 0 et 100 %."); return; }
          x = Math.round(width * values[0]! / 100); y = Math.round(height * values[1]! / 100);
          regionWidth = Math.max(1, Math.round(width * values[2]! / 100)); regionHeight = Math.max(1, Math.round(height * values[3]! / 100));
        }
        const tiny = document.createElement("canvas");
        tiny.width = Math.max(1, Math.ceil(regionWidth / block)); tiny.height = Math.max(1, Math.ceil(regionHeight / block));
        const tinyContext = tiny.getContext("2d");
        if (!tinyContext) throw new Error("Préparation de la mosaïque impossible.");
        tinyContext.drawImage(image, x, y, regionWidth, regionHeight, 0, 0, tiny.width, tiny.height);
        context.clearRect(x, y, regionWidth, regionHeight);
        context.imageSmoothingEnabled = false;
        context.drawImage(tiny, 0, 0, tiny.width, tiny.height, x, y, regionWidth, regionHeight);
        tiny.width = 1; tiny.height = 1;
      } else if (mode === "sharpen") {
        const raw = window.prompt("Intensité de netteté (0,5 à 2) :", "1");
        if (raw === null) return;
        const strength = Number(raw);
        if (!Number.isFinite(strength) || strength < 0.5 || strength > 2) { toast.error("Intensité invalide (0,5 à 2)."); return; }
        const pixels = context.getImageData(0, 0, width, height);
        const sourcePixels = new Uint8ClampedArray(pixels.data);
        const data = pixels.data;
        const center = 1 + 4 * strength;
        for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
          const i = (y * width + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const value = sourcePixels[i + channel]! * center
              - strength * (sourcePixels[i - 4 + channel]! + sourcePixels[i + 4 + channel]! + sourcePixels[i - width * 4 + channel]! + sourcePixels[i + width * 4 + channel]!);
            data[i + channel] = Math.max(0, Math.min(255, value));
          }
        }
        context.putImageData(pixels, 0, 0);
      } else if (mode === "erase") {
        const raw = window.prompt("Zone à effacer en pourcentages : x, y, largeur, hauteur (ex. 25,25,20,20)", "25,25,20,20");
        if (raw === null) return;
        const values = raw.split(",").map(Number);
        if (values.length !== 4 || values.some(v => !Number.isFinite(v) || v < 0 || v > 100) || values[0]! + values[2]! > 100 || values[1]! + values[3]! > 100 || values[2]! <= 0 || values[3]! <= 0) { toast.error("Zone invalide. Saisissez x, y, largeur et hauteur entre 0 et 100 %."); return; }
        context.clearRect(width * values[0]! / 100, height * values[1]! / 100, width * values[2]! / 100, height * values[3]! / 100);
      } else {
        const raw = window.prompt("Tolérance de suppression du fond uni (10 à 120) :", "42");
        if (raw === null) return;
        const tolerance = Number(raw);
        if (!Number.isFinite(tolerance) || tolerance < 10 || tolerance > 120) { toast.error("Tolérance invalide (10 à 120)."); return; }
        const pixels = context.getImageData(0, 0, width, height);
        const data = pixels.data;
        const bg = estimateWriterBackgroundColor(data, width, height);
        if (!bg) throw new Error("Impossible d’estimer la couleur du fond à partir des bords de l’image.");
        for (let i=0;i<data.length;i+=4) {
          const distance = Math.hypot(data[i]!-bg[0]!,data[i+1]!-bg[1]!,data[i+2]!-bg[2]!);
          if (distance <= tolerance) data[i+3] = 0;
          else if (distance < tolerance + 35) data[i+3] = Math.round(data[i+3]! * (distance - tolerance) / 35);
        }
        context.putImageData(pixels,0,0);
      }
      const output = canvas.toDataURL("image/png");
      canvas.width = 1; canvas.height = 1;
      // Le traitement est asynchrone : ne jamais appliquer le résultat à une
      // autre photo si l’utilisateur a changé la sélection entre-temps.
      if (!editor.isActive("image") || String(editor.getAttributes("image")["src"] || "") !== selectedImageSrc) {
        toast.info("La sélection a changé pendant le traitement. Le résultat n’a pas été appliqué à une autre image.");
        return;
      }
      updateSelectedImage({ src: output, writerOriginalSrc: String(attrs["writerOriginalSrc"] || attrs["src"]) }, mode === "mosaic" ? "Mosaïque appliquée localement." : mode === "mosaicRegion" ? "Masquage mosaïque appliqué sur la zone choisie." : mode === "background" ? "Suppression du fond uni effectuée localement." : mode === "erase" ? "Zone effacée localement." : "Netteté renforcée localement.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Traitement local impossible.");
    }
  };
  const runTableAction = (label: string, action: () => boolean, needsTable = true) => {
    if (needsTable && !editor.isActive("table")) { toast.info("Placez d’abord le curseur dans un tableau."); return; }
    if (action()) toast.success(label);
    else toast.info("Action non disponible pour cette sélection.");
  };

  return (
    <div className="no-print border-b border-border bg-card/95 backdrop-blur-sm select-none">
      <input type="file" ref={openWithInput} accept={WRITER_IMPORT_ACCEPT} className="hidden" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        queueDocumentFile(file);
        navigate({ to: "/lecteur/$id", params: { id: "local" } });
      }} />
      <input type="file" ref={objectInput} accept={WRITER_IMPORT_ACCEPT} multiple className="hidden" onChange={async e => {
        const files = Array.from(e.target.files || []); e.target.value = "";
        if (!files.length) return;
        let insertedCount = 0;
        const failures: string[] = [];
        const importedParts: string[] = [];
        for (const file of files) {
          try {
            const result = await importDocumentFile(file);
            if (!result.html.trim()) throw new Error("Le fichier ne contient aucun contenu importable.");
            const hasStructuralPages = /<section\b[^>]*data-writer-page/i.test(result.html);
            const imported = new DOMParser().parseFromString(hasStructuralPages ? result.html : `<section data-writer-page="">${result.html}</section>`, "text/html");
            if (result.layout) imported.body.querySelectorAll("section[data-writer-page]").forEach(page => {
              if (!page.hasAttribute("data-page-settings")) page.setAttribute("data-page-settings", JSON.stringify(result.layout));
            });
            importedParts.push(imported.body.innerHTML);
            insertedCount += 1;
          } catch (error) {
            failures.push(`${file.name} : ${error instanceof Error ? error.message : "import impossible"}`);
          }
        }
        // Une seule transaction garantit l'ordre de sélection des fichiers et
        // évite que les insertions successives déplacent le curseur de façon
        // différente selon le type de bloc (tableau, image, liste ou texte).
        if (importedParts.length) {
          const combinedHtml = importedParts.join("");
          const inserted = Boolean(editor) && insertWriterPagesAtSelection(editor, combinedHtml);
          if (!inserted) {
            failures.unshift("Les fichiers ont été lus, mais leur insertion dans le document a été refusée.");
            insertedCount = 0;
          }
        }
        if (insertedCount) toast.success(`${insertedCount} fichier(s) importé(s) dans le document.`);
        if (failures.length) toast.error(failures.slice(0, 3).join(" · "));
      }} />
      <input type="file" ref={scanInput} accept="image/*" className="hidden" onChange={e => { void scanFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input type="file" ref={fileInputRef} onChange={handleImageUpload} accept="image/*" className="hidden" />
      <input type="file" ref={cameraInputRef} accept="image/*" capture="environment" tabIndex={-1} className="fixed left-0 top-0 h-px w-px opacity-0" onChange={handleImageUpload} />
      <input type="file" ref={replaceImageInputRef} accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file || !editor.isActive("image")) { toast.info("Sélectionnez une image à remplacer."); return; } if (!file.type.startsWith("image/") || file.size > 12 * 1024 * 1024) { toast.error("Fichier image invalide ou supérieur à 12 Mo."); return; } const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === "string") updateSelectedImage({ src: reader.result, writerOriginalSrc: "" }, "Image remplacée en conservant sa position."); else toast.error("Lecture de l’image impossible."); }; reader.onerror = () => toast.error("Lecture de l’image impossible."); reader.readAsDataURL(file); }} />

      {!hideTabs && (
        <>
      {/* Onglets principaux du Ruban WPS / Word */}
      <div className="writer-ribbon-tabs flex flex-nowrap items-center gap-0.5 px-1.5 pt-0.5 border-b border-border/60 overflow-x-auto scrollbar-none">
        {menus.map(([m, Icon]) => (
          <Button variant="ghost" key={m} type="button" onClick={() => { setActiveMenu(m); setTab(m); }} aria-pressed={activeMenu === m} aria-label={m} title={m}
            className={`writer-ribbon-tab shrink-0 flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${activeMenu === m ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"}`}>
            <Icon className="h-[18px] w-[18px]" /><span>{m}</span>
          </Button>
        ))}
        {moreMenus.map(([m, Icon]) => (
          <Button key={m} type="button" variant="ghost" size="sm" aria-pressed={activeMenu === m} aria-label={m} title={m} onClick={() => { setActiveMenu(m); setTab(m); }}
            className={`writer-ribbon-tab shrink-0 flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md ${activeMenu === m ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"}`}>
            <Icon className="h-[18px] w-[18px]" /><span className="hidden min-[420px]:inline">{m}</span>
          </Button>
        ))}


      </div>
        </>
      )}
      {/* Boîte à outils horizontale défilable sans empilement désordonné */}
      <div onPointerDownCapture={captureFormatSelection} className={`writer-tool-panel ${["Accueil", "Insérer"].includes(activeMenu) ? "writer-tool-panel-primary" : ""} ${activeMenu === "Accueil" ? "writer-tool-panel-text" : ""} ${menuPresentation && activeMenu === "Accueil" ? "writer-menu-home-surface" : ""} ${activeMenu === "Paragraphe" ? "writer-paragraph-panel" : ""} ${activeMenu === "Tableau" ? "writer-tool-panel-table" : ""} ${activeMenu === "Image" ? "writer-tool-panel-image" : ""} ${activeMenu === "Formes" ? "writer-tool-panel-shapes" : ""}`} data-writer-surface={menuPresentation ? "menu" : "shortcut"}>
    
        {/* FICHIER : commandes réelles présentées en petites tuiles regroupées. */}
        {activeMenu === "Fichier" && (
          <div className="writer-file-tools" role="group" aria-label="Gestion du fichier">
            <section className="writer-file-group" aria-label="Ouvrir avec">
              <h4><FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />Ouvrir avec</h4>
              <div className="writer-file-grid writer-file-grid-one">
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => openWithInput.current?.click()} title="Lire le fichier avec le lecteur BERSA adapté à son format">
                  <FolderOpen className="writer-file-icon" aria-hidden="true" /><span>Choisir un fichier à lire</span>
                </Button>
              </div>
            </section>
            <section className="writer-file-group" aria-label="Importer">
              <h4><FilePlus className="h-3.5 w-3.5" aria-hidden="true" />Importer</h4>
              <div className="writer-file-grid writer-file-grid-one">
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => objectInput.current?.click()} title="Insérer le contenu du fichier dans le document actuellement ouvert">
                  <FilePlus className="writer-file-icon" aria-hidden="true" /><span>Insérer dans le document</span>
                </Button>
              </div>
            </section>
            <section className="writer-file-group" aria-label="Exporter">
              <h4><Download className="h-3.5 w-3.5" aria-hidden="true" />Exporter</h4>
              <div className="writer-file-grid">
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => exportDocument?.("docx")} title="Exporter Word (.docx)">
                  <FileText className="writer-file-icon" aria-hidden="true" /><span>Word (.docx)</span>
                </Button>
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => exportDocument?.("txt")} title="Exporter texte (.txt)">
                  <FileText className="writer-file-icon" aria-hidden="true" /><span>Texte (.txt)</span>
                </Button>
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={exportPdf} title="Exporter PDF">
                  <Download className="writer-file-icon writer-file-icon-pdf" aria-hidden="true" /><span>PDF</span>
                </Button>
              </div>
            </section>
            <section className="writer-file-group" aria-label="Impression">
              <h4><Printer className="h-3.5 w-3.5" aria-hidden="true" />Sortie</h4>
              <div className="writer-file-grid writer-file-grid-one">
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => window.print()} title="Imprimer le document">
                  <Printer className="writer-file-icon" aria-hidden="true" /><span>Imprimer</span>
                </Button>
              </div>
            </section>
            <section className="writer-file-group" aria-label="Versions">
              <h4><Save className="h-3.5 w-3.5" aria-hidden="true" />Versions</h4>
              <div className="writer-file-grid">
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={saveVersion} title="Enregistrer une version">
                  <Save className="writer-file-icon writer-file-icon-save" aria-hidden="true" /><span>Enregistrer</span>
                </Button>
                <Button type="button" variant="ghost" className="writer-file-tile" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={openVersions} title="Historique des versions">
                  <FolderOpen className="writer-file-icon" aria-hidden="true" /><span>Historique</span>
                </Button>
              </div>
              {cloudState && <p className="writer-file-status" role="status">{cloudState}</p>}
            </section>
          </div>
        )}

        {activeMenu === "Accueil" && <div className="writer-home-ribbon writer-home-ribbon-approved">
          <div className="writer-home-single-surface">
          {group("Format de police", <>
            <div className="writer-home-font-row">
              <label className="writer-home-select writer-home-font-select"><Type /><span>Police sélectionnée</span><select aria-label="Police sélectionnée" value={editor.getAttributes("textStyle")["fontFamily"] || settings.fontFamily || "Aptos"} onPointerDown={captureFormatSelection} onChange={e=>{restoreFormatSelection();setSettings(v=>({...v,fontFamily:e.target.value}));editor.chain().focus().setFontFamily(e.target.value).run();}}>{["Aptos","Arial","Calibri","Cambria","Dieudonné Djoma","Garamond","Georgia","Palatino Linotype","Times New Roman","Verdana","Courier New"].map(font=><option key={font} value={font==="Dieudonné Djoma"?"'Dieudonné Djoma', Georgia, serif":font}>{font}</option>)}</select></label>
              <div className="writer-home-size-row">
                {homeTile(<Minus />,"Réduire",()=>stepSize(-1))}
                <label className="writer-home-size-value"><span>Taille</span><input aria-label="Taille de police" type="number" min="6" max="96" step="1" value={fontSizeDraft} onChange={e=>setFontSizeDraft(e.target.value)} onPointerDown={captureFormatSelection} onBlur={applyFontSizeDraft} onKeyDown={e=>{if(e.key==="Enter"){applyFontSizeDraft();(e.target as HTMLInputElement).blur();}}}/></label>
                {homeTile(<Plus />,"Augmenter",()=>stepSize(1))}
              </div>
            </div>
            <div className="writer-home-command-grid">
              {homeTile(<Bold />,"Gras",()=>editor.chain().focus().toggleBold().run(),editor.isActive("bold"))}
              {homeTile(<Italic />,"Italique",()=>editor.chain().focus().toggleItalic().run(),editor.isActive("italic"))}
              {homeTile(<Underline />,"Souligner",()=>editor.chain().focus().toggleUnderline().run(),editor.isActive("underline"))}
              {homeTile(<Strikethrough />,"Barré",()=>editor.chain().focus().toggleStrike().run(),editor.isActive("strike"))}
              {homeTile(<Palette />,"Couleur",()=>{const color=window.prompt("Couleur du texte (#RRGGBB) :","#202020");if(color===null)return;if(!/^#[0-9a-fA-F]{6}$/.test(color)){toast.error("Saisissez une couleur au format #RRGGBB.");return;}const ok=editor.chain().focus().setColor(color).run();ok?toast.success("Couleur du texte appliquée."):toast.info("Sélectionnez du texte ou placez le curseur.");})}
              {homeTile(<Sparkles />,"Effets",openStyleEditor)}
              {homeTile(<Subscript />,"Indice",()=>editor.chain().focus().toggleSubscript().run(),editor.isActive("subscript"))}
              {homeTile(<Superscript />,"Exposant",()=>editor.chain().focus().toggleSuperscript().run(),editor.isActive("superscript"))}
            </div>
            <div className="writer-home-heading-gallery">
              <h5>Styles de titres</h5>
              <div className="writer-home-command-grid">
                {homeTile(<span className="writer-home-style-a writer-home-style-normal">A</span>,"Normal",()=>editor.chain().focus().setParagraph().run(),editor.isActive("paragraph"))}
                {homeTile(<span className="writer-home-style-a writer-home-style-1">A</span>,"Titre 1",()=>editor.chain().focus().toggleHeading({level:1}).run(),editor.isActive("heading",{level:1}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-2">A</span>,"Titre 2",()=>editor.chain().focus().toggleHeading({level:2}).run(),editor.isActive("heading",{level:2}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-3">A</span>,"Titre 3",()=>editor.chain().focus().toggleHeading({level:3}).run(),editor.isActive("heading",{level:3}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-4">A</span>,"Titre 4",()=>editor.chain().focus().toggleHeading({level:4}).run(),editor.isActive("heading",{level:4}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-5">A</span>,"Titre 5",()=>editor.chain().focus().toggleHeading({level:5}).run(),editor.isActive("heading",{level:5}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-6">A</span>,"Titre 6",()=>editor.chain().focus().toggleHeading({level:6}).run(),editor.isActive("heading",{level:6}))}
                {homeTile(<span className="writer-home-style-a writer-home-style-subtitle">A</span>,"Sous-titre",()=>editor.chain().focus().setParagraph().setMark("textStyle",{fontSize:"13pt",color:"#64748b"}).run())}
              </div>
            </div>
          </>)}
          {group("Surlignage", <div className="writer-home-command-grid">
            {homeTile(<Highlighter />,"Surligner",()=>editor.chain().focus().setHighlight({color:"#fff176"}).run(),editor.isActive("highlight"))}
            <label className="writer-home-color"><Palette /><span>Couleur de surlignage</span><input aria-label="Couleur de surlignage" type="color" value={String(editor.getAttributes("highlight")["color"] || "#fff176")} onChange={e=>editor.chain().focus().setHighlight({color:e.target.value}).run()}/></label>
            {homeTile(<Eraser />,"Effacer",()=>editor.chain().focus().unsetHighlight().run())}
          </div>)}
          {group("Paragraphe", <div className="writer-home-command-grid">
            {homeTile(<AlignLeft />,"Gauche",()=>editor.chain().focus().setTextAlign("left").run(),editor.isActive({textAlign:"left"}))}
            {homeTile(<AlignCenter />,"Centre",()=>editor.chain().focus().setTextAlign("center").run(),editor.isActive({textAlign:"center"}))}
            {homeTile(<AlignRight />,"Droite",()=>editor.chain().focus().setTextAlign("right").run(),editor.isActive({textAlign:"right"}))}
            {homeTile(<AlignJustify />,"Justifier",()=>editor.chain().focus().setTextAlign("justify").run(),editor.isActive({textAlign:"justify"}))}
            {homeTile(<IndentDecrease />,"Diminuer retrait",()=>changeIndent(editor,-1))}
            {homeTile(<IndentIncrease />,"Augmenter retrait",()=>changeIndent(editor,1))}
            <label className="writer-home-select"><AlignVerticalSpaceAround /><span>Interligne</span><select aria-label="Interligne" value={paragraphAttrs()["paragraphLine"] || settings.lineSpacing || "1.15"} onPointerDown={captureFormatSelection} onChange={e=>{restoreFormatSelection();setSettings(v=>({...v,lineSpacing:e.target.value}));applyWriterParagraphLayout({paragraphLine:e.target.value});}}>{["1","1.15","1.5","2","2.5","3"].map(v=><option key={v} value={v}>{v}</option>)}</select></label>
          </div>)}
          {group("Numérotation", <div className="writer-home-command-grid">
            {homeTile(<List />,"Puces",()=>editor.chain().focus().toggleBulletList().run(),editor.isActive("bulletList"))}
            {homeTile(<ListOrdered />,"Numéros",()=>toggleNumberedList(editor),editor.isActive("orderedList")&&!["a","i"].includes(String(editor.getAttributes("orderedList")["type"]||"1")))}
            {homeTile(<Layers />,"Liste multiniveau",()=>{const ok=cycleMultilevelListStyle(editor);ok?toast.success("Style de liste multiniveau appliqué."):toast.info("Placez le curseur dans une liste ou sélectionnez un paragraphe.");},editor.isActive("orderedList")&&["a","i"].includes(String(editor.getAttributes("orderedList")["type"]||"1")))}
            {homeTile(<IndentDecrease />,"Diminuer le niveau",()=>{if(!editor.isActive("listItem")){toast.info("Placez le curseur dans un élément de liste.");return;}const ok=changeIndent(editor,-1);ok?toast.success("Niveau de liste diminué."):toast.info("Aucun niveau inférieur à retirer.");},editor.isActive("listItem"))}
            {homeTile(<IndentIncrease />,"Augmenter le niveau",()=>{if(!editor.isActive("listItem")){toast.info("Placez le curseur dans un élément de liste.");return;}const ok=changeIndent(editor,1);ok?toast.success("Niveau de liste augmenté."):toast.info("Cet élément ne peut pas être imbriqué davantage.");},editor.isActive("listItem"))}
          </div>)}
          {group("Colonne", <div className="writer-home-command-grid writer-home-columns-grid">
            {[1,2,3].map(count=>homeTile(columnGlyph(count),count===1?"Une colonne":count===2?"Deux colonnes":"Trois colonnes",()=>setSettings(v=>({...v,columns:count})),(settings.columns||1)===count))}
            <label className="writer-home-select"><Columns /><span>Nombre de colonnes</span><input aria-label="Nombre de colonnes du papier" type="number" min="1" max="12" step="1" value={settings.columns||1} onChange={e=>{const value=Number(e.target.value);if(Number.isInteger(value)&&value>=1&&value<=12)setSettings(v=>({...v,columns:value}));}} /></label>
            <label className="writer-home-select"><AlignVerticalSpaceAround /><span>Espacement (px)</span><input aria-label="Espacement entre colonnes du papier" type="number" min="8" max="72" step="1" value={settings.columnGap??24} onChange={e=>{const gap=Number(e.target.value);if(Number.isFinite(gap)&&gap>=8&&gap<=72)setSettings(v=>({...v,columnGap:gap}));}} /></label>
            {homeTile(<Split />,"Séparateur",()=>setSettings(v=>({...v,columnSeparator:!v.columnSeparator})),!!settings.columnSeparator)}
          </div>)}
          </div>
        </div>}
        {activeMenu === "Paragraphe" && <div className="writer-home-tools writer-paragraph-tools">
          <div className="writer-paragraph-column writer-paragraph-column-left">
          {group("Alignement", <div className="writer-tool-line">
            {[[ "left", AlignLeft, "Aligner à gauche" ], [ "center", AlignCenter, "Centrer" ], [ "right", AlignRight, "Aligner à droite" ], [ "justify", AlignJustify, "Justifier" ]].map(([align, Icon, label]) => {
              const I = Icon as typeof AlignLeft;
              return <Button type="button" key={String(align)} size="sm" className="writer-paragraph-align-button" variant={editor.isActive({ textAlign: align }) ? "secondary" : "ghost"} aria-label={String(label)} aria-pressed={editor.isActive({ textAlign: align })} title={String(label)} onPointerDown={e => { captureFormatSelection(); e.preventDefault(); }} onMouseDown={e => e.preventDefault()} onClick={() => {
  restoreFormatSelection();
  const ok = editor.chain().focus().setTextAlign(String(align)).run();
  ok ? toast.success(String(label) + ".") : toast.info("Sélectionnez un paragraphe.");
}}><I /><span>{align === "left" ? "Gauche" : align === "center" ? "Centrer" : align === "right" ? "Droite" : "Justifier"}</span></Button>;
            })}
          </div>)}

          {group("Espacement", <>
            <label className="writer-select-row"><AlignVerticalSpaceAround /><span>Interligne</span><select aria-label="Interligne" value={paragraphAttrs()["paragraphLine"] || settings.lineSpacing || "1.5"} onChange={e => {
              setSettings(s => ({ ...s, lineSpacing: e.target.value }));
              const ok = applyWriterParagraphLayout({ paragraphLine: e.target.value });
              ok ? toast.success("Interligne appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }}>{["1", "1.15", "1.5", "1.6", "2", "2.5", "3"].map(v => <option key={v} value={String(Number(v))}>{v}</option>)}{String(paragraphAttrs()["paragraphLine"] || "").endsWith("pt") && <option value={String(paragraphAttrs()["paragraphLine"])}>Personnalisé · {String(paragraphAttrs()["paragraphLine"])}</option>}</select></label>
                        <label className="writer-select-row"><AlignVerticalSpaceAround /><span>Fixe (pt)</span><input className="writer-paragraph-number-input" aria-label="Hauteur fixe de l’interligne en points" type="number" min="6" max="120" step="0.5" placeholder="18" value={String(paragraphAttrs()["paragraphLine"] || "").endsWith("pt") ? String(Number.parseFloat(String(paragraphAttrs()["paragraphLine"]))) : ""} onChange={e => {
              if (!e.target.value) { applyWriterParagraphLayout({ paragraphLine: null }); return; }
              const value = Number(e.target.value); if (!Number.isFinite(value) || value < 6 || value > 120) return;
              const ok = applyWriterParagraphLayout({ paragraphLine: `${value}pt` });
              ok ? toast.success("Interligne fixe appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
          </>)}

          {group("Retraits", <>
            <div className="writer-tool-line">
              {iconOnly(<IndentIncrease />, () => {
                const ok = changeIndent(editor, 1);
                ok ? toast.success("Retrait gauche augmenté.") : toast.info("Placez le curseur dans un paragraphe.");
              }, false, "Augmenter le retrait gauche")}
              {iconOnly(<IndentDecrease />, () => {
                const ok = changeIndent(editor, -1);
                ok ? toast.success("Retrait gauche diminué.") : toast.info("Placez le curseur dans un paragraphe.");
              }, false, "Diminuer le retrait gauche")}
            </div>
                        <label className="writer-select-row"><IndentIncrease /><span>Gauche (cm)</span><input className="writer-paragraph-number-input" aria-label="Retrait gauche en centimètres" type="number" min="0" max="10" step="0.1" value={String(Math.round(Number(paragraphAttrs()["indent"] || 0) * 125) / 100)} onChange={e => {
              const value = Number(e.target.value); if (!Number.isFinite(value) || value < 0 || value > 10) return;
              const ok = applyWriterParagraphLayout({ indent: value / 1.25 });
              ok ? toast.success("Retrait gauche appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
                        <label className="writer-select-row"><IndentIncrease /><span>1re ligne (cm)</span><input className="writer-paragraph-number-input" aria-label="Retrait de première ligne en centimètres" type="number" min="-5" max="10" step="0.1" value={String(Number(paragraphAttrs()["firstLineIndent"] || 0))} onChange={e => {
              const value = Number(e.target.value); if (!Number.isFinite(value) || value < -5 || value > 10) return;
              const ok = applyWriterParagraphLayout({ firstLineIndent: value });
              ok ? toast.success("Retrait de première ligne appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
                        <label className="writer-select-row"><IndentDecrease /><span>Droit (cm)</span><input className="writer-paragraph-number-input" aria-label="Retrait droit en centimètres" type="number" min="0" max="10" step="0.1" value={String(Number(paragraphAttrs()["rightIndent"] || 0))} onChange={e => {
              const value = Number(e.target.value); if (!Number.isFinite(value) || value < 0 || value > 10) return;
              const ok = applyWriterParagraphLayout({ rightIndent: value });
              ok ? toast.success("Retrait droit appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
            {row(<RotateCcw />, "Réinitialiser les retraits", () => {
              const ok = applyWriterParagraphLayout({ indent: 0, firstLineIndent: 0, rightIndent: 0 });
              ok ? toast.success("Tous les retraits ont été réinitialisés.") : toast.info("Placez le curseur dans un paragraphe.");
            })}

            <div className="writer-paragraph-subheading">Nettoyage des espaces</div>
            {row(<Eraser />, "Supprimer les espaces vides avant et après", () => {
              const ok = applyWriterParagraphLayout({ paragraphBefore: "0pt", paragraphSpacing: "0pt" });
              ok ? toast.success("Espaces vides avant et après supprimés pour les paragraphes sélectionnés.") : toast.info("Sélectionnez un paragraphe à nettoyer.");
            })}
{row(<Eraser />, "Supprimer les espaces avant le retrait de première ligne", () => {
              const ok = removeLeadingParagraphWhitespace(editor);
              ok ? toast.success("Espaces initiaux supprimés. Le retrait de première ligne est conservé.") : toast.info("Aucun espace initial à supprimer dans ce paragraphe.");
            })}
            {row(<WrapText />, "Ajouter une ligne vide après ce paragraphe", () => {
              const ok = insertBlankParagraphAfter(editor);
              ok ? toast.success("Ligne vide ajoutée après le paragraphe.") : toast.info("Impossible d’ajouter une ligne vide à cet emplacement.");
            })}
            {row(<ListX />, "Supprimer les lignes vides du document", () => {
              const count = removeTopLevelBlankParagraphs(editor);
              count > 0 ? toast.success(`${count} ligne(s) vide(s) supprimée(s).`) : toast.info("Aucune ligne vide supprimable dans le document.");
            })}
                    </>)}

          {group("Tabulations", <>
            <label className="writer-select-row"><TextCursorInput /><span>Position (cm)</span><input className="writer-paragraph-number-input" aria-label="Position du taquet de tabulation en centimètres" type="number" min="0.5" max="15" step="0.1" placeholder="1.25" value={String(Number.parseFloat(String(paragraphAttrs()["paragraphTabSize"] || "")) || "")} onChange={e => {
              if (!e.target.value) { applyWriterParagraphLayout({ paragraphTabSize: null }); return; }
              const value = Number(e.target.value); if (!Number.isFinite(value) || value < 0.5 || value > 15) return;
              const ok = applyWriterParagraphLayout({ paragraphTabSize: `${value}cm` });
              ok ? toast.success("Position du taquet définie.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
            {row(<MoveHorizontal />, "Insérer une tabulation", () => {
              if (!editor.state.selection.empty) { toast.info("Placez le curseur à l’endroit où insérer la tabulation."); return; }
              if (!paragraphAttrs()["paragraphTabSize"]) applyWriterParagraphLayout({ paragraphTabSize: "1.25cm" });
              const ok = editor.chain().focus().insertContent("\t").run();
              ok ? toast.success("Tabulation insérée dans le paragraphe.") : toast.error("Impossible d’insérer la tabulation ici.");
            })}
            {row(<RotateCcw />, "Réinitialiser les tabulations", () => {
              const ok = applyWriterParagraphLayout({ paragraphTabSize: null });
              ok ? toast.success("Intervalle des tabulations réinitialisé.") : toast.info("Placez le curseur dans un paragraphe.");
            })}
          </>)}
          </div>
          <div className="writer-paragraph-column writer-paragraph-column-right">
{group("Direction du texte", <>
            <label className="writer-select-row"><AlignLeft /><span>Sens de lecture</span><select aria-label="Direction du texte du paragraphe" value={String(paragraphAttrs()["paragraphDirection"] || "auto")} onChange={e => {
              const ok = applyWriterParagraphLayout({ paragraphDirection: e.target.value });
              ok ? toast.success("Direction du texte appliquée.") : toast.info("Placez le curseur dans un paragraphe.");
            }}><option value="auto">Automatique</option><option value="ltr">Gauche à droite</option><option value="rtl">Droite à gauche</option></select></label>
          </>)}
          {group("Pagination et continuité", <>
            {row(<WrapText />, "Lignes solidaires : " + (paragraphAttrs()["keepTogether"] ? "activé" : "désactivé"), () => {
              const next = !paragraphAttrs()["keepTogether"];
              const ok = applyWriterParagraphLayout({ keepTogether: next });
              ok ? toast.success(next ? "Paragraphe conservé sur une même page." : "Conservation désactivée.") : toast.info("Placez le curseur dans un paragraphe.");
            }, Boolean(paragraphAttrs()["keepTogether"]))}
            {row(<Link2 />, "Lier au suivant : " + (paragraphAttrs()["keepWithNext"] ? "activé" : "désactivé"), () => {
              const blockType = editor.state.selection.$from.parent.type.name;
              const next = !editor.getAttributes(blockType)["keepWithNext"];
              const ok = applyWriterParagraphLayout({ keepWithNext: next });
              ok ? toast.success(next ? "Paragraphe lié au suivant." : "Liaison retirée.") : toast.info("Placez le curseur dans un paragraphe ou un titre.");
            }, Boolean(paragraphAttrs()["keepWithNext"]))}
            {row(<Rows3 />, "Veuves/orphelines : " + (paragraphAttrs()["widowControl"] === false ? "désactivé" : "activé"), () => {
              const next = paragraphAttrs()["widowControl"] === false;
              const ok = applyWriterParagraphLayout({ widowControl: next });
              ok ? toast.success(next ? "Contrôle veuves et orphelines activé." : "Contrôle veuves et orphelines désactivé.") : toast.info("Placez le curseur dans un paragraphe.");
            }, paragraphAttrs()["widowControl"] !== false)}
            {row(<ArrowDownToLine />, "Saut avant : " + (paragraphAttrs()["pageBreakBefore"] ? "activé" : "désactivé"), () => {
              const next = !paragraphAttrs()["pageBreakBefore"];
              const ok = applyWriterParagraphLayout({ pageBreakBefore: next });
              ok ? toast.success(next ? "Le paragraphe commencera sur une nouvelle page." : "Saut de page avant retiré.") : toast.info("Placez le curseur dans un paragraphe.");
            }, Boolean(paragraphAttrs()["pageBreakBefore"]))}
          </>)}
          {group("Listes et numérotation", <>
            <div className="writer-tool-line">
              {iconOnly(<ListX />, () => {
                if (!editor.isActive("listItem")) { toast.info("Placez le curseur dans une liste."); return; }
                const ok = editor.chain().focus().liftListItem("listItem").run();
                ok ? toast.success("Liste retirée.") : toast.error("Impossible de retirer cette liste.");
              }, false, "Retirer la liste")}
              {iconOnly(<List />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"), "Liste à puces")}
              {iconOnly(<ListOrdered />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"), "Liste numérotée")}
              {iconOnly(<IndentIncrease />, () => {
                if (!editor.isActive("listItem")) { toast.info("Placez le curseur dans un élément de liste."); return; }
                const ok = editor.chain().focus().sinkListItem("listItem").run();
                ok ? toast.success("Élément de liste imbriqué.") : toast.info("Impossible d’augmenter davantage ce niveau.");
              }, false, "Augmenter le niveau de liste")}
              {iconOnly(<IndentDecrease />, () => {
                if (!editor.isActive("listItem")) { toast.info("Placez le curseur dans un élément de liste."); return; }
                const ok = editor.chain().focus().liftListItem("listItem").run();
                ok ? toast.success("Élément de liste désimbriqué.") : toast.info("Impossible de diminuer davantage ce niveau.");
              }, false, "Diminuer le niveau de liste")}
            </div>
            {row(<ListOrdered />, "Recommencer la numérotation", () => {
              if (!editor.isActive("orderedList")) { toast.info("Placez le curseur dans une liste numérotée."); return; }
              const ok = editor.chain().focus().updateAttributes("orderedList", { start: 1 }).run();
              ok ? toast.success("Numérotation recommencée à 1.") : toast.error("Impossible de recommencer cette numérotation.");
            })}
            {row(<ListOrdered />, "Continuer la numérotation", () => {
              const previous = findPreviousSiblingOrderedList(editor);
              if (!previous) { toast.info("Aucune liste numérotée précédente au même niveau."); return; }
              const next = previous.start + previous.count;
              const ok = editor.chain().focus().updateAttributes("orderedList", { start: next }).run();
              ok ? toast.success(`Numérotation poursuivie à ${next}.`) : toast.error("Impossible de poursuivre cette numérotation.");
            })}
          </>)}

          {group("Bordures et fond", <>
            {row(<SquareDashed />, "Bordure : " + (paragraphAttrs()["paragraphBorder"] ? "activée" : "désactivée"), () => {
              const next = !paragraphAttrs()["paragraphBorder"];
              const ok = applyWriterParagraphLayout({ paragraphBorder: next });
              ok ? toast.success(next ? "Bordure ajoutée." : "Bordure retirée.") : toast.info("Placez le curseur dans un paragraphe.");
            }, Boolean(paragraphAttrs()["paragraphBorder"]))}
            <label className="writer-select-row"><SquareDashed /><span>Couleur de bordure</span><input aria-label="Couleur de bordure du paragraphe" type="color" value={String(paragraphAttrs()["paragraphBorderColor"] || "#808080")} onChange={e => {
              const ok = applyWriterParagraphLayout({ paragraphBorderColor: e.target.value, paragraphBorder: true });
              ok ? toast.success("Couleur de bordure appliquée.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
            <label className="writer-select-row"><SquareDashed /><span>Épaisseur</span><select aria-label="Épaisseur de bordure" value={String(paragraphAttrs()["paragraphBorderWidth"] || "1pt")} onChange={e => {
              const ok = applyWriterParagraphLayout({ paragraphBorderWidth: e.target.value, paragraphBorder: true });
              ok ? toast.success("Épaisseur appliquée.") : toast.info("Placez le curseur dans un paragraphe.");
            }}>{["0.5pt","1pt","1.5pt","2pt","3pt"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="writer-select-row"><SquareDashed /><span>Style</span><select aria-label="Style de bordure" value={String(paragraphAttrs()["paragraphBorderStyle"] || "solid")} onChange={e => {
              const ok = applyWriterParagraphLayout({ paragraphBorderStyle: e.target.value, paragraphBorder: true });
              ok ? toast.success("Style de bordure appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }}><option value="solid">Continue</option><option value="dashed">Tirets</option><option value="dotted">Pointillés</option><option value="double">Double</option></select></label>
            <label className="writer-select-row"><PaintBucket /><span>Couleur de fond</span><input aria-label="Couleur de fond du paragraphe" type="color" value={String(paragraphAttrs()["paragraphBackground"] || "#ffffff")} onChange={e => {
              const ok = applyWriterParagraphLayout({ paragraphBackground: e.target.value });
              ok ? toast.success("Fond du paragraphe appliqué.") : toast.info("Placez le curseur dans un paragraphe.");
            }} /></label>
            {row(<RotateCcw />, "Retirer la couleur de fond", () => {
              const ok = applyWriterParagraphLayout({ paragraphBackground: null });
              ok ? toast.success("Fond du paragraphe retiré.") : toast.info("Placez le curseur dans un paragraphe.");
            })}
          </>)}
          </div>
        </div>}


        {activeMenu === "Zone de texte" && <div className="writer-tool-panel flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Modifier la zone de texte sélectionnée">
          <strong className="text-xs">Zone de texte</strong>
          <label className="flex items-center gap-1 text-xs">Largeur <select aria-label="Largeur de la zone de texte" className="h-8 rounded border bg-background px-2" value={String(editor.getAttributes("writerTextBox")["width"] || "100%")} onChange={e => editor.chain().focus().updateAttributes("writerTextBox", { width: e.target.value }).run()}><option value="50%">50 %</option><option value="70%">70 %</option><option value="80%">80 %</option><option value="100%">100 %</option></select></label>
          <label className="flex items-center gap-1 text-xs">Bordure <input aria-label="Couleur de bordure de la zone de texte" type="color" value={String(editor.getAttributes("writerTextBox")["borderColor"] || "#64748b")} onChange={e => editor.chain().focus().updateAttributes("writerTextBox", { borderColor: e.target.value }).run()} /></label>
          <label className="flex items-center gap-1 text-xs">Fond <input aria-label="Couleur de fond de la zone de texte" type="color" value={String(editor.getAttributes("writerTextBox")["background"] || "#ffffff")} onChange={e => editor.chain().focus().updateAttributes("writerTextBox", { background: e.target.value }).run()} /></label>
          <Button type="button" size="sm" variant="outline" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => { const ok = editor.chain().focus().deleteNode("writerTextBox").run(); if (ok) toast.success("Zone de texte supprimée."); }}>Supprimer</Button>
        </div>}
        {activeMenu === "Insérer" && <div className="writer-insert-tools">
          {group("Objets et ressources", <><Button type="button" variant="ghost" className="writer-tool-row" disabled={scanning} onClick={() => scanInput.current?.click()}><ScanText /><span>{scanning ? "Lecture en cours…" : "Scanner un Texte"}</span></Button>{row(<FolderOpen />, "Ressources du document", attach)}</>)}

          {group("Liens et signets", <>{row(<Link2 />, "Lien", handleInsertLink)}{row(<BookmarkIcon />, "Insérer un signet", addBookmark)}</>)}
          {group("Graphiques", <>{row(<BarChart3 />, "Graphique en colonnes", insertSimpleChart)}</>)}
        </div>}
        {activeMenu === "Tableau" && (
          <div className="writer-table-tools">
            {showSubcategory("Insérer") && group("Insertion", <>{row(<Plus />, "Insérer un tableau / choisir une grille", askTable)}</>)}
            {showSubcategory("Convertir") && group("Conversion", <>{row(<ArrowLeftRight />, "Convertir le texte sélectionné en tableau", convertSelectionToTable)}</>)}
            {showSubcategory("Lignes") && group("Lignes", <>
              {row(<Plus />, "Ajouter une ligne au-dessus", () => runTableAction("Ligne ajoutée au-dessus.", () => (editor.chain().focus() as any).addRowBefore().run()))}
              {row(<Plus />, "Ajouter une ligne en dessous", () => runTableAction("Ligne ajoutée en dessous.", () => (editor.chain().focus() as any).addRowAfter().run()))}
              {row(<Trash2 />, "Supprimer la ligne", () => runTableAction("Ligne supprimée.", () => (editor.chain().focus() as any).deleteRow().run()))}
            </>)}
            {showSubcategory("Colonnes") && group("Colonnes", <>
              {row(<Plus />, "Ajouter une colonne à gauche", () => runTableAction("Colonne ajoutée à gauche.", () => (editor.chain().focus() as any).addColumnBefore().run()))}
              {row(<Plus />, "Ajouter une colonne à droite", () => runTableAction("Colonne ajoutée à droite.", () => (editor.chain().focus() as any).addColumnAfter().run()))}
              {row(<Trash2 />, "Supprimer la colonne", () => runTableAction("Colonne supprimée.", () => (editor.chain().focus() as any).deleteColumn().run()))}
            </>)}
            {showSubcategory("Styles") && group("Styles du tableau", <>
              {row(<Palette />, "Professionnel bleu", () => runTableAction("Style bleu appliqué au tableau.", () => applyWriterTableStyle(editor, "blue")))}
              {row(<Palette />, "Élégant vert", () => runTableAction("Style vert appliqué au tableau.", () => applyWriterTableStyle(editor, "green")))}
              {row(<Palette />, "Moderne violet", () => runTableAction("Style violet appliqué au tableau.", () => applyWriterTableStyle(editor, "violet")))}
              {row(<Palette />, "Épuré gris", () => runTableAction("Style gris appliqué au tableau.", () => applyWriterTableStyle(editor, "minimal")))}
            </>)}
            {showSubcategory("Fusionner") && group("Cellules", <>{row(<Combine />, "Fusionner les cellules", () => runTableAction("Cellules fusionnées.", () => editor.chain().focus().mergeCells().run()))}</>)}
            {showSubcategory("Fractionner") && group("Cellules", <>{row(<Split />, "Fractionner la cellule", () => runTableAction("Cellule fractionnée.", () => editor.chain().focus().splitCell().run()))}</>)}
            {showSubcategory("Lignes") && group("En-tête du tableau", <>{row(<TableIcon />, "Activer / retirer l’en-tête", () => runTableAction("En-tête du tableau modifié.", () => (editor.chain().focus() as any).toggleHeaderRow().run()))}</>)}
            {showSubcategory("Supprimer") && group("Suppression", <>{row(<Trash2 />, "Supprimer le tableau", () => runTableAction("Tableau supprimé.", () => editor.chain().focus().deleteTable().run()))}</>)}
            {showSubcategory("Bordures et couleurs") && group("Bordures et couleurs", <div className="writer-tool-line flex flex-wrap items-center gap-2">
              <label className="writer-color-control" title="Couleur de fond de la cellule"><Paintbrush /><input aria-label="Couleur de fond de la cellule" type="color" defaultValue="#fff2cc" onChange={event => runTableAction("Fond de cellule appliqué.", () => (editor.chain().focus() as any).setCellAttribute("backgroundColor", event.target.value).run())} /></label>
              {btn(<Eraser className="w-4 h-4" />, "Retirer le fond de la cellule", () => runTableAction("Fond de cellule retiré.", () => (editor.chain().focus() as any).setCellAttribute("backgroundColor", null).run()))}
              <label className="writer-color-control" title="Couleur des bordures du tableau"><SquareDashed /><input aria-label="Couleur des bordures du tableau" type="color" value={tableBorderColor} onChange={event => { setTableBorderColor(event.target.value); runTableAction("Couleur des bordures appliquée.", () => applyWriterTableBorders(editor, { color: event.target.value, width: Number(tableBorderWidth), style: tableBorderStyle })); }} /></label>
              <label className="flex items-center gap-1 text-xs">Épaisseur
                <select aria-label="Épaisseur des bordures du tableau" className="h-8 rounded border bg-background px-1" value={tableBorderWidth} onChange={event => { setTableBorderWidth(event.target.value); runTableAction("Épaisseur des bordures appliquée.", () => applyWriterTableBorders(editor, { color: tableBorderColor, width: Number(event.target.value), style: tableBorderStyle })); }}>
                  {["0.5","1","1.5","2","3","4","6","8"].map(value => <option key={value} value={value}>{value} px</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1 text-xs">Trait
                <select aria-label="Style des bordures du tableau" className="h-8 rounded border bg-background px-1" value={tableBorderStyle} onChange={event => { const value = event.target.value as typeof tableBorderStyle; setTableBorderStyle(value); runTableAction("Style des bordures appliqué.", () => applyWriterTableBorders(editor, { color: tableBorderColor, width: Number(tableBorderWidth), style: value })); }}>
                  <option value="solid">Continu</option><option value="dashed">Tirets</option><option value="dotted">Pointillés</option><option value="double">Double</option>
                </select>
              </label>
            </div>)}
            {showSubcategory("Alignement") && group("Alignement des cellules", <div className="writer-tool-line">
              {iconOnly(<AlignLeft />, () => runTableAction("Contenu aligné à gauche.", () => editor.chain().focus().setTextAlign("left").run()), editor.isActive({ textAlign: "left" }), "Aligner à gauche")}
              {iconOnly(<AlignCenter />, () => runTableAction("Contenu centré.", () => editor.chain().focus().setTextAlign("center").run()), editor.isActive({ textAlign: "center" }), "Centrer")}
              {iconOnly(<AlignRight />, () => runTableAction("Contenu aligné à droite.", () => editor.chain().focus().setTextAlign("right").run()), editor.isActive({ textAlign: "right" }), "Aligner à droite")}
              {iconOnly(<AlignJustify />, () => runTableAction("Contenu justifié.", () => editor.chain().focus().setTextAlign("justify").run()), editor.isActive({ textAlign: "justify" }), "Justifier")}
            </div>)}
          </div>
        )}
        {/* Commandes Image indépendantes, conservées dans leur ordre naturel. */}
        {activeMenu === "Image" && (
          <div className="writer-image-tools" role="toolbar" aria-label="Panneau Image BERSA Writer">

              {imageControl("Images", <label className="writer-select-row"><ImageIcon /><span>Sélectionner une image</span><select aria-label="Sélection indépendante d’une image" value={selectedImagePosition} onChange={event => {
                const position = Number(event.target.value);
                const target = editor.state.doc.nodeAt(position);
                if (!Number.isSafeInteger(position) || target?.type.name !== "image") return;
                editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)).scrollIntoView());
                editor.view.focus();
                setActiveMenu("Image");
                toast.success("Image sélectionnée indépendamment du texte.");
              }}><option value="">Choisir une image…</option>{documentImages.map(image => <option key={image.pos} value={image.pos}>{image.label}</option>)}</select></label>)}
              {row(<ImageIcon />, "Image depuis la galerie", () => fileInputRef.current?.click())}
              {row(<Globe />, "Images en ligne", insertOnlineImage)}
              {row(<Grid3X3 />, "Icônes", insertWriterIcon)}
              {row(<Workflow />, "SmartArt · processus", insertSmartArtProcess)}
              {row(<BarChart3 />, "Graphiques", insertSimpleChart)}
              {row(<Monitor />, "Capture d’écran", () => void captureScreen())}
              {row(<Camera />, "Prendre une photo", openCameraPicker)}
              {row(<Replace />, "Remplacer l’image sélectionnée", () => replaceImageInputRef.current?.click())}
              {row(<Copy />, "Dupliquer l’image", () => {
                if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
                const ok = duplicateSelectedWriterImage(editor);
                ok ? toast.success("Image dupliquée après l’originale.") : toast.error("Duplication impossible à cet emplacement.");
              })}
              {row(<FileText />, "Ajouter une légende", () => {
                if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
                const caption = window.prompt("Légende de l’image :");
                if (caption === null || !caption.trim()) return;
                const ok = insertWriterImageCaption(editor, caption);
                ok ? toast.success("Légende ajoutée sans remplacer la photo.") : toast.error("Insertion de la légende impossible.");
              })}
              
              {row(<Crop />, "Rogner librement", activateCropMode)}
              {row(<Crop />, "Rognage manuel en %", cropImage)}
              {row(<Maximize />, "Proportions 1:1, 4:3, 16:9, 3:2", () => {
                const ratio = window.prompt("Choisissez : 1:1, 4:3, 5:4, 3:2, 16:9, 21:9, 2:3, 9:16 ou libre", "16:9");
                if (!ratio || !editor.isActive("image")) return;
                const current = editor.getAttributes("image");
                const ratios: Record<string, number> = {"1:1":1,"4:3":4/3,"5:4":1.25,"3:2":1.5,"16:9":16/9,"21:9":21/9,"2:3":2/3,"9:16":9/16};
                if (ratio === "libre") return cropImage();
                const targetRatio = ratios[ratio];
                if (!targetRatio) { toast.error("Proportion non reconnue."); return; }
                const natural = getSelectedImageNaturalSize();
                if (!natural) { toast.error("Les dimensions réelles de l’image ne sont pas encore disponibles."); return; }
                const sourceWidth = natural.width;
                const sourceHeight = natural.height;
                const crop = String(current["writerCrop"] || "0,0,0,0").split(",").map(value => Number(value) || 0);
                const nextCrop = cropWriterImageToAspect(sourceWidth, sourceHeight, { top: crop[0] || 0, right: crop[1] || 0, bottom: crop[2] || 0, left: crop[3] || 0 }, targetRatio);
                updateSelectedImage({ writerCrop: [nextCrop.top, nextCrop.right, nextCrop.bottom, nextCrop.left].map(value => Math.round(value * 10) / 10).join(",") }, "Rognage proportionnel appliqué à l’image.");
              })}
              {row(<RotateCcw />, "Réinitialiser le rognage", () => updateSelectedImage({ writerCrop: "0,0,0,0" }, "Rognage réinitialisé."))}
              
              {row(<Maximize />, "Largeur et hauteur exactes", () => {
                const current = editor.getAttributes("image");
                const natural = getSelectedImageNaturalSize();
                if (!natural) { toast.error("Les dimensions réelles de l’image ne sont pas encore disponibles."); return; }
                const width = window.prompt("Largeur en pixels :", String(current["width"] || natural.width));
                if (width === null) return;
                const height = window.prompt("Hauteur en pixels :", String(current["height"] || natural.height));
                if (height === null) return;
                const w = Number(width), h = Number(height);
                if (![w,h].every(v => Number.isFinite(v) && v >= 20 && v <= 4000)) { toast.error("Dimensions invalides (20 à 4000 px)."); return; }
                updateSelectedImage({ width: Math.round(w), height: Math.round(h) }, "Dimensions de l’image appliquées.");
              })}
              {row(<Lock />, "Conserver les proportions", () => {
                const current = editor.getAttributes("image");
                const natural = getSelectedImageNaturalSize();
                if (!natural) { toast.error("Les dimensions réelles de l’image ne sont pas encore disponibles."); return; }
                const width = Number(current["width"]) || natural.width;
                const ratio = natural.width / natural.height;
                const nextWidth = window.prompt("Nouvelle largeur en pixels :", String(width));
                if (nextWidth === null) return;
                const w = Number(nextWidth);
                if (!Number.isFinite(w) || w < 20 || w > 4000) { toast.error("Largeur invalide."); return; }
                updateSelectedImage({ width: Math.round(w), height: Math.round(w / ratio) }, "Dimensions proportionnelles appliquées.");
              })}
              {row(<Maximize />, "Adapter à la largeur de la page", () => {
                const natural = getSelectedImageNaturalSize();
                if (!natural) { toast.error("Les dimensions réelles de l’image ne sont pas encore disponibles."); return; }
                const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node.is-selected .writer-image-node-image");
                const width = image?.closest(".writer-page-node-content")?.clientWidth || image?.parentElement?.parentElement?.clientWidth || 0;
                if (width > 0) updateSelectedImage({ width: Math.round(width), height: null }, "Image adaptée à la largeur disponible.");
                else toast.error("La largeur utile de la page est indisponible.");
              })}
              {row(<RotateCcw />, "Taille originale", () => updateSelectedImage({ width: null, height: null }, "Taille originale restaurée."))}
              
              {row(<RotateCcw />, "Pivoter à gauche de 90°", () => updateSelectedImage({ writerRotation: (Number(editor.getAttributes("image")["writerRotation"]) || 0) - 90 }, "Image tournée à gauche."))}
              {row(<RotateCw />, "Pivoter à droite de 90°", () => updateSelectedImage({ writerRotation: (Number(editor.getAttributes("image")["writerRotation"]) || 0) + 90 }, "Image tournée à droite."))}
              {imageRange(<RotateCw />, "Angle précis", "writerRotation", -3600, 3600, 1, "°", 0)}
              {row(<FlipHorizontal />, "Miroir horizontal", () => updateSelectedImage({ writerFlipH: !editor.getAttributes("image")["writerFlipH"] }, "Miroir horizontal modifié."))}
              {row(<FlipVertical />, "Miroir vertical", () => updateSelectedImage({ writerFlipV: !editor.getAttributes("image")["writerFlipV"] }, "Miroir vertical modifié."))}
              {row(<RotateCcw />, "Redresser / orientation initiale", () => updateSelectedImage({ writerRotation: 0, writerFlipH: false, writerFlipV: false }, "Orientation initiale restaurée."))}
              
              {imageControl("Ajuster l’image", <label className="writer-select-row"><WrapText /><span>Habillage du texte</span><select aria-label="Habillage du texte autour de l’image" value={String(editor.getAttributes("image")["writerWrap"] || "inline")} onChange={e => updateSelectedImage({ writerWrap: e.target.value }, "Habillage du texte modifié.")}><option value="inline">Aligné sur le texte</option><option value="square">Carré</option><option value="top-bottom">Haut et bas</option></select></label>)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><MoveHorizontal /><span>Position</span><select aria-label="Position de l’image" value={String(editor.getAttributes("image")["writerPosition"] || "inline")} onChange={e => {
                const value = e.target.value;
                if (value === "custom") {
                  const current = Number(editor.getAttributes("image")["writerOffsetX"]) || 0;
                  const raw = window.prompt("Décalage horizontal en pixels (-1000 à 1000) :", String(current));
                  if (raw === null) return;
                  const offset = Number(raw);
                  if (!Number.isFinite(offset) || offset < -1000 || offset > 1000) { toast.error("Décalage invalide."); return; }
                  updateSelectedImage({ writerPosition: "custom", writerOffsetX: Math.round(offset) }, "Position personnalisée appliquée.");
                } else updateSelectedImage({ writerPosition: value, writerOffsetX: 0 }, "Position de l’image modifiée.");
              }}><option value="inline">Dans le texte</option><option value="left">À gauche</option><option value="center">Centrée</option><option value="right">À droite</option><option value="custom">Personnalisée</option></select></label>)}
              {row(<ArrowUp />, "Devant les autres images", () => updateSelectedImage({ writerLayer: "front" }, "Image placée au premier plan."))}
              {row(<ArrowDown />, "Derrière les autres images", () => updateSelectedImage({ writerLayer: "back" }, "Image placée à l’arrière-plan."))}
              {row(<AlignLeft />, "Aligner à gauche", () => updateSelectedImage({ writerPosition: "left" }, "Image alignée à gauche."))}
              {row(<AlignCenter />, "Centrer", () => updateSelectedImage({ writerPosition: "center" }, "Image centrée."))}
              {row(<AlignRight />, "Aligner à droite", () => updateSelectedImage({ writerPosition: "right" }, "Image alignée à droite."))}
              {row(<Layers />, "Grouper plusieurs images", groupImages)}
              {row(<Combine />, "Délier les retouches", ungroupImages)}
              {row(<AlignJustify />, "Distribuer horizontalement", distributeImages)}
              
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Square /><span>Forme de la photo</span><select aria-label="Forme de la photo" value={String(editor.getAttributes("image")["writerShape"] || "original")} onChange={event => { const shape = event.target.value; updateSelectedImage({ writerShape: shape, ...(shape === "rounded" ? { writerCornerRadius: Number(editor.getAttributes("image")["writerCornerRadius"]) || 14 } : shape === "original" ? { writerCornerRadius: 0 } : {}) }, "Forme de la photo modifiée."); }}><option value="original">Rectangle original</option><option value="rounded">Coins arrondis</option><option value="circle">Cercle</option><option value="oval">Ovale</option><option value="square">Carré</option></select></label>)}
              {imageControl("Ajuster l’image", <label className="writer-color-control"><Paintbrush /><span>Bordure</span><input aria-label="Couleur de bordure de l’image" type="color" value={String(editor.getAttributes("image")["writerBorderColor"] || "#3976c6")} onChange={e => updateSelectedImage({ writerBorderColor: e.target.value }, "Couleur de bordure appliquée.")}/></label>)}
              {imageRange(<Square />, "Épaisseur bordure", "writerBorderWidth", 0, 20, 1, " px", 0)}
              {imageRange(<Square />, "Arrondi des coins", "writerCornerRadius", 0, 100, 1, " px", 0)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Square /><span>Type de bordure</span><select aria-label="Type de bordure" value={String(editor.getAttributes("image")["writerBorderStyle"] || "solid")} onChange={e => updateSelectedImage({ writerBorderStyle: e.target.value }, "Style de bordure appliqué.")}><option value="solid">Continue</option><option value="dashed">Tirets</option><option value="dotted">Pointillée</option><option value="double">Double</option></select></label>)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Palette /><span>Ombre</span><select aria-label="Ombre de l’image" value={String(editor.getAttributes("image")["writerShadow"] || "none")} onChange={e => updateSelectedImage({ writerShadow: e.target.value }, "Ombre modifiée.")}><option value="none">Aucune</option><option value="soft">Douce</option><option value="medium">Moyenne</option><option value="strong">Forte</option></select></label>)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Sparkles /><span>Halo lumineux</span><select aria-label="Halo lumineux" value={String(editor.getAttributes("image")["writerGlow"] || "none")} onChange={e => updateSelectedImage({ writerGlow: e.target.value }, "Halo lumineux modifié.")}><option value="none">Aucun</option><option value="soft">Doux</option><option value="blue">Bleu</option><option value="gold">Doré</option></select></label>)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Layers /><span>Reflet miroir</span><select aria-label="Reflet miroir de l’image" value={String(Boolean(editor.getAttributes("image")["writerReflection"]))} onChange={event => updateSelectedImage({ writerReflection: event.target.value === "true" }, "Reflet miroir modifié.")}><option value="false">Désactivé</option><option value="true">Activé</option></select></label>)}
              {imageRange(<Sliders />, "Bords doux", "writerSoftEdges", 0, 45, 1, "%", 0)}
              {imageRange(<Sliders />, "Opacité", "writerOpacity", 0, 100, 1, "%", 100)}
              
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Palette /><span>Filtres photo</span><select aria-label="Filtre photographique" value={String(editor.getAttributes("image")["writerFilter"] || "none")} onChange={e => updateSelectedImage({ writerFilter: e.target.value }, "Filtre appliqué.")}><option value="none">Originale</option><option value="grayscale">Noir et blanc</option><option value="sepia">Sépia</option><option value="vivid">Vive</option><option value="warm">Chaude</option><option value="cool">Froide</option></select></label>)}
              {row(<ScanText />, "Appliquer une mosaïque", () => void processSelectedImage("mosaic"))}
              {row(<ScanText />, "Mosaïque sur une zone", () => void processSelectedImage("mosaicRegion"))}
              {row(<Eraser />, "Supprimer un fond uni (local)", () => void processSelectedImage("background"))}
              {row(<Eraser />, "Effacer une zone (manuel)", () => void processSelectedImage("erase"))}
              {row(<Sparkles />, "Renforcer la netteté", () => void processSelectedImage("sharpen"))}
              {row(<RotateCcw />, "Restaurer l’image originale", () => { const original = String(editor.getAttributes("image")["writerOriginalSrc"] || ""); if (!original) { toast.info("Aucune version originale enregistrée."); return; } updateSelectedImage({ src: original, writerOriginalSrc: "" }, "Image originale restaurée."); })}
              {imageRange(<Sliders />, "Luminosité", "writerBrightness", 50, 200, 1, "%", 100)}
              {imageRange(<Sliders />, "Contraste", "writerContrast", 50, 200, 1, "%", 100)}
              {imageRange(<Sliders />, "Saturation", "writerSaturation", 0, 200, 1, "%", 100)}
              {imageRange(<Sliders />, "Teinte", "writerHue", -180, 180, 1, "°", 0)}
              {imageRange(<Sliders />, "Température", "writerTemperature", -100, 100, 1, "", 0)}
              {imageRange(<Sliders />, "Flou", "writerBlur", 0, 12, 0.5, " px", 0)}
              {row(<Paintbrush />, "Réinitialiser les retouches", () => updateSelectedImage({ writerFilter: "none", writerBrightness: 100, writerContrast: 100, writerSaturation: 100, writerHue: 0, writerTemperature: 0, writerBlur: 0, writerOpacity: 100 }, "Retouches réinitialisées."))}

              {row(<FileText />, "Titre de l’image (infobulle)", () => {
                if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
                const current = String(editor.getAttributes("image")["title"] || "");
                const value = window.prompt("Titre court affiché au survol :", current);
                if (value === null) return;
                updateSelectedImage({ title: value.trim() }, value.trim() ? "Titre de l’image enregistré." : "Titre de l’image supprimé.");
              })}
              {row(<FileText />, "Texte alternatif (accessibilité)", () => {
                if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
                const current = String(editor.getAttributes("image")["alt"] || "");
                const value = window.prompt("Décrivez brièvement cette image :", current);
                if (value === null) return;
                updateSelectedImage({ alt: value.trim() }, value.trim() ? "Texte alternatif enregistré." : "Texte alternatif supprimé.");
              })}
              {row(<Type />, "Ajouter / modifier un texte sur l’image", () => { if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; } const current = String(editor.getAttributes("image")["writerOverlayText"] || ""); const value = window.prompt("Texte à afficher sur l’image (laisser vide pour retirer) :", current); if (value === null) return; updateSelectedImage({ writerOverlayText: value.trim() }, value.trim() ? "Texte superposé ajouté." : "Texte superposé retiré."); })}
              {imageControl("Ajuster l’image", <label className="writer-color-control"><Paintbrush /><span>Couleur du texte superposé</span><input aria-label="Couleur du texte superposé" type="color" value={String(editor.getAttributes("image")["writerOverlayColor"] || "#ffffff")} onChange={event => updateSelectedImage({ writerOverlayColor: event.target.value }, "Couleur du texte superposé modifiée.")}/></label>)}
              {imageControl("Ajuster l’image", <label className="writer-select-row"><Square /><span>Annotation graphique</span><select aria-label="Forme d’annotation" value={String(editor.getAttributes("image")["writerOverlayShape"] || "none")} onChange={event => updateSelectedImage({ writerOverlayShape: event.target.value }, "Annotation graphique modifiée.")}><option value="none">Aucune</option><option value="arrow">Flèche</option><option value="line">Ligne</option><option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option></select></label>)}
                                                                                                                                            {row(<ScanText />, "Extraire le texte (OCR)", () => { const image = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node.is-selected img"); if (!image || !image.complete || !image.naturalWidth) { toast.error("Image sélectionnée non disponible."); return; } try { const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas indisponible."); context.drawImage(image, 0, 0); canvas.toBlob(blob => { canvas.width = 1; canvas.height = 1; if (blob) void scanFile(new File([blob], "image-document.png", { type: "image/png" })); else toast.error("Cette image ne peut pas être lue localement."); }, "image/png"); } catch { toast.error("OCR local impossible sur cette image distante. Importez le fichier dans le document."); } })}
              {row(<Download />, "Enregistrer l’image", () => {
                if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; }
                const src = String(editor.getAttributes("image")["src"] || "");
                if (!src) { toast.error("Source de l’image introuvable."); return; }
                void (async () => {
                  try {
                    const response = await fetch(src);
                    if (!response.ok) throw new Error("Téléchargement refusé.");
                    const blob = await response.blob();
                    if (!blob.type.startsWith("image/")) throw new Error("Le fichier récupéré n’est pas une image.");
                    const extension = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
                    const objectUrl = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = objectUrl;
                    link.download = "image-bersa." + extension;
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
                    toast.success("Téléchargement de l’image lancé.");
                  } catch {
                    toast.error("Téléchargement bloqué par la source. Importez d’abord l’image dans le document pour l’enregistrer localement.");
                  }
                })();
              })}
              {row(<FileText />, "Informations de l’image", () => { if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; } const attrs = editor.getAttributes("image"); const img = editor.view.dom.querySelector<HTMLImageElement>(".writer-image-node.is-selected img"); setImageInfo({ format: String(attrs["src"] || "").split(";")[0] || "inconnu", width: img?.naturalWidth || null, height: img?.naturalHeight || null }); })}
              {row(<Trash2 />, "Supprimer l’image", () => { if (!editor.isActive("image")) { toast.info("Sélectionnez d’abord une image."); return; } setConfirmImageDelete(true); })}
              {row(<RotateCcw />, "Réinitialiser toutes les modifications", () => updateSelectedImage({ ...(String(editor.getAttributes("image")["writerOriginalSrc"] || "") ? { src: String(editor.getAttributes("image")["writerOriginalSrc"]), writerOriginalSrc: "" } : {}), width: null, height: null, writerRotation: 0, writerFlipH: false, writerFlipV: false, writerShape: "original", writerCornerRadius: 0, writerFilter: "none", writerCrop: "0,0,0,0", writerWrap: "inline", writerPosition: "inline", writerLayer: "front", writerOffsetX: 0, writerOffsetY: 0, writerBorderColor: "#3976c6", writerBorderWidth: 0, writerBorderStyle: "solid", writerShadow: "none", writerGlow: "none", writerSoftEdges: 0, writerReflection: false, writerOpacity: 100, writerBrightness: 100, writerContrast: 100, writerSaturation: 100, writerHue: 0, writerTemperature: 0, writerBlur: 0, writerOverlayText: "", writerOverlayColor: "#ffffff", writerOverlayShape: "none" }, "Modifications de l’image réinitialisées."))}

          </div>
        )}
        {activeMenu === "Pages" && (
          <div className="writer-tool-panel flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Panneau autonome Pages">
            {showSubcategory("Page de garde") && row(<FilePlus />, "Page de garde", insertCoverPage)}
            {showSubcategory("Page vierge") && row(<FileIcon />, "Page vierge", insertBlankPage)}
            {showSubcategory("Saut de page") && row(<FilePlus2 />, "Saut de page", () => {
              const inserted = editor.chain().focus().insertContent([
                { type: "pageBreak", attrs: { forceNextPage: true } },
                { type: "paragraph" },
              ]).run();
              inserted ? toast.success("Saut de page inséré. Le curseur est placé sur la page suivante.") : toast.error("Insertion impossible.");
            })}
            {showSubcategory("Saut de section") && row(<Columns2 />, "Saut de section", insertSectionBreak)}
            {showSubcategory("Disposition des pages") && row(<Layout />, "Disposition des pages", () => { setActiveMenu("Mise en page"); setTab("Mise en page"); })}
            {showSubcategory("Dupliquer une page") && row(<Copy />, "Dupliquer une page", duplicateCurrentPage)}
            {showSubcategory("Numéros de page") && <label className="flex items-center gap-1 text-xs">Numéros de page
              <select aria-label="Position et format des numéros de page" className="h-8 rounded border border-input bg-background px-1" value={settings.pageNumbers ? `${settings.pageNumberPosition || "footer"}-${settings.pageNumberAlign || "center"}-${settings.pageNumberFormat || "arabic"}` : "none"} onChange={event => {
                const value = event.target.value;
                if (value === "none") { setSettings(current => ({ ...current, pageNumbers: false })); return; }
                const [position, align, format] = value.split("-") as ["header" | "footer", "left" | "center" | "right", "arabic" | "roman"];
                setSettings(current => ({ ...current, pageNumbers: true, pageNumberPosition: position, pageNumberAlign: align, pageNumberFormat: format }));
              }}>
                <option value="none">Aucun</option>
                {(["footer", "header"] as const).flatMap(position => (["left", "center", "right"] as const).flatMap(align => (["arabic", "roman"] as const).map(format => <option key={`${position}-${align}-${format}`} value={`${position}-${align}-${format}`}>{position === "header" ? "En-tête" : "Pied"} · {align === "left" ? "Gauche" : align === "center" ? "Centre" : "Droite"} · {format === "arabic" ? "1, 2, 3" : "i, ii, iii"}</option>)))}
              </select>
            </label>}
          </div>
        )}
        {/* 4. MISE EN PAGE */}
                {activeMenu === "Colonnes" && (
          <div className="writer-tool-panel flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Panneau autonome Colonnes">
            <strong className="w-full text-xs">Disposition des colonnes du document</strong>
            {[1, 2, 3].map(count => <Button key={count} type="button" size="sm" variant={(settings.columns || 1) === count ? "secondary" : "outline"} aria-pressed={(settings.columns || 1) === count} onClick={() => setSettings(current => ({ ...current, columns: count }))}><Columns className="mr-1 h-4 w-4" />{count} colonne{count > 1 ? "s" : ""}</Button>)}
            <label className="flex items-center gap-2 text-xs">Nombre de colonnes
              <input aria-label="Nombre de colonnes" type="number" min={1} max={12} step={1} className="h-8 w-16 rounded border border-input bg-background px-2" value={settings.columns || 1} onChange={event => { const value=Number(event.target.value); if(Number.isInteger(value)&&value>=1&&value<=12)setSettings(current=>({...current,columns:value})); }} />
            </label>
            <label className="flex items-center gap-2 text-xs">Espacement
              <input aria-label="Espacement entre les colonnes" type="number" min={8} max={72} step={1} className="h-8 w-16 rounded border border-input bg-background px-2" value={settings.columnGap ?? 24} onChange={event => { const value=Number(event.target.value); if(Number.isFinite(value)&&value>=8&&value<=72)setSettings(current=>({...current,columnGap:value})); }} /> px
            </label>
            <label className="flex items-center gap-2 text-xs"><input aria-label="Afficher un séparateur entre les colonnes" type="checkbox" checked={!!settings.columnSeparator} onChange={event=>setSettings(current=>({...current,columnSeparator:event.target.checked}))}/> Séparateur</label>
            <p className="w-full text-xs text-muted-foreground">Les réglages s’appliquent immédiatement à toutes les pages et sont conservés avec la mise en page du document.</p>
          </div>
        )}
{activeMenu === "Mise en page" && (
          <div className={menuPresentation ? "writer-menu-layout-panel flex flex-col gap-3 p-2" : "flex flex-wrap items-center gap-2"}>
            <section className="flex flex-wrap items-center gap-2" aria-label="Modèles et affichage de page">
              {menuPresentation && <div className="flex w-full items-center gap-2 text-xs font-semibold text-muted-foreground"><FileText className="h-4 w-4" /> Modèles et affichage</div>}
              {fitPaper && btn(<Maximize className="w-4 h-4" />, "Ajuster à l’écran", fitPaper)}
              <label className="flex min-h-10 shrink-0 items-center gap-2 rounded-md border border-border px-2 text-xs font-medium">
                <FileText className="h-4 w-4" />
                <span>Modèle</span>
                <select aria-label="Choisir un modèle de page" className="h-8 max-w-[160px] rounded-md border border-input bg-background px-2 text-xs text-foreground" value="" onChange={e => { applyPageTemplate(e.target.value); e.currentTarget.value = ""; }}>
                  <option value="" disabled>Choisir…</option>
                  <option value="standard">Document standard</option>
                  <option value="report">Rapport professionnel</option>
                  <option value="thesis">Mémoire / recherche</option>
                  <option value="letter">Lettre</option>
                  <option value="landscape">Paysage</option>
                  <option value="booklet">Petit format A5</option>
                </select>
              </label>
            </section>

            <section className="flex flex-wrap items-center gap-2" aria-label="Format et orientation du papier">
              {menuPresentation && <div className="flex w-full items-center gap-2 text-xs font-semibold text-muted-foreground"><PanelsTopLeft className="h-4 w-4" /> Papier et orientation</div>}
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <FileText className="h-4 w-4" />
                <span>Format du papier</span>
                <select aria-label="Format du papier" className="h-8 max-w-[145px] rounded-md border border-input bg-background px-2 text-xs" value={settings.format} onChange={e => setSettings(s => ({ ...s, format: e.target.value as PageSettings["format"] }))}>
                  {WRITER_PAPER_FORMATS.map(format => <option key={format} value={format}>{writerPaperLabel(format)}</option>)}
                </select>
              </label>
              <Button type="button" size="sm" variant={settings.orientation === "Portrait" ? "secondary" : "outline"} aria-pressed={settings.orientation === "Portrait"} aria-label="Orientation portrait" title="Portrait" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, orientation: "Portrait" }))}><RectangleVertical className="h-4 w-4" /><span>Portrait</span></Button>
              <Button type="button" size="sm" variant={settings.orientation === "Paysage" ? "secondary" : "outline"} aria-pressed={settings.orientation === "Paysage"} aria-label="Orientation paysage" title="Paysage" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, orientation: "Paysage" }))}><RectangleHorizontal className="h-4 w-4" /><span>Paysage</span></Button>
            </section>

            <section className="flex flex-wrap items-center gap-2" aria-label="Marges et colonnes">
              {menuPresentation && <div className="flex w-full items-center gap-2 text-xs font-semibold text-muted-foreground"><PanelTop className="h-4 w-4" /> Marges et colonnes</div>}
              <Button type="button" size="sm" variant={settings.margin === "Normales" ? "secondary" : "outline"} aria-pressed={settings.margin === "Normales"} aria-label="Marges normales 2,54 cm" title="Marges normales · 2,54 cm" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, margin: "Normales", pageInsets: null }))}><PanelTop className="h-4 w-4" /><span>Normales · 2,54 cm</span></Button>
              <Button type="button" size="sm" variant={settings.margin === "Étroites" ? "secondary" : "outline"} aria-pressed={settings.margin === "Étroites"} aria-label="Marges étroites 1,27 cm" title="Marges étroites · 1,27 cm" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, margin: "Étroites", pageInsets: null }))}><PanelTop className="h-4 w-4" /><span>Étroites · 1,27 cm</span></Button>
              <Button type="button" size="sm" variant={settings.margin === "Larges" ? "secondary" : "outline"} aria-pressed={settings.margin === "Larges"} aria-label="Marges larges 3,5 cm" title="Marges larges · 3,5 cm" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, margin: "Larges", pageInsets: null }))}><PanelTop className="h-4 w-4" /><span>Larges · 3,5 cm</span></Button>
              <div className="flex w-full max-w-full flex-wrap items-center gap-1 rounded-md border border-border p-1" role="group" aria-label="Nombre de colonnes">
                <span className="px-1 text-xs text-muted-foreground">Colonnes</span>
                {Array.from({ length: 12 }, (_, index) => index + 1).map(n => <Button key={n} type="button" size="sm" variant={(settings.columns || 1) === n ? "secondary" : "ghost"} aria-label={`${n} colonne${n > 1 ? "s" : ""}`} aria-pressed={(settings.columns || 1) === n} className="h-8 min-w-8 px-1" onClick={() => setSettings(s => ({ ...s, columns: n }))}><Columns className="h-4 w-4" /><span>{n}</span></Button>)}
              </div>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <span>Espacement</span>
                <input aria-label="Espacement entre les colonnes" type="number" min={8} max={72} step={1} className="h-8 w-16 rounded border border-input bg-background px-2 text-xs" value={settings.columnGap ?? 24} onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value) && value >= 8 && value <= 72) setSettings(current => ({ ...current, columnGap: value })); }} />
                <span>px</span>
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <input aria-label="Afficher un séparateur entre les colonnes" type="checkbox" checked={!!settings.columnSeparator} onChange={event => setSettings(current => ({ ...current, columnSeparator: event.target.checked }))} />
                <Split className="h-4 w-4" />
                <span>Séparateur</span>
              </label>
            </section>

            <section className="flex flex-wrap items-center gap-2" aria-label="Pagination et en-têtes">
              {menuPresentation && <div className="flex w-full items-center gap-2 text-xs font-semibold text-muted-foreground"><Hash className="h-4 w-4" /> Pagination et en-têtes</div>}
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <input aria-label="Afficher les numéros de page" type="checkbox" checked={!!settings.pageNumbers} onChange={event => setSettings(current => ({ ...current, pageNumbers: event.target.checked }))} />
                <Hash className="h-4 w-4" />
                <span>Numéros de page</span>
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <span>Position</span>
                <select aria-label="Position des numéros de page" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={settings.pageNumberPosition || "footer"} onChange={event => setSettings(current => ({ ...current, pageNumberPosition: event.target.value as "header" | "footer" }))}>
                  <option value="footer">Pied de page</option>
                  <option value="header">En-tête</option>
                </select>
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <span>Numérotation</span>
                <select aria-label="Format des numéros de page" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={settings.pageNumberFormat || "arabic"} onChange={event => setSettings(current => ({ ...current, pageNumberFormat: event.target.value as "arabic" | "roman" }))}>
                  <option value="arabic">1, 2, 3</option>
                  <option value="roman">I, II, III</option>
                </select>
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <span>Alignement</span>
                <select aria-label="Alignement des numéros de page" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={settings.pageNumberAlign || "center"} onChange={event => setSettings(current => ({ ...current, pageNumberAlign: event.target.value as "left" | "center" | "right" }))}>
                  <option value="left">Gauche</option>
                  <option value="center">Centre</option>
                  <option value="right">Droite</option>
                </select>
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <input aria-label="Première page différente" type="checkbox" checked={!!settings.differentFirstPage} onChange={event => setSettings(current => ({ ...current, differentFirstPage: event.target.checked }))} />
                <FileText className="h-4 w-4" />
                <span>Première page différente</span>
              </label>
            </section>

            <section className="flex flex-wrap items-center gap-2" aria-label="Décoration de la page">
              {menuPresentation && <div className="flex w-full items-center gap-2 text-xs font-semibold text-muted-foreground"><Palette className="h-4 w-4" /> Apparence de la page</div>}
              <Button type="button" size="sm" variant={settings.pageBorder ? "secondary" : "outline"} aria-pressed={!!settings.pageBorder} aria-label="Bordure de page" title="Activer ou désactiver la bordure de page" className="h-10 gap-2 px-3" onClick={() => setSettings(s => ({ ...s, pageBorder: !s.pageBorder }))}><Square className="h-4 w-4" /><span>Bordure</span></Button>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <Stamp className="h-4 w-4" />
                <span>Filigrane</span>
                <input aria-label="Texte du filigrane" type="text" maxLength={60} placeholder="Brouillon, confidentiel…" className="h-8 w-36 rounded border border-input bg-background px-2 text-xs" value={settings.watermark} onChange={event => setSettings(current => ({ ...current, watermark: event.target.value }))} />
                {!!settings.watermark && <Button type="button" size="sm" variant="ghost" aria-label="Effacer le filigrane" className="h-8 w-8 p-0" onClick={() => setSettings(current => ({ ...current, watermark: "" }))}><X className="h-4 w-4" /></Button>}
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <Palette className="h-4 w-4" />
                <span>Couleur de bordure</span>
                <input aria-label="Couleur de bordure" type="color" className="h-8 w-9 rounded border border-input" value={settings.pageBorderColor || "#cbd5e1"} onChange={e => setSettings(s => ({ ...s, pageBorderColor: e.target.value }))} />
              </label>
              <label className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2 text-xs">
                <Palette className="h-4 w-4" />
                <span>Couleur de page</span>
                <input aria-label="Couleur de page" type="color" className="h-8 w-9 rounded border border-input" value={settings.pageColor || "#ffffff"} onChange={e => setSettings(s => ({ ...s, pageColor: e.target.value }))} />
              </label>
            </section>
          </div>
        )}

        
        {activeMenu === "Textes" && (
          <div className="writer-tool-panel flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Panneau autonome Textes">
            {showSubcategory("Zone de texte") && row(<RectangleHorizontal />, "Zone de texte", () => { const added = editor.chain().focus().insertContent({ type: "writerTextBox", attrs: { width: "100%", borderColor: "#64748b", background: "#ffffff" }, content: [{ type: "paragraph" }] }).run(); added ? toast.success("Zone de texte ajoutée.") : toast.error("Insertion impossible."); })}
            {showSubcategory("WordArt") && row(<Type />, "WordArt", insertWordArt)}
            {showSubcategory("Lettrine") && row(<CaseSensitive />, "Lettrine", () => { const ok = applyWriterParagraphLayout({ dropCap: !editor.getAttributes("paragraph")["dropCap"] }); ok ? toast.success("Lettrine modifiée.") : toast.info("Placez le curseur dans un paragraphe."); })}
            {showSubcategory("Quick Parts") && row(<BookmarkIcon />, "Quick Parts", () => { const choice = window.prompt("Bloc rapide : date, titre, auteur, référence ou signature", "date"); if (!choice) return; const blocks: Record<string, string> = { date: new Date().toLocaleDateString("fr-FR"), titre: "TITRE DU DOCUMENT", auteur: "Auteur : __________________", référence: "Référence : __________________", signature: "Signature : __________________________" }; const value = blocks[choice.trim().toLowerCase()]; if (!value) { toast.info("Bloc rapide non reconnu. Essayez date, titre, auteur, référence ou signature."); return; } editor.chain().focus().insertContent(value).run(); toast.success("Bloc rapide inséré."); })}
            {showSubcategory("Ligne de signature") && row(<Signature />, "Ligne de signature", () => { const ok = editor.chain().focus().insertContent("Signature : ____________________________________").run(); ok ? toast.success("Ligne de signature insérée.") : toast.error("Insertion impossible."); })}
            {showSubcategory("Date et heure") && row(<Calendar />, "Date et heure", () => { const ok = editor.chain().focus().insertContent(new Date().toLocaleString("fr-FR")).run(); ok ? toast.success("Date et heure insérées.") : toast.error("Insertion impossible."); })}
            {showSubcategory("Propriétés du document") && row(<FileText />, "Propriétés du document", () => { const title = window.prompt("Titre du document :"); if (title === null) return; const author = window.prompt("Auteur :"); if (author === null) return; const ok = editor.chain().focus().insertContent([{ type: "paragraph", content: [{ type: "text", text: `Titre : ${title}` }] }, { type: "paragraph", content: [{ type: "text", text: `Auteur : ${author}` }] }]).run(); ok ? toast.success("Propriétés insérées dans le document.") : toast.error("Insertion impossible."); })}
            {showSubcategory("Objet", "Objet à partir d’un fichier") && row(<PaperclipIcon />, "Objet à partir d’un fichier", () => objectInput.current?.click())}
          </div>
        )}
        {activeMenu === "Équation et symboles" && (
          <div className="writer-tool-panel flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Panneau autonome Équation et symboles">
            {showSubcategory("Équation") && row(<Sigma />, "Équation personnalisée", () => { const value = window.prompt("Équation (ex. x^2 + y_1 = sqrt(a))"); if (!value) return; const html = value.replace(/[<>&]/g, "").replace(/sqrt\(([^)]*)\)/g, "√($1)").replace(/\^(\w+)/g, "<sup>$1</sup>").replace(/_(\w+)/g, "<sub>$1</sub>"); const ok = editor.chain().focus().insertContent(`<em>${html}</em>`).run(); ok ? toast.success("Équation insérée.") : toast.error("Insertion impossible."); })}
            {showSubcategory("Fractions") && row(<Sigma />, "Fraction", () => { const numerator = window.prompt("Numérateur :"); if (numerator === null) return; const denominator = window.prompt("Dénominateur :"); if (denominator === null) return; editor.chain().focus().insertContent(`${numerator}⁄${denominator}`).run(); })}
            {showSubcategory("Racines") && row(<Sigma />, "Racine", () => { const value = window.prompt("Expression sous la racine :"); if (value !== null) editor.chain().focus().insertContent(`√(${value})`).run(); })}
            {showSubcategory("Exposants et indices") && row(<Superscript />, "Exposants et indices", () => { const base = window.prompt("Base :"); if (base === null) return; const exponent = window.prompt("Exposant :"); if (exponent === null) return; const index = window.prompt("Indice (laisser vide si inutile) :", ""); if (index === null) return; editor.chain().focus().insertContent(`${base}<sup>${exponent}</sup>${index ? `<sub>${index}</sub>` : ""}`).run(); })}
            {showSubcategory("Intégrales") && row(<Sigma />, "Intégrale", () => { const expression = window.prompt("Expression à intégrer :", "f(x)"); if (expression !== null) editor.chain().focus().insertContent(`∫ ${expression} dx`).run(); })}
            {showSubcategory("Sommes") && row(<Sigma />, "Somme", () => { const expression = window.prompt("Expression à sommer :", "aₙ"); if (expression !== null) editor.chain().focus().insertContent(`∑ ${expression}`).run(); })}
            {showSubcategory("Limites") && row(<Sigma />, "Limite", () => { const expression = window.prompt("Expression de la limite :", "f(x)"); if (expression !== null) editor.chain().focus().insertContent(`lim ${expression}`).run(); })}
            {showSubcategory("Matrices") && row(<Grid3X3 />, "Matrice 2 × 2", () => { const values = window.prompt("Valeurs de la matrice (a,b;c,d) :", "a,b;c,d"); if (!values) return; const rows = values.split(";").map(row => row.split(",").map(value => value.trim())); if (rows.length !== 2 || rows.some(row => row.length !== 2)) { toast.error("Saisissez quatre valeurs sous la forme a,b;c,d."); return; } editor.chain().focus().insertContent([{ type: "paragraph", content: [{ type: "text", text: `⎡ ${rows[0]?.[0]}  ${rows[0]?.[1]} ⎤` }] }, { type: "paragraph", content: [{ type: "text", text: `⎣ ${rows[1]?.[0]}  ${rows[1]?.[1]} ⎦` }] }]).run(); })}
            {showSubcategory("Lettres grecques") && <label className="writer-select-row"><Type /><span>Lettres grecques</span><select aria-label="Lettres grecques" value="" onChange={event => { if (event.target.value) editor.chain().focus().insertContent(event.target.value).run(); }}><option value="">α β Ω</option>{["α","β","γ","δ","ε","θ","λ","μ","π","ρ","σ","τ","φ","χ","ψ","ω","Γ","Δ","Θ","Λ","Π","Σ","Φ","Ψ","Ω"].map(value => <option key={value}>{value}</option>)}</select></label>}
            {showSubcategory("Symboles spéciaux") && <label className="writer-select-row"><Type /><span>Symboles spéciaux</span><select aria-label="Symboles spéciaux" value="" onChange={event => { if (event.target.value) editor.chain().focus().insertContent(event.target.value).run(); }}><option value="">Choisir…</option>{["±","×","÷","≈","≠","≤","≥","∞","∂","∇","∈","∉","∩","∪","→","↔","°","§","©","®","™"].map(value => <option key={value}>{value}</option>)}</select></label>}
          </div>
        )}
        {activeMenu === "Formes" && (
          <div className="flex flex-col gap-3 p-2" role="group" aria-label="Panneau autonome Formes">
            {showSubcategory("Formes géométriques", "Étoiles", "Flèches", "Bulles", "Organigrammes", "Bannières") && <section className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-xs">Insérer une forme</strong>
                <label className="flex items-center gap-2 text-xs">Famille
                  <select aria-label="Famille de formes" className="h-8 max-w-[180px] rounded-md border border-input bg-background px-2" value={activeShapeFamily} onChange={event => setShapeFamily(event.target.value)}>
                    {["Toutes", "Géométriques", "Étoiles", "Flèches", "Bulles", "Organigrammes", "Bannières", "Lignes et courbes"].map(family => <option key={family} value={family}>{family}</option>)}
                  </select>
                </label>
                <span className="text-[10px] text-muted-foreground">{Object.keys(SHAPES).filter(name => {
                  const flow = ["Processus","Processus alternatif","Décision","Données","Document","Documents multiples","Terminaison","Préparation","Entrée manuelle","Opération manuelle","Retard","Affichage","Stockage","Stockage interne","Disque magnétique","Connecteur","Connecteur pentagone","Jonction","Somme","Fusion"].includes(name);
                  const banner = ["Bannière","Bannière ondulée","Ruban","Ruban plié"].includes(name);
                  const line = ["Ligne","Parenthèse gauche","Parenthèse droite","Accolade gauche","Accolade droite"].includes(name);
                  if (activeShapeFamily === "Toutes") return true;
                  if (activeShapeFamily === "Géométriques") return !name.toLocaleLowerCase("fr").includes("flèche") && !name.startsWith("Bulle") && !name.includes("Étoile") && !flow && !banner && !line;
                  if (activeShapeFamily === "Étoiles") return name.includes("Étoile");
                  if (activeShapeFamily === "Flèches") return name.includes("Flèche") || name === "Double flèche";
                  if (activeShapeFamily === "Bulles") return name.startsWith("Bulle");
                  if (activeShapeFamily === "Organigrammes") return flow;
                  if (activeShapeFamily === "Bannières") return banner;
                  return line;
                }).length} formes</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {Object.keys(SHAPES).filter(name => {
                  const flow = ["Processus","Processus alternatif","Décision","Données","Document","Documents multiples","Terminaison","Préparation","Entrée manuelle","Opération manuelle","Retard","Affichage","Stockage","Stockage interne","Disque magnétique","Connecteur","Connecteur pentagone","Jonction","Somme","Fusion"].includes(name);
                  const banner = ["Bannière","Bannière ondulée","Ruban","Ruban plié"].includes(name);
                  const line = ["Ligne","Parenthèse gauche","Parenthèse droite","Accolade gauche","Accolade droite"].includes(name);
                  if (activeShapeFamily === "Toutes") return true;
                  if (activeShapeFamily === "Géométriques") return !name.toLocaleLowerCase("fr").includes("flèche") && !name.startsWith("Bulle") && !name.includes("Étoile") && !flow && !banner && !line;
                  if (activeShapeFamily === "Étoiles") return name.includes("Étoile");
                  if (activeShapeFamily === "Flèches") return name.includes("Flèche") || name === "Double flèche";
                  if (activeShapeFamily === "Bulles") return name.startsWith("Bulle");
                  if (activeShapeFamily === "Organigrammes") return flow;
                  if (activeShapeFamily === "Bannières") return banner;
                  return line;
                }).map(name => <Button key={name} type="button" variant="outline" className="h-auto min-h-[76px] min-w-0 flex-col gap-1 p-2" aria-label={`Insérer la forme ${name}`} title={name} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => { const shapeId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `shape-${Date.now()}-${Math.random().toString(36).slice(2)}`; const inserted = editor.chain().focus().insertContent({ type: "writerShape", attrs: { shape: name, width: 240, height: 150, fill: "none", stroke: "#1e3a8a", strokeWidth: 2, shapeId } }).run(); if (inserted) { const match: { pos: number | null } = { pos: null }; editor.state.doc.descendants((node, pos) => { if (node.type.name === "writerShape" && node.attrs["shapeId"] === shapeId) { match.pos = pos; return false; } return true; }); if (match.pos !== null) { editor.commands.setNodeSelection(match.pos); toast.success(`Forme vectorielle « ${name} » insérée sur la feuille.`); } else toast.error("La forme n’a pas été retrouvée sur la feuille après insertion."); } else toast.error("Impossible d’insérer cette forme à cet emplacement."); }}>
                  <img src={shapeSrc(name)} alt="" aria-hidden="true" className="h-8 w-full object-contain" />
                  <span className="max-w-full truncate text-[10px]">{name}</span>
                </Button>)}
              </div>
            </section>}
            {showSubcategory("Organiser", "Remplissage", "Contour", "Taille et position", "Texte et image") && <section className="flex flex-wrap items-center gap-2 border-t pt-3">
              <strong className="w-full text-xs">Modifier la forme sélectionnée</strong>
              {showSubcategory("Organiser") && row(<ArrowUp />, "Avancer d’un bloc", () => { const moved = moveWriterShape(editor, "up"); moved ? toast.success("Forme avancée dans le document.") : toast.info("Sélectionnez une forme avec un bloc précédent."); })}
              {showSubcategory("Organiser") && row(<ArrowDown />, "Reculer d’un bloc", () => { const moved = moveWriterShape(editor, "down"); moved ? toast.success("Forme reculée dans le document.") : toast.info("Sélectionnez une forme avec un bloc suivant."); })}
              {showSubcategory("Remplissage") && <label className="flex items-center gap-1 text-xs">Remplissage <input aria-label="Couleur de remplissage de la forme" type="color" value={String(editor.getAttributes("writerShape")["fill"] || "#ffffff") === "none" ? "#ffffff" : String(editor.getAttributes("writerShape")["fill"])} onChange={e => editor.chain().focus().updateAttributes("writerShape", { fill: e.target.value }).run()} /></label>}
              {showSubcategory("Contour") && <label className="flex items-center gap-1 text-xs">Contour <input aria-label="Couleur du contour de la forme" type="color" value={String(editor.getAttributes("writerShape")["stroke"] || "#1e3a8a")} onChange={e => editor.chain().focus().updateAttributes("writerShape", { stroke: e.target.value }).run()} /></label>}
              {showSubcategory("Contour") && <label className="flex items-center gap-1 text-xs">Épaisseur <input aria-label="Épaisseur du contour" type="number" min="1" max="12" className="h-8 w-14 rounded border bg-background px-1" value={Number(editor.getAttributes("writerShape")["strokeWidth"] || 2)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { strokeWidth: Math.max(1, Math.min(12, Number(e.target.value) || 1)) }).run()} /></label>}
              {showSubcategory("Taille et position") && <label className="flex items-center gap-1 text-xs">Largeur <input aria-label="Largeur de la forme" type="number" min="24" max="1200" className="h-8 w-16 rounded border bg-background px-1" value={Number(editor.getAttributes("writerShape")["width"] || 240)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { width: Math.max(24, Math.min(1200, Number(e.target.value) || 24)) }).run()} /></label>}
              {showSubcategory("Taille et position") && <label className="flex items-center gap-1 text-xs">Hauteur <input aria-label="Hauteur de la forme" type="number" min="24" max="1200" className="h-8 w-16 rounded border bg-background px-1" value={Number(editor.getAttributes("writerShape")["height"] || 150)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { height: Math.max(24, Math.min(1200, Number(e.target.value) || 24)) }).run()} /></label>}
              {showSubcategory("Taille et position") && <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-xs">Redimensionner au toucher · largeur
                <input aria-label="Redimensionner la largeur de la forme au toucher" type="range" min="24" max="1200" step="4" className="w-full accent-blue-600" value={Number(editor.getAttributes("writerShape")["width"] || 240)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { width: Number(e.target.value) }).run()} />
              </label>}
              {showSubcategory("Taille et position") && <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-xs">Redimensionner au toucher · hauteur
                <input aria-label="Redimensionner la hauteur de la forme au toucher" type="range" min="24" max="1200" step="4" className="w-full accent-blue-600" value={Number(editor.getAttributes("writerShape")["height"] || 150)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { height: Number(e.target.value) }).run()} />
              </label>}
              {showSubcategory("Taille et position") && <label className="flex items-center gap-1 text-xs">Position <select aria-label="Alignement horizontal de la forme" className="h-8 rounded border bg-background px-1" value={String(editor.getAttributes("writerShape")["align"] || "center")} onChange={e => editor.chain().focus().updateAttributes("writerShape", { align: e.target.value }).run()}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label>}
              {showSubcategory("Taille et position") && <label className="flex items-center gap-1 text-xs">Rotation <input aria-label="Rotation de la forme en degrés" type="number" min="0" max="359" className="h-8 w-14 rounded border bg-background px-1" value={Number(editor.getAttributes("writerShape")["rotation"] || 0)} onChange={e => editor.chain().focus().updateAttributes("writerShape", { rotation: Math.max(0, Math.min(359, Number(e.target.value) || 0)) }).run()} /></label>}
              {showSubcategory("Texte et image") && <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">Texte dans la forme
                <input aria-label="Texte à l’intérieur de la forme" type="text" maxLength={160} className="h-8 rounded border bg-background px-2" placeholder="Saisir un texte…" value={String(editor.getAttributes("writerShape")["text"] || "")} onChange={e => editor.chain().focus().updateAttributes("writerShape", { text: e.target.value }).run()} />
              </label>}
              {showSubcategory("Texte et image") && <label className="flex flex-col gap-1 text-xs">Image dans la forme
                <input aria-label="Choisir une image à l’intérieur de la forme" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="max-w-[190px] text-[10px]" onChange={event => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 3 * 1024 * 1024) { toast.error("Image trop volumineuse : 3 Mo maximum."); event.target.value = ""; return; }
                  const reader = new FileReader();
                  reader.onload = () => {
                    const value = typeof reader.result === "string" ? reader.result : "";
                    if (!value.startsWith("data:image/")) { toast.error("Format d’image non pris en charge."); return; }
                    editor.chain().focus().updateAttributes("writerShape", { imageSrc: value, shapeId: String(editor.getAttributes("writerShape")["shapeId"] || "shape-" + Date.now()) }).run();
                    toast.success("Image intégrée à la forme.");
                  };
                  reader.onerror = () => toast.error("Lecture de l’image impossible.");
                  reader.readAsDataURL(file);
                }} />
              </label>}
              {showSubcategory("Texte et image") && String(editor.getAttributes("writerShape")["imageSrc"] || "") && <Button type="button" size="sm" variant="outline" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().updateAttributes("writerShape", { imageSrc: "" }).run(); toast.success("Image retirée de la forme."); }}>Retirer l’image</Button>}
              {showSubcategory("Organiser") && <Button type="button" size="sm" variant="outline" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => { const ok = editor.chain().focus().deleteSelection().run(); if (ok) toast.success("Forme supprimée."); }}>Supprimer la forme</Button>}
            </section>}
          </div>
        )}
        {activeMenu === "Table des matières" && (
          <div className="flex flex-col gap-3 p-2" role="group" aria-label="Panneau autonome Table des matières">
            <div className="flex flex-wrap items-center gap-2">
              {showSubcategory("Automatique") && <Button type="button" size="sm" onClick={handleInsertTOC}><BookOpen className="h-4 w-4" /> Automatique</Button>}
              {showSubcategory("Personnalisée", "Paramètres") && <Button type="button" size="sm" variant="outline" onClick={() => setTocSettingsOpen(value => !value)}><Sliders className="h-4 w-4" /> Personnalisée</Button>}
              {showSubcategory("Actualiser") && <Button type="button" size="sm" variant="outline" onClick={() => { refreshToc(editor, true, Number(tocMaxLevel) || 6); toast.success("Table des matières actualisée."); }}><CheckSquare className="h-4 w-4" /> Actualiser</Button>}
              {showSubcategory("Paramètres") && <Button type="button" size="sm" variant="outline" onClick={() => setTocSettingsOpen(value => !value)}>Paramètres</Button>}
              {showSubcategory("Niveaux de titres") && <Button type="button" size="sm" variant="outline" onClick={() => setTocSettingsOpen(true)}>Niveaux de titres</Button>}
              {showSubcategory("Supprimer") && <Button type="button" size="sm" variant="destructive" onClick={() => { const count = removeToc(editor); count ? toast.success(`${count} table(s) des matières supprimée(s).`) : toast.info("Aucune table des matières à supprimer."); }}><Trash2 className="h-4 w-4" /> Supprimer</Button>}
            </div>
            {(tocSettingsOpen || showSubcategory("Niveaux de titres")) && showSubcategory("Paramètres", "Niveaux de titres") && <section className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3" aria-label="Paramètres de la table des matières">
              <label className="flex flex-col gap-1 text-xs">Niveaux de titres
                <select aria-label="Niveau maximal des titres" className="h-9 rounded-md border border-input bg-background px-2" value={tocMaxLevel} onChange={event => setTocMaxLevel(event.target.value)}>
                  {[1,2,3,4,5,6].map(level => <option key={level} value={String(level)}>Jusqu’au niveau {level}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs">Style du titre
                <select aria-label="Style du titre de la table des matières" className="h-9 rounded-md border border-input bg-background px-2" value={tocTitleLevel} onChange={event => setTocTitleLevel(event.target.value)}>
                  <option value="2">Grand titre</option><option value="3">Classique</option><option value="4">Compact</option>
                </select>
              </label>
              <p className="col-span-2 text-xs text-muted-foreground">Le niveau choisi filtre les titres repris. Les modifications du plan sont répercutées automatiquement dans la table.</p>
            </section>}
            <span className="text-xs text-muted-foreground">{tocLines(editor, Number(tocMaxLevel) || 6).length} titre(s) détecté(s) jusqu’au niveau {tocMaxLevel}.</span>
          </div>
        )}
        {activeMenu === "En-tête" && (
          <div className="flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Outils autonomes de l’en-tête">
            {showSubcategory("Insérer") && <>
              <Button type="button" size="sm" variant="outline" onClick={() => editMargin("header")}><PanelTop className="h-4 w-4" /> Accéder à l’en-tête</Button>
              <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">Texte de l’en-tête
                <Input aria-label="Texte de l’en-tête" value={settings.headerText || ""} onChange={e => setSettings(s => ({ ...s, headerText: e.target.value }))} placeholder="Saisir le texte de l’en-tête" />
              </label>
            </>}
            {showSubcategory("Alignement") && <label className="flex flex-col gap-1 text-xs">Alignement
              <select aria-label="Alignement de l’en-tête" className="h-9 rounded-md border border-input bg-background px-2" value={settings.headerAlign || "center"} onChange={e => setSettings(s => ({ ...s, headerAlign: e.target.value as "left" | "center" | "right" }))}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select>
            </label>}
            {showSubcategory("Position") && <label className="flex flex-col gap-1 text-xs">Distance du bord
              <select aria-label="Distance de l’en-tête depuis le bord" className="h-9 rounded-md border border-input bg-background px-2" value={settings.headerDistance || "1.25cm"} onChange={e => setSettings(s => ({ ...s, headerDistance: e.target.value }))}>{["0.5cm","1cm","1.25cm","1.5cm","2cm","2.5cm"].map(v => <option key={v} value={v}>{v}</option>)}</select>
            </label>}
            {showSubcategory("Première page différente") && <>
              <Button type="button" size="sm" variant={settings.differentFirstPage ? "secondary" : "outline"} aria-pressed={Boolean(settings.differentFirstPage)} onClick={() => setSettings(s => ({ ...s, differentFirstPage: !s.differentFirstPage }))}>Première page différente</Button>
              {settings.differentFirstPage && <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">En-tête de première page
                <Input aria-label="En-tête de première page" value={settings.firstHeaderText || ""} onChange={e => setSettings(s => ({ ...s, firstHeaderText: e.target.value }))} placeholder="Texte spécifique à la première page" />
              </label>}
            </>}
            {showSubcategory("Pages paires et impaires") && <>
              <Button type="button" size="sm" variant={settings.differentOddEvenPages ? "secondary" : "outline"} aria-pressed={Boolean(settings.differentOddEvenPages)} onClick={() => setSettings(s => ({ ...s, differentOddEvenPages: !s.differentOddEvenPages }))}>Pages paires et impaires différentes</Button>
              {settings.differentOddEvenPages && <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">En-tête des pages paires
                <Input aria-label="En-tête des pages paires" value={settings.evenHeaderText ?? settings.headerText ?? ""} onChange={e => setSettings(s => ({ ...s, evenHeaderText: e.target.value }))} placeholder="Texte des pages paires" />
              </label>}
            </>}
            {showSubcategory("Modèles") && <div className="flex flex-wrap items-center gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => setSettings(s => ({ ...s, headerText: "Titre du document", headerAlign: "center" }))}>Modèle · Titre centré</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setSettings(s => ({ ...s, headerText: "BERCEAU DU SAVOIR", headerAlign: "left" }))}>Modèle · Institution</Button>
            </div>}
            {showSubcategory("Supprimer") && <Button type="button" size="sm" variant="ghost" onClick={() => setSettings(s => ({ ...s, headerText: "", firstHeaderText: "", evenHeaderText: "" }))}>Supprimer l’en-tête</Button>}
          </div>
        )}
        {activeMenu === "Pied de page" && (
          <div className="flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Outils autonomes du pied de page">
            {showSubcategory("Insérer") && <>
              <Button type="button" size="sm" variant="outline" onClick={() => editMargin("footer")}><PanelBottom className="h-4 w-4" /> Accéder au pied de page</Button>
              <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">Texte du pied de page
                <Input aria-label="Texte du pied de page" value={settings.footerText || ""} onChange={e => setSettings(s => ({ ...s, footerText: e.target.value }))} placeholder="Saisir le texte du pied de page" />
              </label>
            </>}
            {showSubcategory("Alignement") && <label className="flex flex-col gap-1 text-xs">Alignement
              <select aria-label="Alignement du pied de page" className="h-9 rounded-md border border-input bg-background px-2" value={settings.footerAlign || "center"} onChange={e => setSettings(s => ({ ...s, footerAlign: e.target.value as "left" | "center" | "right" }))}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select>
            </label>}
            {showSubcategory("Position") && <label className="flex flex-col gap-1 text-xs">Distance du bord
              <select aria-label="Distance du pied depuis le bord" className="h-9 rounded-md border border-input bg-background px-2" value={settings.footerDistance || "1.25cm"} onChange={e => setSettings(s => ({ ...s, footerDistance: e.target.value }))}>{["0.5cm","1cm","1.25cm","1.5cm","2cm","2.5cm"].map(v => <option key={v} value={v}>{v}</option>)}</select>
            </label>}
            {showSubcategory("Première page différente") && <>
              <Button type="button" size="sm" variant={settings.differentFirstPage ? "secondary" : "outline"} aria-pressed={Boolean(settings.differentFirstPage)} onClick={() => setSettings(s => ({ ...s, differentFirstPage: !s.differentFirstPage }))}>Première page différente</Button>
              {settings.differentFirstPage && <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">Pied de première page
                <Input aria-label="Pied de première page" value={settings.firstFooterText || ""} onChange={e => setSettings(s => ({ ...s, firstFooterText: e.target.value }))} placeholder="Texte spécifique à la première page" />
              </label>}
            </>}
            {showSubcategory("Pages paires et impaires") && <>
              <Button type="button" size="sm" variant={settings.differentOddEvenPages ? "secondary" : "outline"} aria-pressed={Boolean(settings.differentOddEvenPages)} onClick={() => setSettings(s => ({ ...s, differentOddEvenPages: !s.differentOddEvenPages }))}>Pages paires et impaires différentes</Button>
              {settings.differentOddEvenPages && <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs">Pied de page des pages paires
                <Input aria-label="Pied de page des pages paires" value={settings.evenFooterText ?? settings.footerText ?? ""} onChange={e => setSettings(s => ({ ...s, evenFooterText: e.target.value }))} placeholder="Texte des pages paires" />
              </label>}
            </>}
            {showSubcategory("Modèles") && <div className="flex flex-wrap items-center gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => setSettings(s => ({ ...s, footerText: "© " + new Date().getFullYear() + " · BERSA", footerAlign: "center" }))}>Modèle · Copyright</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setSettings(s => ({ ...s, footerText: "Document confidentiel", footerAlign: "right" }))}>Modèle · Confidentiel</Button>
            </div>}
            {showSubcategory("Numéro de page") && <Button type="button" size="sm" variant={settings.pageNumbers ? "secondary" : "outline"} aria-pressed={Boolean(settings.pageNumbers)} onClick={() => setSettings(s => ({ ...s, pageNumbers: !s.pageNumbers, pageNumberPosition: "footer" }))}>Numéros de page</Button>}
            {showSubcategory("Format des numéros") && <label className="flex flex-col gap-1 text-xs">Format des numéros
              <select aria-label="Format des numéros de page" className="h-9 rounded-md border border-input bg-background px-2" value={settings.pageNumberFormat || "arabic"} onChange={e => setSettings(s => ({ ...s, pageNumberFormat: e.target.value as "arabic" | "roman" }))}><option value="arabic">1, 2, 3</option><option value="roman">i, ii, iii</option></select>
            </label>}
            {showSubcategory("Supprimer") && <Button type="button" size="sm" variant="ghost" onClick={() => setSettings(s => ({ ...s, footerText: "", firstFooterText: "", evenFooterText: "" }))}>Supprimer le pied de page</Button>}
          </div>
        )}
        {activeMenu === "Références" && (
          <div className="flex w-full flex-col gap-3 border-t pt-3" role="group" aria-label="Références du document">
            <section className="flex flex-col gap-2" aria-label="Table des matières">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><BookOpen className="h-4 w-4" />Table des matières</strong>
                <div className="flex flex-wrap items-center gap-1">
                  {btn(<Plus className="h-4 w-4" />, "Insérer une table des matières", handleInsertTOC)}
                  {btn(<CheckSquare className="h-4 w-4" />, "Actualiser la table des matières", () => { refreshToc(editor, true, Number(tocMaxLevel) || 6); toast.success("Table des matières actualisée."); })}
                  {btn(<Trash2 className="h-4 w-4" />, "Supprimer la table des matières", () => { const count = removeToc(editor); count ? toast.success(`${count} table(s) des matières supprimée(s).`) : toast.info("Aucune table des matières à supprimer."); })}
                </div>
              </div>
              <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">La table reprend les styles de titres du document et se met à jour automatiquement après les modifications.</p>
            </section>
            <section className="flex flex-col gap-2" aria-label="Notes de bas de page">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><FileText className="h-4 w-4" />Notes de bas de page <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{footnotes.length}</span></strong>
                <div className="flex flex-wrap items-center gap-1">
                  {btn(<Plus className="h-4 w-4" />, "Insérer une note", note)}
                  {btn(<ArrowLeft className="h-4 w-4" />, "Note précédente", () => {
                    if (!footnotes.length) { toast.info("Aucune note dans ce document."); return; }
                    const pos = editor.state.selection.from;
                    const index = footnotes.reduce((best, item, i) => Math.abs(item.pos - pos) < Math.abs(footnotes[best]!.pos - pos) ? i : best, 0);
                    const target = footnotes[(index - 1 + footnotes.length) % footnotes.length]!;
                    editor.chain().focus().setNodeSelection(target.pos).scrollIntoView().run();
                  })}
                  {btn(<ArrowRight className="h-4 w-4" />, "Note suivante", () => {
                    if (!footnotes.length) { toast.info("Aucune note dans ce document."); return; }
                    const pos = editor.state.selection.from;
                    const index = footnotes.reduce((best, item, i) => Math.abs(item.pos - pos) < Math.abs(footnotes[best]!.pos - pos) ? i : best, 0);
                    const target = footnotes[(index + 1) % footnotes.length]!;
                    editor.chain().focus().setNodeSelection(target.pos).scrollIntoView().run();
                  })}
                </div>
              </div>
              {footnotes.length ? (
                <div className="flex max-h-28 flex-col gap-1 overflow-y-auto" aria-label="Liste des notes de bas de page">
                  {footnotes.map(item => (
                    <div key={item.pos} className="flex min-w-0 items-center gap-1 rounded-md border border-border px-2 py-1">
                      <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 justify-start gap-2 px-1 text-left text-xs" aria-label={`Aller à la note ${item.displayNumber}`} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setNodeSelection(item.pos).scrollIntoView().run()}>
                        <Hash className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Note {item.displayNumber} · {item.note || "Contenu à compléter"}</span>
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-destructive" aria-label={`Supprimer la note ${item.displayNumber}`} onClick={() => {
                        if (!window.confirm(`Supprimer la note de bas de page ${item.displayNumber} ?`)) return;
                        deleteFootnote(editor, item.pos);
                        force(x => x + 1);
                        toast.success("Note supprimée.");
                      }}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                  ))}
                </div>
              ) : <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">Aucune note. Placez le curseur à l’endroit voulu puis insérez une note.</p>}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px]">Numérotation
                  <select aria-label="Format de numérotation des notes" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={footnotes.length ? String(editor.state.doc.nodeAt(footnotes[0]!.pos)?.attrs["numberFormat"] || "arabic") : "arabic"} disabled={!footnotes.length} onChange={e => {
                    const ok = applyFootnoteOptions(editor, { numberFormat: e.target.value as "arabic" | "roman" | "letters" });
                    ok ? toast.success("Numérotation des notes mise à jour.") : toast.info("Insérez d’abord une note.");
                    force(x => x + 1);
                  }}><option value="arabic">1, 2, 3</option><option value="roman">i, ii, iii</option><option value="letters">a, b, c</option></select>
                </label>
                <label className="flex flex-col gap-1 text-[11px]">Séparateur
                  <select aria-label="Style du séparateur des notes" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={footnotes[0]?.separatorStyle || "solid"} disabled={!footnotes.length} onChange={e => {
                    const ok = applyFootnoteOptions(editor, { separatorStyle: e.target.value as "solid" | "dotted" | "double" | "none" });
                    ok ? toast.success("Séparateur des notes mis à jour.") : toast.info("Insérez d’abord une note.");
                    force(x => x + 1);
                  }}><option value="solid">Trait continu</option><option value="dotted">Pointillé</option><option value="double">Double trait</option><option value="none">Aucun</option></select>
                </label>
              </div>
            </section>
            <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label="Sources et bibliographie">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><BookOpen className="h-4 w-4" />Sources et bibliographie <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{sources.length}</span></strong>
                {btn(<Plus className="h-4 w-4" />, sourceFormOpen ? "Fermer le formulaire de source" : "Ajouter une source", () => setSourceFormOpen(value => !value), sourceFormOpen)}
              </div>
              {sourceFormOpen && <div className="grid grid-cols-1 gap-2 rounded-lg border border-border p-2 sm:grid-cols-2" role="group" aria-label="Formulaire d’ajout d’une source">
                <label className="flex flex-col gap-1 text-xs">Auteur (Nom, Prénom)
                  <Input aria-label="Auteur de la source" value={sourceDraft.author} onChange={event => setSourceDraft(current => ({ ...current, author: event.target.value }))} placeholder="Dupont, Marie" />
                </label>
                <label className="flex flex-col gap-1 text-xs">Année
                  <Input aria-label="Année de la source" inputMode="numeric" value={sourceDraft.year} onChange={event => setSourceDraft(current => ({ ...current, year: event.target.value }))} placeholder="2026" />
                </label>
                <label className="flex flex-col gap-1 text-xs sm:col-span-2">Titre
                  <Input aria-label="Titre de la source" value={sourceDraft.title} onChange={event => setSourceDraft(current => ({ ...current, title: event.target.value }))} placeholder="Titre de l’ouvrage ou de l’article" />
                </label>
                <label className="flex flex-col gap-1 text-xs sm:col-span-2">Éditeur ou publication
                  <Input aria-label="Éditeur de la source" value={sourceDraft.publisher} onChange={event => setSourceDraft(current => ({ ...current, publisher: event.target.value }))} placeholder="Maison d’édition ou revue" />
                </label>
                <label className="flex flex-col gap-1 text-xs sm:col-span-2">URL de la source (facultatif)
                  <Input aria-label="URL de la source" value={sourceDraft.url} onChange={event => setSourceDraft(current => ({ ...current, url: event.target.value }))} placeholder="https://…" />
                </label>
                <label className="flex flex-col gap-1 text-xs sm:col-span-2">DOI (facultatif)
                  <Input aria-label="DOI de la source" value={sourceDraft.doi} onChange={event => setSourceDraft(current => ({ ...current, doi: event.target.value }))} placeholder="10.xxxx/xxxxx" />
                </label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <Button type="button" size="sm" onClick={saveSource}>Enregistrer la source</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSourceFormOpen(false)}>Annuler</Button>
                </div>
              </div>}
              {sources.length ? <div className="flex max-h-40 flex-col gap-1 overflow-y-auto" aria-label="Liste des sources bibliographiques">
                {sources.map(source => <article key={source.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border p-2">
                  <div className="min-w-0 flex-1">
                    <strong className="block break-words text-xs">{source.author} ({source.year})</strong>
                    <span className="block break-words text-xs text-muted-foreground">{source.title}{source.publisher ? ` · ${source.publisher}` : ""}</span>
                  </div>
                  <Button type="button" size="sm" variant="outline" onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => insertSourceCitation(source)}>Citer</Button>
                  <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-destructive" aria-label={`Supprimer la source ${source.author}`} onClick={() => setSources(current => current.filter(item => item.id !== source.id))}><Trash2 className="h-4 w-4" /></Button>
                </article>)}
              </div> : <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">Aucune source. Ajoutez une notice pour insérer des citations dans le texte.</p>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-[11px]">Style
                  <select aria-label="Style bibliographique" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={citationStyle} onChange={event => setCitationStyle(event.target.value as CitationStyle)}><option value="apa">APA 7e édition</option><option value="mla">MLA 9e édition</option><option value="chicago">Chicago auteur-date</option></select>
                </label>
                <Button type="button" size="sm" variant="secondary" disabled={!sources.length} onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={insertSourceBibliography}>Insérer la bibliographie {citationStyle.toUpperCase()}</Button>
                <span className="text-[10px] text-muted-foreground">Les notices sont conservées localement sur cet appareil.</span>
              </div>
            </section>
            <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label="Signets du document">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><BookmarkIcon className="h-4 w-4" />Signets <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{bookmarks.length}</span></strong>
                <div className="flex flex-wrap items-center gap-1">
                  {btn(<BookmarkIcon className="h-4 w-4" />, "Créer un signet", addBookmark)}
                  {btn(<Trash2 className="h-4 w-4" />, "Supprimer le signet sélectionné", removeSelectedBookmark)}
                </div>
              </div>
              {bookmarks.length ? (
                <label className="flex min-w-0 items-center gap-2 rounded-md border border-input px-2 py-1 text-xs">
                  <span className="shrink-0">Atteindre</span>
                  <select aria-label="Atteindre un signet" className="min-w-0 flex-1 bg-background py-1" value="" onChange={e => { if (e.target.value) goBookmark(e.target.value); }}>
                    <option value="">Choisir un signet…</option>
                    {bookmarks.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
              ) : <p className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">Aucun signet. Sélectionnez un passage pour en créer un.</p>}
            </section>
          </div>
        )}

        {activeMenu === "Commentaire" && (
          <div className="flex flex-wrap items-center gap-2 p-2" role="group" aria-label="Insertion d’un commentaire">
            {btn(<Plus className="w-4 h-4 text-amber-500" />, "Insérer un commentaire", insertComment)}
            <p className="w-full text-xs text-muted-foreground">Sélectionnez d’abord le passage du document à commenter.</p>
          </div>
        )}
        {/* Réviser : langue, lecture et statistiques du document. */}
        {activeMenu === "Révision linguistique" && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Langue, lecture et statistiques">
            {showSubcategory("Statistiques") && btn(<Hash className="w-4 h-4" />, "Nombre de mots", () => {
              const text = editor.state.selection.empty ? editor.getText() : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
              const words = (text.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
              const paras = editor.state.selection.empty ? editor.state.doc.childCount : text.split(/\n+/).filter(Boolean).length;
              toast.info(`${words} mots · ${text.replace(/\s/g, "").length} caractères (sans espaces) · ${text.length} avec espaces · ${paras} paragraphes · ${pagesCount} page(s)`, { duration: 8000 });
            })}
            {showSubcategory("Lecture vocale") && btn(<BookOpen className="w-4 h-4" />, speaking ? "Arrêter la lecture" : "Lecture vocale", () => {
              if (!("speechSynthesis" in window)) { toast.error("La lecture vocale n'est pas disponible sur cet appareil."); return; }
              if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return; }
              const text = editor.state.selection.empty ? editor.getText() : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
              if (!text.trim()) { toast.info("Le papier est vide."); return; }
              const u = new SpeechSynthesisUtterance(text.slice(0, 30000)); u.lang = "fr-FR"; u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false);
              window.speechSynthesis.speak(u); setSpeaking(true);
            }, speaking)}
            {showSubcategory("Orthographe et grammaire") && btn(<CheckSquare className="w-4 h-4" />, settings.spellcheck === false ? "Orthographe désactivée" : "Vérification orthographique", () => { const on = settings.spellcheck === false; editor.view.dom.setAttribute("spellcheck", String(on)); setSettings(s => ({ ...s, spellcheck: on })); toast.success(on ? "Les fautes sont soulignées sur le papier" : "Soulignement des fautes désactivé"); }, settings.spellcheck !== false)}
            {showSubcategory("Traduction et langue") && <label className="flex h-8 items-center gap-1 rounded-md border border-input px-2 text-[11px]"><span>Langue</span><select aria-label="Langue de vérification orthographique" className="max-w-[112px] bg-background" value={settings.spellcheckLanguage || "fr-FR"} onChange={e => { const language = e.target.value; editor.view.dom.setAttribute("lang", language); setSettings(s => ({ ...s, spellcheckLanguage: language })); toast.success(`Langue de correction : ${language}`); }}><option value="fr-FR">Français</option><option value="en-US">English</option><option value="sw">Kiswahili</option><option value="ln">Lingála</option><option value="pt-PT">Português</option><option value="es-ES">Español</option></select></label>}
            {showSubcategory("Amélioration du texte") && btn(<Sparkles className="w-4 h-4 text-gold" />, "Correction & style BERSA", correct)}
            {showSubcategory("Traduction et langue") && translate && <select aria-label="Traducteur" value="" onChange={e => { const v = e.target.value; if (v) translate(v); }} className="shrink-0 h-7 px-1 text-[11px] rounded-md border border-input bg-background">
              <option value="">Traducteur…</option>
              {["anglais", "français", "lingala", "swahili", "espagnol", "portugais", "allemand", "arabe"].map(l => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
            </select>}

          </div>
        )}
        {/* Révision et contrôle du document */}
        {activeMenu === "Révision" && (
          <div className="flex w-full flex-col gap-3 border-t pt-3" role="group" aria-label="Commentaires et suivi des modifications">
            <section className="flex flex-col gap-2" aria-label="Commentaires du document">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><MessageSquare className="h-4 w-4" />Commentaires <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{comments.length}</span></strong>
                <div className="flex flex-wrap items-center gap-1">
                  {btn(<MessageSquare className="h-4 w-4" />, "Nouveau commentaire", insertComment)}
                  {iconOnly(<ChevronLeft className="h-4 w-4" />, () => navigateReviewComment(-1), false, "Commentaire précédent")}
                  {iconOnly(<ChevronRight className="h-4 w-4" />, () => navigateReviewComment(1), false, "Commentaire suivant")}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {btn(<Eye className="h-4 w-4" />, settings.showComments === false ? "Afficher les commentaires" : "Masquer les commentaires", () => setSettings(s => ({ ...s, showComments: s.showComments === false })), settings.showComments !== false)}
                {btn(<Signature className="h-4 w-4" />, "Nom du réviseur", () => {
                  const current = localStorage.getItem("bersa_review_author") || "";
                  const value = window.prompt("Nom affiché dans les commentaires :", current);
                  if (value === null) return;
                  localStorage.setItem("bersa_review_author", value.trim());
                  toast.success(value.trim() ? "Nom du réviseur enregistré." : "Nom du réviseur effacé.");
                })}
              </div>
              {comments.length > 0 ? (
                <div className="flex flex-col gap-2" aria-label="Liste des commentaires">
                  {comments.map((comment, index) => (
                    <article key={`comment-${comment.from}-${index}`} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2">
                      <button type="button" className="min-w-0 flex-1 text-left text-xs" onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => focusReviewComment(index)} aria-label={`Aller au commentaire ${index + 1}`}>
                        <span className="mb-0.5 block font-semibold">Commentaire {index + 1}</span>
                        <span className="block break-words text-muted-foreground">{comment.text || "Commentaire sans texte"}</span>
                      </button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Modifier le commentaire ${index + 1}`} title="Modifier le commentaire" onClick={() => {
                        const separator = comment.text.indexOf(" : ");
                        const author = separator > 0 ? comment.text.slice(0, separator).trim() : "";
                        const currentText = separator > 0 ? comment.text.slice(separator + 3) : comment.text;
                        const nextText = window.prompt("Modifier le commentaire :", currentText);
                        if (nextText === null) return;
                        if (!nextText.trim()) { toast.info("Le commentaire ne peut pas être vide."); return; }
                        const value = author ? `${author} : ${nextText.trim()}` : nextText.trim();
                        if (updateComment(editor, comment.from, comment.to, value)) { force(x => x + 1); toast.success("Commentaire modifié."); }
                      }}><PenLine className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-destructive" aria-label={`Supprimer le commentaire ${index + 1}`} title="Supprimer le commentaire" onClick={() => {
                        if (!window.confirm("Supprimer ce commentaire ?")) return;
                        removeComment(editor, comment.from, comment.to);
                        force(x => x + 1);
                        toast.success("Commentaire supprimé.");
                      }}><Trash2 className="h-4 w-4" /></Button>
                    </article>
                  ))}
                </div>
              ) : <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">Aucun commentaire. Sélectionnez un passage puis touchez « Nouveau commentaire ».</p>}
            </section>

            <section className="flex flex-col gap-2 border-t border-border pt-3" aria-label="Suivi des modifications">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="flex items-center gap-2 text-xs"><CheckSquare className="h-4 w-4" />Suivi des modifications <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{trackedCount}</span></strong>
                {btn(<CheckSquare className="h-4 w-4" />, tracking ? "Désactiver le suivi" : "Activer le suivi", () => {
                  setTracking(editor, !tracking);
                  force(x => x + 1);
                  toast.success(tracking ? "Suivi des modifications désactivé." : "Suivi activé : les ajouts et suppressions de texte seront marqués.");
                }, tracking)}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {btn(<Eye className="h-4 w-4" />, settings.showRevisions === false ? "Afficher les révisions" : "Masquer les révisions", () => setSettings(s => ({ ...s, showRevisions: s.showRevisions === false })), settings.showRevisions !== false)}
                {btn(<Pilcrow className="h-4 w-4" />, settings.showMarks ? "Masquer les marques de paragraphe" : "Afficher les marques de paragraphe", () => setSettings(s => ({ ...s, showMarks: !s.showMarks })), !!settings.showMarks)}
                {btn(<CheckSquare className="h-4 w-4" />, "Tout accepter", () => {
                  if (!trackedCount) { toast.info("Aucune modification suivie à accepter."); return; }
                  if (!window.confirm(`Accepter les ${trackedCount} modification(s) suivie(s) ?`)) return;
                  const count = acceptAll(editor);
                  force(x => x + 1);
                  toast.success(`${count} modification(s) acceptée(s).`);
                })}
                {btn(<Trash2 className="h-4 w-4" />, "Tout refuser", () => {
                  if (!trackedCount) { toast.info("Aucune modification suivie à refuser."); return; }
                  if (!window.confirm(`Refuser les ${trackedCount} modification(s) suivie(s) ?`)) return;
                  const count = rejectAll(editor);
                  force(x => x + 1);
                  toast.success(`${count} modification(s) refusée(s).`);
                })}
              </div>
              {trackedCount > 0 ? (
                <div className="flex flex-col gap-2" aria-label="Liste des modifications suivies">
                  {trackedInsertions.map((revision, index) => (
                    <article key={`revision-${revision.from}-${index}`} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2">
                      <button type="button" className="min-w-0 flex-1 text-left text-xs" onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().setTextSelection({ from: revision.from, to: revision.to }).scrollIntoView().run()} aria-label={`Aller à la modification ${index + 1}`}>
                        <span className="mb-0.5 block font-semibold">Ajout suivi {index + 1}</span>
                        <span className="block break-words text-muted-foreground">{revision.text || "Texte ajouté"}</span>
                      </button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Accepter la modification ${index + 1}`} title="Accepter" onClick={() => {
                        if (acceptTrackedInsertion(editor, revision.from, revision.to)) { force(x => x + 1); toast.success("Modification acceptée."); }
                      }}><CheckSquare className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-destructive" aria-label={`Refuser la modification ${index + 1}`} title="Refuser" onClick={() => {
                        if (!window.confirm("Refuser cette modification et retirer le texte ajouté ?")) return;
                        if (rejectTrackedInsertion(editor, revision.from, revision.to)) { force(x => x + 1); toast.success("Modification refusée."); }
                      }}><Trash2 className="h-4 w-4" /></Button>
                    </article>
                  ))}
                  {trackedDeletions.map((revision, index) => (
                    <article key={`revision-delete-${revision.from}-${index}`} className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-background p-2">
                      <button type="button" className="min-w-0 flex-1 text-left text-xs" onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().setTextSelection({ from: revision.from, to: revision.to }).scrollIntoView().run()} aria-label={`Aller à la suppression suivie ${index + 1}`}>
                        <span className="mb-0.5 block font-semibold">Suppression suivie {index + 1}</span>
                        <span className="block break-words text-muted-foreground line-through">{revision.text || "Texte supprimé"}</span>
                      </button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Accepter la suppression ${index + 1}`} title="Accepter la suppression" onClick={() => {
                        if (acceptTrackedDeletion(editor, revision.from, revision.to)) { force(x => x + 1); toast.success("Suppression acceptée."); }
                      }}><CheckSquare className="h-4 w-4" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-destructive" aria-label={`Refuser la suppression ${index + 1}`} title="Refuser la suppression" onClick={() => {
                        if (rejectTrackedDeletion(editor, revision.from, revision.to)) { force(x => x + 1); toast.success("Suppression refusée : texte restauré."); }
                      }}><RotateCcw className="h-4 w-4" /></Button>
                    </article>
                  ))}
                </div>
              ) : <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">Aucune modification suivie dans ce document. Activez le suivi avant de modifier le texte.</p>}
              <p className="text-[10px] leading-relaxed text-muted-foreground">Les ajouts et suppressions de texte suivis peuvent être acceptés ou refusés individuellement ou ensemble. Les suppressions de blocs ou de structures complètes restent hors suivi automatique.</p>
            </section>
          </div>
        )}
        
        {activeMenu === "Écrire" && (
          <div className="flex flex-col gap-3 p-2" role="group" aria-label="Outils Écrire">
            <section className="flex flex-wrap items-center gap-2">
              <strong className="w-full text-xs">{initialSubcategory || "Stylet"}</strong>
              {showSubcategory("Dessin manuscrit") && btn(<PenLine className="w-4 h-4" />, "Dessin libre au doigt ou au stylet", () => openInkDrawing("manuscrit"))}
              {showSubcategory("Stylet") && btn(<PenLine className="w-4 h-4" />, "Tracer au stylet sur la feuille", () => openInkDrawing("stylet"))}
              {showSubcategory("Crayon") && btn(<PenLine className="w-4 h-4" />, "Tracer au crayon sur la feuille", () => openInkDrawing("crayon"))}
              {showSubcategory("Surligneur") && btn(<Highlighter className="w-4 h-4" />, "Surligner le texte sélectionné", () => {
                if (editor.state.selection.empty) { toast.info("Sélectionnez d’abord le texte à surligner."); return; }
                editor.chain().focus().setHighlight({ color: inkColor }).run();
              })}
              {showSubcategory("Gomme") && btn(<Eraser className="w-4 h-4" />, "Effacer le trait ou dessin sélectionné", () => {
                if (!(editor.state.selection instanceof NodeSelection) || editor.state.selection.node.type.name !== "writerShape") { toast.info("Sélectionnez d’abord un trait ou un dessin sur la feuille."); return; }
                const removed = editor.chain().focus().deleteSelection().run();
                removed ? toast.success("Trait ou dessin effacé.") : toast.error("Impossible d’effacer ce dessin.");
              })}
            </section>
            {showSubcategory("Couleurs et épaisseurs") && <section className="flex flex-wrap items-center gap-2 border-t pt-3">
              <strong className="w-full text-xs">Couleurs du stylet et du surligneur</strong>
              {([["#facc15", "Jaune"], ["#f9a8d4", "Rose"], ["#fde68a", "Jaune clair"], ["#93c5fd", "Bleu"], ["#94a3b8", "Gris"]] as const).map(([color, label]) => (
                <button key={color} type="button" aria-label={`Couleur ${label}`} title={label} onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={() => setInkColor(color)} className={`h-8 w-8 rounded-full border ${inkColor === color ? "ring-2 ring-primary ring-offset-2" : "border-slate-300"}`} style={{ backgroundColor: color }} />
              ))}
              <label className="flex items-center gap-2 text-xs">Couleur personnalisée
                <input aria-label="Couleur personnalisée du stylet" type="color" value={inkColor} onChange={event => setInkColor(event.target.value)} className="h-8 w-9 rounded border border-input bg-background" />
              </label>
            </section>}
            {showSubcategory("Couleurs et épaisseurs") && <section className="flex flex-wrap items-center gap-2 border-t pt-3">
              <strong className="w-full text-xs">Épaisseur du trait</strong>
              <select aria-label="Épaisseur du stylet" className="h-9 min-w-[120px] rounded-md border border-input bg-background px-2 text-xs" value={inkWidth} onChange={event => setInkWidth(event.target.value)}>
                {["1", "2", "3", "4", "6", "8"].map(value => <option key={value} value={value}>{value} px</option>)}
              </select>
              <span className="text-[10px] text-muted-foreground">La couleur et l’épaisseur sont appliquées aux nouveaux traits. Le surligneur utilise la couleur choisie.</span>
            </section>}
            {showSubcategory("Gestion des dessins") && <section className="flex flex-col gap-2 border-t pt-3" aria-label="Gestion des dessins du document">
              <strong className="w-full text-xs">Gestion des dessins · {writerShapeItems.length}</strong>
              <p className="text-xs text-muted-foreground">Choisissez un dessin pour le sélectionner directement sur la feuille. Ses poignées permettent ensuite de le déplacer, le redimensionner ou le faire pivoter.</p>
              {writerShapeItems.length === 0
                ? <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">Aucun dessin vectoriel dans ce document.</p>
                : <div className="grid grid-cols-2 gap-2" role="list" aria-label="Dessins présents dans le document">
                    {writerShapeItems.map((item, index) => (
                      <Button key={item.shapeId || `${item.shape}-${item.pos}`} type="button" size="sm" variant="outline" className="min-w-0 justify-start text-xs" onClick={() => selectWriterShape(item.pos, item.shape)}>
                        <PenLine className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{index + 1}. {item.shape}</span>
                      </Button>
                    ))}
                  </div>}
            </section>}

          </div>
        )}
        {inkDrawingOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-3" role="dialog" aria-modal="true" aria-label={inkToolMode === "stylet" ? "Stylet" : inkToolMode === "crayon" ? "Crayon" : "Dessin manuscrit"}>
            <div className="flex w-full max-w-[520px] flex-col gap-3 rounded-xl border bg-background p-3 shadow-xl">
              <div className="flex items-center justify-between gap-2"><strong className="text-sm">{inkToolMode === "stylet" ? "Stylet" : inkToolMode === "crayon" ? "Crayon" : "Dessin manuscrit"}</strong><button type="button" className="rounded border px-3 py-1 text-xs" onClick={closeInkDrawing}>Fermer</button></div>
              <p className="text-xs text-muted-foreground">Tracez avec le doigt ou un stylet. Le dessin sera ajouté sur la feuille comme objet vectoriel que vous pourrez ensuite sélectionner et modifier.</p>
              <svg viewBox="0 0 320 180" className="w-full rounded-lg border bg-white" style={{ touchAction: "none", aspectRatio: "16 / 9" }} aria-label="Surface de dessin tactile"
                onPointerDown={event => {
                  // Un seul pointeur peut piloter le tracé à la fois : un second doigt
                  // ne doit ni voler la capture ni démarrer un segment parasite.
                  if (inkDrawingPointerId.current !== null) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  inkDrawingPointerId.current = event.pointerId;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = Math.max(0, Math.min(320, (event.clientX - rect.left) * 320 / rect.width));
                  const y = Math.max(0, Math.min(180, (event.clientY - rect.top) * 180 / rect.height));
                  inkDrawingPoints.current.push([[x, y]]);
                  setInkDrawingPath(inkDrawingPoints.current.map(segment => `M ${segment.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(" L ")}`).join(" "));
                }}
                onPointerMove={event => {
                  if (inkDrawingPointerId.current !== event.pointerId) return;
                  const segment = inkDrawingPoints.current[inkDrawingPoints.current.length - 1];
                  if (!segment) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = Math.max(0, Math.min(320, (event.clientX - rect.left) * 320 / rect.width));
                  const y = Math.max(0, Math.min(180, (event.clientY - rect.top) * 180 / rect.height));
                  segment.push([x, y]);
                  setInkDrawingPath(inkDrawingPoints.current.map(points => `M ${points.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(" L ")}`).join(" "));
                }}
                onPointerUp={event => {
                  if (inkDrawingPointerId.current !== event.pointerId) return;
                  // Inclure la position finale, même si aucun dernier pointermove n’a été émis.
                  const segment = inkDrawingPoints.current[inkDrawingPoints.current.length - 1];
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = Math.max(0, Math.min(320, (event.clientX - rect.left) * 320 / rect.width));
                  const y = Math.max(0, Math.min(180, (event.clientY - rect.top) * 180 / rect.height));
                  const last = segment?.[segment.length - 1];
                  if (segment && (!last || Math.abs(last[0] - x) > 0.1 || Math.abs(last[1] - y) > 0.1)) {
                    segment.push([x, y]);
                    setInkDrawingPath(inkDrawingPoints.current.map(points => `M ${points.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(" L ")}`).join(" "));
                  }
                  inkDrawingPointerId.current = null;
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                }}
                onPointerCancel={event => {
                  if (inkDrawingPointerId.current !== event.pointerId) return;
                  inkDrawingPointerId.current = null;
                  // Un geste interrompu ne doit pas laisser un trait partiel dans le dessin.
                  inkDrawingPoints.current.pop();
                  setInkDrawingPath(inkDrawingPoints.current.map(segment => `M ${segment.map(([px, py]) => `${px.toFixed(1)} ${py.toFixed(1)}`).join(" L ")}`).join(" "));
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                }}>
                <path d={inkDrawingPath} fill="none" stroke={inkToolMode === "crayon" ? "#64748b" : inkColor} strokeWidth={(inkToolMode === "crayon" ? Math.max(1, Number(inkWidth) * 0.65) : Number(inkWidth)) * 1.5} strokeDasharray={inkToolMode === "crayon" ? "2 1" : undefined} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => { inkDrawingPoints.current = []; inkDrawingPointerId.current = null; setInkDrawingPath(""); }}>Effacer le tracé</Button><Button type="button" disabled={!inkDrawingPath} onClick={() => { const shapeId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `ink-${Date.now()}`; const stroke = inkToolMode === "crayon" ? "#64748b" : inkColor; const strokeWidth = inkToolMode === "crayon" ? Math.max(1, Number(inkWidth) * 0.65) : Number(inkWidth); const shape = inkToolMode === "stylet" ? "Dessin au stylet" : inkToolMode === "crayon" ? "Dessin au crayon" : "Dessin manuscrit"; const customPath = inkDrawingPoints.current.map(segment => segment.map(([px, py]) => `${(px / 2).toFixed(1)} ${(py * 100 / 180).toFixed(1)}`).reduce((path, point, index) => `${path}${index ? " L " : "M "}${point}`, "")).join(" "); const inserted = editor.chain().focus().insertContent({ type: "writerShape", attrs: { shape, customPath, width: 320, height: 180, fill: "none", stroke, strokeWidth, shapeId } }).run(); if (inserted) { setInkDrawingOpen(false); setInkDrawingPath(""); inkDrawingPoints.current = []; inkDrawingPointerId.current = null; toast.success("Dessin inséré sur la feuille."); } else toast.error("Impossible d’insérer ce dessin à cet emplacement."); }}>Insérer sur la feuille</Button></div>
            </div>
          </div>
        )}
        {/* 7. AFFICHER */}
        {activeMenu === "Afficher" && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Outils d’affichage du document">
            {showSubcategory("Recherche et remplacement") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Recherche et remplacement</span>
              {btn(<Search className="w-4 h-4" />, "Rechercher et remplacer", () => setFindOpen(o => !o), findOpen)}
              {findOpen && <>
                <Input aria-label="Texte à rechercher" placeholder="Rechercher" value={findText} onChange={e => { setFindText(e.target.value); setActiveFindIndex(-1); }} className="h-8 w-[min(9rem,38vw)] shrink-0 text-xs" />
                <span aria-live="polite" className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{findText ? (findMatches.length ? Math.min(activeFindIndex + 1, findMatches.length) : 0) : 0}/{findMatches.length}</span>
                <Button type="button" size="icon" variant="outline" aria-label="Occurrence précédente" title="Occurrence précédente" className="h-8 w-8 shrink-0" disabled={!findText || !findMatches.length} onClick={() => handleFindNavigate(-1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="outline" aria-label="Occurrence suivante" title="Occurrence suivante" className="h-8 w-8 shrink-0" disabled={!findText || !findTextMatches(editor, findText).length} onClick={() => handleFindNavigate(1)}><ChevronRight className="h-4 w-4" /></Button>
                <Input aria-label="Texte de remplacement" placeholder="Remplacer par" value={replaceText} onChange={e => setReplaceText(e.target.value)} className="h-8 w-[min(9rem,38vw)] shrink-0 text-xs" />
                <Button type="button" size="sm" variant="secondary" className="h-8 shrink-0 text-xs" onClick={handleFindReplace}><Replace className="mr-1 h-3 w-3" />Tout remplacer</Button>
              </>}
            </>}
            {showSubcategory("Confort visuel") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Confort visuel</span>
              {btn(<Eye className="w-4 h-4" />, "Mode nuit", () => setSettings(s => ({ ...s, nightMode: !s.nightMode, eyeCare: false })), !!settings.nightMode)}
              {btn(<Eye className="w-4 h-4 text-amber-600" />, "Protection des yeux", () => setSettings(s => ({ ...s, eyeCare: !s.eyeCare, nightMode: false })), !!settings.eyeCare)}
            </>}
            {showSubcategory("Modes d’affichage") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Modes d’affichage</span>{btn(<FileText className="h-4 w-4" />, "Page d’impression", () => setSettings(s => ({ ...s, viewMode: "page" })), settings.viewMode === "page")}{btn(<PanelsTopLeft className="h-4 w-4" />, "Plusieurs pages", () => setSettings(s => ({ ...s, viewMode: "multiple", zoom: "100%" })), settings.viewMode === "multiple")}{btn(<BookOpen className="h-4 w-4" />, "Lecture mobile", () => setSettings(s => ({ ...s, viewMode: "lecture" })), settings.viewMode === "lecture")}</>}
            {showSubcategory("Progression") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Progression</span><label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><BookOpen className="h-4 w-4" />Lecture
              <input type="range" min={1} max={Math.max(1, pagesCount)} value={Math.min(readPage, pagesCount)} aria-label="Progression de la lecture" className="w-20" onChange={e => { const n = Number(e.target.value); setReadPage(n); goToPage(n); }} />
              <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">{Math.min(readPage, pagesCount)}</span>/{pagesCount}
            </label></>}
            {showSubcategory("Arrière-plan") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Arrière-plan</span>
              <Palette className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="shrink-0 text-xs text-muted-foreground">Fond</span>
              {[["#ffffff", "Aucun (blanc)"], ["#1f2937", "Noir"], ["#9ca3af", "Gris"], ["#bfdbfe", "Bleu"], ["#fed7aa", "Pêche"], ["#fef3c7", "Crème"]].map(([c, n]) => (
                <button key={c} type="button" aria-label={`Arrière-plan ${n}`} title={n} aria-pressed={(settings.pageColor || "#ffffff") === c} onClick={() => setSettings(s => ({ ...s, pageColor: c }))} className={`h-6 w-6 shrink-0 rounded-full border ${(settings.pageColor || "#ffffff") === c ? "ring-2 ring-primary" : "border-border"}`} style={{ background: c }} />
              ))}
            </>}
            {showSubcategory("Navigation") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Navigation</span>
              {btn(<PanelsTopLeft className="h-4 w-4" />, navigationPaneOpen ? "Fermer le volet de navigation" : "Volet de navigation", () => setNavigationPaneOpen(value => !value), navigationPaneOpen)}
              <label className="writer-select-row"><BookmarkIcon className="h-4 w-4" /><span>Signets</span><select aria-label="Signets" value="" onChange={e => { if (e.target.value) goBookmark(e.target.value); }}><option value="">Atteindre un signet ({bookmarks.length})</option>{bookmarks.map(b => <option key={b} value={b}>{b}</option>)}</select></label>
              <label className="writer-select-row"><List className="h-4 w-4" /><span>Plan</span><select aria-label="Plan du document" value="" onChange={e => { const el = headingEls[Number(e.target.value)]; el?.scrollIntoView({ block: "start", behavior: "smooth" }); }}><option value="">Atteindre un titre ({headingEls.length})</option>{headingEls.map((h, i) => <option key={i} value={i}>{"— ".repeat(Number(h.tagName[1]) - 1)}{(h.textContent || "").slice(0, 50)}</option>)}</select></label>
              <label className="writer-select-row"><FileText className="h-4 w-4" /><span>Pages</span><select aria-label="Atteindre une page" value="" onChange={e => { if (e.target.value) goToPage(Number(e.target.value)); }}><option value="">Atteindre une page ({pagesCount})</option>{Array.from({ length: pagesCount }, (_, i) => <option key={i} value={i + 1}>Page {i + 1}</option>)}</select></label>
              {navigationPaneOpen && <div className="w-full rounded-md border border-border bg-background p-2" role="region" aria-label="Volet de navigation">
                <label className="flex items-center gap-2 text-xs font-medium"><Search className="h-4 w-4" />Filtrer les titres<Input aria-label="Recherche dans le plan" value={navigationQuery} onChange={e => setNavigationQuery(e.target.value)} placeholder="Nom du titre…" className="h-8 min-w-0 flex-1 text-xs" /></label>
                {headingEls.filter(h => !navigationQuery.trim() || (h.textContent || "").toLocaleLowerCase().includes(navigationQuery.trim().toLocaleLowerCase())).map((heading, index) => <Button key={index} type="button" variant="ghost" size="sm" className="h-auto justify-start whitespace-normal px-2 py-1 text-left text-xs" onClick={() => heading.scrollIntoView({ block: "start", behavior: "smooth" })}><List className="mr-2 h-3.5 w-3.5 shrink-0" />{"— ".repeat(Number(heading.tagName[1]) - 1)}{(heading.textContent || "Titre sans texte").slice(0, 70)}</Button>)}
                {!headingEls.length && <p className="px-2 py-1 text-xs text-muted-foreground">Aucun titre. Appliquez un style de titre pour créer le plan.</p>}
              </div>}
            </>}
            {showSubcategory("Zoom") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Zoom et ajustement</span>
              {iconOnly(<ZoomOut />, () => setSettings(s => ({ ...s, zoom: String(Math.max(20, (parseFloat(s.zoom) || 100) - 10)) + "%" })), false, "Réduire")}
              <span className="shrink-0 text-xs font-semibold">{Math.round(parseFloat(settings.zoom) || 100)}%</span>
              {iconOnly(<ZoomIn />, () => setSettings(s => ({ ...s, zoom: String(Math.min(400, (parseFloat(s.zoom) || 100) + 10)) + "%" })), false, "Agrandir")}
              {btn(<Maximize className="h-4 w-4" />, "100 %", () => setSettings(s => ({ ...s, zoom: "100%" })), Math.round(parseFloat(settings.zoom) || 100) === 100)}
              {fitPaper && <>{btn(<FileText className="h-4 w-4" />, "Ajuster à la page", () => fitPaper("page"))}{btn(<RectangleHorizontal className="h-4 w-4" />, "Ajuster à la largeur", () => fitPaper("width"))}</>}
            </>}
            {showSubcategory("Maquette et structure") && <><span className="w-full px-1 text-[11px] font-semibold text-muted-foreground">Maquette et structure</span>
              <label className="flex shrink-0 items-center gap-1 text-xs"><PanelTop className="h-4 w-4" /><span>Marges</span><select aria-label="Marges" value={settings.margin} onChange={e => setSettings(s => ({ ...s, margin: e.target.value as PageSettings["margin"], pageInsets: null }))} className="h-8 rounded-md border border-input bg-background px-1"><option value="Normales">Normales</option><option value="Étroites">Étroites</option><option value="Larges">Larges</option></select></label>
              <label className="writer-select-row"><FileText className="h-4 w-4" /><span>Format</span><select aria-label="Taille du papier" value={settings.format} onChange={e => setSettings(s => ({ ...s, format: e.target.value as PageSettings["format"] }))} className="h-8 rounded-md border border-input bg-background px-1 text-xs">{WRITER_PAPER_FORMATS.map(f => <option key={f} value={f}>Papier {writerPaperLabel(f)}</option>)}</select></label>
              <label className="writer-select-row"><RectangleHorizontal className="h-4 w-4" /><span>Orientation</span><select aria-label="Orientation" value={settings.orientation} onChange={e => setSettings(s => ({ ...s, orientation: e.target.value as PageSettings["orientation"] }))} className="h-8 rounded-md border border-input bg-background px-1 text-xs"><option value="Portrait">Portrait</option><option value="Paysage">Paysage</option></select></label>
              {btn(<Layout className="w-4 h-4" />, "Règle", () => setSettings(s => ({ ...s, ruler: !s.ruler })), settings.ruler)}
              {btn(<ListOrdered className="w-4 h-4" />, "Numéros de ligne à l’export DOCX", () => setSettings(s => ({ ...s, lineNumbers: !s.lineNumbers })), settings.lineNumbers)}
              {btn(<Pilcrow className="w-4 h-4" />, "Marques de mise en forme", () => setSettings(s => ({ ...s, showMarks: !s.showMarks })), !!settings.showMarks)}
              {btn(<MessageSquare className="w-4 h-4" />, "Commentaires", () => setSettings(s => ({ ...s, showComments: s.showComments === false })), settings.showComments !== false)}
              {btn(<Eye className="w-4 h-4" />, "Marques de révision", () => setSettings(s => ({ ...s, showRevisions: s.showRevisions === false })), settings.showRevisions !== false)}
              {btn(<Maximize className="w-4 h-4" />, isFull ? "Quitter le plein écran" : "Plein écran", toggleFull, isFull)}
            </>}
          </div>
        )}
      </div>
      {cropDialogOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setCropDialogOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-crop-dialog-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 id="writer-crop-dialog-title" className="text-base font-semibold">Rognage manuel de l’image</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setCropDialogOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">Indiquez le pourcentage à retirer sur chaque bord. Laissez 0 pour conserver le bord. Au moins 10 % de l’image doit rester visible.</p>
            <div className="grid grid-cols-2 gap-3">
              {([["top", "Haut"], ["right", "Droite"], ["bottom", "Bas"], ["left", "Gauche"]] as const).map(([key, label]) => (
                <label key={key} className="text-sm font-medium">{label} (%)
                  <Input type="number" inputMode="decimal" min="0" max="90" step="0.1" aria-label={`Rognage ${label.toLowerCase()} en pourcentage`} value={cropDraft[key]} onChange={e => setCropDraft(current => ({ ...current, [key]: e.target.value }))} className="mt-1 h-10" />
                </label>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCropDialogOpen(false)}>Annuler</Button>
              <Button type="button" onClick={applyManualCrop}>Appliquer</Button>
            </div>
          </section>
        </div>
      )}
      {imageSelectionDialog && (
        <div className="fixed inset-0 z-[114] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setImageSelectionDialog(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-image-selection-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 id="writer-image-selection-title" className="text-base font-semibold">{imageSelectionDialog.title}</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setImageSelectionDialog(null)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">Saisissez les numéros des images séparés par des virgules. Le document contient {imageSelectionDialog.count} images.</p>
            <Input type="text" inputMode="numeric" autoComplete="off" aria-label="Numéros des images à sélectionner" value={imageSelectionDraft} onChange={event => setImageSelectionDraft(event.target.value)} placeholder="Ex. 1, 2, 3" className="h-11" />
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setImageSelectionDialog(null)}>Annuler</Button>
              <Button type="button" onClick={applyImageSelection}>Valider</Button>
            </div>
          </section>
        </div>
      )}
      {imageInfo && (
        <div className="fixed inset-0 z-[112] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setImageInfo(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-image-info-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 id="writer-image-info-title" className="text-base font-semibold">Informations de l’image</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setImageInfo(null)}><X className="h-4 w-4" /></Button>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Format</dt><dd className="max-w-[65%] break-all text-right font-medium">{imageInfo.format}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Dimensions originales</dt><dd className="font-medium">{imageInfo.width && imageInfo.height ? `${imageInfo.width} × ${imageInfo.height} px` : "Indisponibles"}</dd></div>
            </dl>
            <div className="mt-4 flex justify-end"><Button type="button" onClick={() => setImageInfo(null)}>Fermer</Button></div>
          </section>
        </div>
      )}
      {confirmImageDelete && (
        <div className="fixed inset-0 z-[113] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setConfirmImageDelete(false); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="writer-image-delete-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <h3 id="writer-image-delete-title" className="text-base font-semibold">Supprimer cette image ?</h3>
            <p className="mt-2 text-sm text-muted-foreground">Cette image sera retirée du document. Cette action peut être annulée avec Annuler dans l’éditeur.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmImageDelete(false)}>Annuler</Button>
              <Button type="button" variant="destructive" onClick={() => { setConfirmImageDelete(false); const ok = editor.chain().focus().deleteSelection().run(); ok ? toast.success("Image supprimée.") : toast.error("Suppression impossible."); }}>Supprimer</Button>
            </div>
          </section>
        </div>
      )}
      {styleEditorOpen && (
        <div className="fixed inset-0 z-[114] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setStyleEditorOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-style-dialog-title" className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 id="writer-style-dialog-title" className="text-base font-semibold">Effets et format avancé</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setStyleEditorOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-sm font-medium">Police
                <select aria-label="Police des effets" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={styleDraft.fontFamily} onChange={e => setStyleDraft(v => ({ ...v, fontFamily: e.target.value }))}>
                  {["Aptos","Arial","Calibri","Cambria","Dieudonné Djoma","Garamond","Georgia","Palatino Linotype","Times New Roman","Verdana","Courier New"].map(font => <option key={font} value={font === "Dieudonné Djoma" ? "'Dieudonné Djoma', Georgia, serif" : font}>{font}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">Taille (pt)
                <Input aria-label="Taille des effets" type="number" min="6" max="96" value={styleDraft.fontSize} onChange={e => setStyleDraft(v => ({ ...v, fontSize: e.target.value }))} className="mt-1 h-10" />
              </label>
              <label className="text-sm font-medium">Couleur
                <input aria-label="Couleur des effets" type="color" value={styleDraft.color} onChange={e => setStyleDraft(v => ({ ...v, color: e.target.value }))} className="mt-1 h-10 w-full rounded-md border border-input bg-background p-1" />
              </label>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
              {([
                ["bold", "Gras"],
                ["italic", "Italique"],
                ["underline", "Souligné"],
                ["smallCaps", "Petites capitales"],
                ["doubleStrike", "Double barré"],
              ] as const).map(([key, label]) => <label key={key} className="flex min-h-10 items-center gap-2 rounded-md border border-border px-2">
                <input type="checkbox" checked={styleDraft[key]} onChange={e => setStyleDraft(v => ({ ...v, [key]: e.target.checked }))} />
                <span>{label}</span>
              </label>)}
            </div>
            <label className="mt-3 block text-sm font-medium">Espacement des caractères
              <select aria-label="Espacement des caractères" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={styleDraft.letterSpacing} onChange={e => setStyleDraft(v => ({ ...v, letterSpacing: e.target.value }))}>
                <option value="">Normal</option>
                <option value="0.5px">Très léger</option>
                <option value="1px">Moyen</option>
                <option value="2px">Large</option>
              </select>
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setStyleEditorOpen(false)}>Annuler</Button>
              <Button type="button" onClick={applyStyleDraft}>Appliquer</Button>
            </div>
          </section>
        </div>
      )}
      {tableDialogOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setTableDialogOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-table-dialog-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h3 id="writer-table-dialog-title" className="text-base font-semibold">Insérer un tableau</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setTableDialogOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">Modèles rapides : touchez une grille pour l’insérer directement.</p>
            <div className="mb-4 grid grid-cols-4 gap-1.5">
              {([{r:1,c:1},{r:2,c:2},{r:2,c:3},{r:3,c:2},{r:3,c:3},{r:4,c:4},{r:4,c:5},{r:5,c:3},{r:5,c:5},{r:6,c:4},{r:6,c:6},{r:8,c:5}] as const).map(p => (
                <Button key={`${p.r}-${p.c}`} type="button" variant="outline" className="h-14 min-w-0 flex-col gap-0.5 px-1" aria-label={`Insérer un tableau de ${p.r} lignes et ${p.c} colonnes`} title={`${p.r} lignes × ${p.c} colonnes`} onClick={() => insertTablePreset(p.r,p.c)}>
                  <span className="grid gap-px" style={{gridTemplateColumns:`repeat(${p.c}, 5px)`}}>{Array.from({length:p.r*p.c},(_,i)=><span key={i} className="h-1.5 w-1.5 rounded-[1px] bg-primary/70" />)}</span>
                  <span className="text-[10px]">{p.r}×{p.c}</span>
                </Button>
              ))}
            </div>
            <p className="mb-2 text-xs text-muted-foreground">Ou définissez vos propres dimensions (jusqu’à 50 × 20).</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">Lignes
                <Input type="number" inputMode="numeric" min="1" max="50" value={tableRows} onChange={e => setTableRows(e.target.value)} className="mt-1 h-10" />
              </label>
              <label className="text-sm font-medium">Colonnes
                <Input type="number" inputMode="numeric" min="1" max="20" value={tableCols} onChange={e => setTableCols(e.target.value)} className="mt-1 h-10" />
              </label>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Maximum : 50 lignes × 20 colonnes.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" aria-label="Annuler" onClick={() => setTableDialogOpen(false)}><X className="mr-1 h-4 w-4" /><span>Annuler</span></Button>
              <Button type="button" onClick={insertConfiguredTable}><Plus className="mr-1 h-4 w-4" /><span>Insérer</span></Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
