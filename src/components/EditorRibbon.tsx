import { useState, useRef, useEffect } from "react";
import type { Editor } from "@tiptap/react";
import {
  Bold, Italic, Underline, Strikethrough, Subscript, Superscript, ChevronLeft, ChevronRight,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, List, ListOrdered, Indent, Outdent,
  Eraser, Table as TableIcon, Image as ImageIcon, Link2, Search, Replace, Printer, Download,
  Save, Sparkles, Sliders, Type, FileText, Layout, BookOpen, CheckSquare, Eye,
  Plus, Trash2, Columns, ZoomIn, ZoomOut, FilePlus, FolderOpen, HelpCircle, Paintbrush, ClipboardPaste, Highlighter, ArrowDownUp, WrapText, ScanText, Bookmark as BookmarkIcon, Calendar, Hash, Paperclip as PaperclipIcon, PanelTop, RectangleHorizontal, CaseSensitive, Minus, X, Signature, Heading1, Heading2, Heading3, Pilcrow, Scissors, Sigma, Stamp, RectangleVertical, Square
} from "lucide-react";
import { MessageSquare, RefreshCw, Maximize2, SpellCheck, Languages, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { changeCase, pageGeometry, setParagraphLayout } from "@/lib/writer-layout";
import { changeIndent, findTextMatches, replaceAllText } from "@/lib/writer-commands";
import { insertFootnote, collectFootnotes } from "@/lib/footnotes";
import { importDocumentFile } from "@/lib/document-import";
import { TOC_TITLE, tocLines, refreshToc } from "@/lib/toc";
import { SHAPES, SYMBOLS, shapeSrc, setTracking, isTracking, acceptAll, rejectAll, listComments, removeComment } from "@/lib/review-marks";

export type PageSettings = {
  margin: "Normales" | "Étroites" | "Larges";
  orientation: "Portrait" | "Paysage";
  format: "A4" | "A5" | "B5" | "Letter" | "A3" | "Legal";
  pageColor?: string | undefined;
  pageNumbers?: boolean;
  pageNumberAlign?: "left" | "center" | "right" | undefined;
  pageNumberFormat?: "arabic" | "roman" | undefined;
  nightMode?: boolean;
  eyeCare?: boolean;
  spellcheck?: boolean;
  spellcheckLanguage?: string;
  showComments?: boolean;
  showRevisions?: boolean;
  showMarks?: boolean;
  differentFirstPage?: boolean;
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
  viewMode: "page" | "lecture" | "web" | "plan";
  headerText: string;
  footerText: string;
  lineSpacing?: string;
  fontFamily?: string;
  fontSize?: string;
  columns?: number;
  pageBorder?: boolean;
};

export function EditorRibbon({
  editor,
  tab,
  setTab,
  settings,
  setSettings,
  fitPaper,
  attach,
  save,
  correct,
  translate,
  exportPdf,
  saveVersion,
  openVersions,
  downloadOriginal,
  cloudState,
}: {
  editor: Editor | null;
  tab: string;
  setTab: (tab: string) => void;
  settings: PageSettings;
  setSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
  fitPaper?: () => void;
  attach: () => void;
  save: () => void;
  correct: () => void;
  translate?: (lang: string) => void;
  exportPdf: () => void;
  saveVersion: () => void;
  openVersions: () => void;
  downloadOriginal?: (() => void) | undefined;
  cloudState: string;
}) {
  const [, force] = useState(0);
  const [isFull, setIsFull] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string>(["Accueil", "Insérer", "Tableau", "Mise en page", "Révision", "Afficher", "Outils", "Fichier"].includes(tab) ? tab : "Accueil");
  const [copiedFormat, setCopiedFormat] = useState<{ marks: Array<{ type: string; attrs: Record<string, unknown> }>; attrs: Record<string, unknown> } | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanInput = useRef<HTMLInputElement>(null);
  const objectInput = useRef<HTMLInputElement>(null);
  const [findText, setFindText] = useState("");
  const [tableDialogOpen, setTableDialogOpen] = useState(false);
  const [tableRows, setTableRows] = useState("3");
  const [tableCols, setTableCols] = useState("3");
  const [findOpen, setFindOpen] = useState(false);
  const [activeFindIndex, setActiveFindIndex] = useState(-1);
  const [speaking, setSpeaking] = useState(false);
  const [readPage, setReadPage] = useState(1);
  useEffect(() => () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  const [replaceText, setReplaceText] = useState("");
  const [highlightColor, setHighlightColor] = useState("#ffff00");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editor) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const fn = () => { clearTimeout(t); t = setTimeout(() => refreshToc(editor), 800); };
    editor.on("update", fn);
    return () => { clearTimeout(t); editor.off("update", fn); };
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    const update = () => { force(x => x + 1); if (activeMenu === "Tableau" && !editor.isActive("table")) setActiveMenu("Accueil"); };
    editor.on("selectionUpdate", update); editor.on("transaction", update);
    return () => { editor.off("selectionUpdate", update); editor.off("transaction", update); };
  }, [editor, activeMenu]);
  if (!editor) return null;
  const findMatches = findText ? findTextMatches(editor, findText) : [];
  const scanFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error("Image trop volumineuse (10 Mo maximum)"); return; }
    setScanning(true);
    try {
      const { runBersaDocumentOcr } = await import("../../bersa-ai/model/document-ocr");
      const result = await runBersaDocumentOcr(file, { maximumImageDimension: 1400 });
      if (!result.text.trim()) { toast.info("Aucun texte lisible détecté"); return; }
      editor.chain().focus().insertContent(result.text.split("\n").map(text => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] }))).run();
      toast.success("Texte extrait et inséré");
    } catch { toast.error("Lecture impossible. Vérifiez la connexion et la lisibilité de l’image."); }
    finally { setScanning(false); }
  };
  const note = () => {
    const position = editor.state.selection.from;
    insertFootnote(editor, "");
    const inserted = collectFootnotes(editor).find(item => item.pos === position);
    toast.success("Note de bas de page ajoutée. Saisissez son contenu.");
    setTimeout(() => { const el = document.querySelector<HTMLTextAreaElement>(`[data-fn-input="${inserted?.number}"]`); el?.scrollIntoView({ block: "center" }); el?.focus({ preventScroll: true }); }, 350);
  };
  const editMargin = (part: "header" | "footer") => {
    document.querySelector<HTMLTextAreaElement>(part === "header" ? ".writer-internal-header" : ".writer-footer-row textarea")?.focus();
    document.querySelector(part === "header" ? ".writer-internal-header" : ".writer-footer-row textarea")?.scrollIntoView({ block: "center" });
  };
  const addBookmark = () => {
    if (editor.state.selection.empty) { toast.info("Sélectionnez le texte du signet"); return; }
    const name = window.prompt("Nom du signet :");
    if (name?.trim()) { const added = editor.chain().focus().setMark("bookmark", { name: name.trim() }).run(); if (added) toast.success(`Signet « ${name.trim()} » ajouté.`); else toast.error("Impossible d’ajouter le signet à cette sélection."); }
  };
  const goBookmark = (name: string) => { Array.from(editor.view.dom.querySelectorAll<HTMLElement>("[data-bookmark]")).find(el => el.dataset["bookmark"] === name)?.scrollIntoView({ block: "center", behavior: "smooth" }); };

  const copyFormat = () => {
    const { $from } = editor.state.selection;
    const marks = $from.nodeAfter?.marks || $from.marks();
    setCopiedFormat({ marks: (marks.length ? marks : editor.state.storedMarks || []).map(m => ({ type: m.type.name, attrs: m.attrs })), attrs: { ...$from.parent.attrs } });
    toast.success("Mise en forme copiée. Sélectionnez un autre passage puis collez-la.");
  };
  const pasteFormat = () => {
    if (!copiedFormat) return;
    const chain = editor.chain().focus().unsetAllMarks();
    copiedFormat.marks.forEach(m => chain.setMark(m.type, m.attrs));
    const applied = chain.run();
    setParagraphLayout(editor, copiedFormat.attrs);
    if (applied) toast.success("Mise en forme appliquée."); else toast.info("Sélectionnez le texte à mettre en forme.");
  };
  const row = (icon: React.ReactNode, label: string, action: () => void) => <Button type="button" variant="ghost" className="writer-tool-row" onMouseDown={e => e.preventDefault()} onClick={action}>{icon}<span>{label}</span><span className="ml-auto text-muted-foreground">›</span></Button>;
  const group = (title: string, children: React.ReactNode) => <section className="writer-tool-group"><h4>{title}</h4><div className="writer-tool-surface">{children}</div></section>;

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); setIsFull(false); }
      else { await document.documentElement.requestFullscreen(); setIsFull(true); }
    } catch { toast.error("Plein écran non disponible sur cet appareil"); }
  };
  const tracking = isTracking(editor);
  const pagesCount = Number(editor.view.dom.dataset["pages"]) || 1;
  const goToPage = (n: number) => { const sheet = editor.view.dom; const stride = pageGeometry(sheet.clientWidth, settings.orientation === "Paysage", settings.format).stride; const top = sheet.getBoundingClientRect().top + window.scrollY + (n - 1) * stride; const desk = sheet.closest(".writer-paper-desk"); if (desk && desk.scrollHeight > desk.clientHeight) desk.scrollTo({ top: desk.scrollTop + sheet.getBoundingClientRect().top - desk.getBoundingClientRect().top + (n - 1) * stride, behavior: "smooth" }); else window.scrollTo({ top, behavior: "smooth" }); };
  const bookmarks = Array.from(new Set(Array.from(editor.view.dom.querySelectorAll<HTMLElement>("[data-bookmark]")).map(el => el.dataset["bookmark"] || "").filter(Boolean)));
  const headingEls = Array.from(editor.view.dom.querySelectorAll<HTMLElement>("h1, h2, h3"));
  const comments = listComments(editor);

  const btn = (icon: any, label: string, onClick: () => void, active = false, title?: string) => (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="sm"
      className={`h-8 px-2 text-xs font-medium gap-1.5 ${active ? "bg-primary/15 text-primary border border-primary/20" : "text-foreground"}`}
      onMouseDown={e => e.preventDefault()}
      aria-label={title || label}
      onClick={onClick}
      title={title || label}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );

  const iconOnly = (icon: any, onClick: () => void, active = false, title: string) => (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="icon"
      className={`h-8 w-8 ${active ? "bg-primary/15 text-primary" : "text-foreground"}`}
      onMouseDown={e => e.preventDefault()}
      aria-label={title}
      onClick={onClick}
      title={title}
    >
      {icon}
    </Button>
  );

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
    if (!tocLines(editor).length) { toast.info("Aucun titre détecté. Utilisez Titre 1, 2 ou 3 dans l'onglet Paragraphe."); return; }
    const inserted = editor.chain().focus().insertContent(`<h3 style="text-align:center">${TOC_TITLE}</h3><p>…</p>`).run();
    if (!inserted) { toast.error("Impossible d’insérer la table des matières ici."); return; }
    refreshToc(editor, true);
    toast.success("Table des matières insérée — elle se met à jour automatiquement.");
  };
  const cropImage = async () => {
    const sel = editor.state.selection as unknown as { node?: { type: { name: string }; attrs: Record<string, unknown> } };
    if (sel.node?.type.name !== "image") { toast.info("Touchez d'abord une image pour la sélectionner."); return; }
    const v = window.prompt("Rogner (%) : haut, droite, bas, gauche", "10,10,10,10");
    if (!v) return;
    const [t = 0, r = 0, b = 0, l = 0] = v.split(",").map(n => Math.min(45, Math.max(0, Number(n) || 0)) / 100);
    try {
      const img = new Image(); img.crossOrigin = "anonymous";
      img.src = String(sel.node.attrs["src"]);
      await img.decode();
      const sx = img.naturalWidth * l, sy = img.naturalHeight * t;
      const w = img.naturalWidth * (1 - l - r), h = img.naturalHeight * (1 - t - b);
      const c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h);
      const ctx = c.getContext("2d"); if (!ctx) throw new Error("Canvas indisponible");
      ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
      editor.chain().focus().updateAttributes("image", { src: c.toDataURL("image/png") }).run();
      toast.success("Image rognée");
    } catch { toast.error("Cette image ne peut pas être rognée (source externe protégée)."); }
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

  const tableActive = editor.isActive("table");
  const menus: Array<[string, any]> = [["Accueil", Type], ["Insérer", Plus], ...(tableActive ? [["Tableau", TableIcon] as [string, any]] : []), ["Mise en page", Layout], ["Révision", CheckSquare], ["Afficher", Eye], ["Outils", Wrench], ["Fichier", FileText]];
  const moreMenus: Array<[string, any]> = [];
  const curSize = () => parseFloat((editor.getAttributes("textStyle")["fontSize"] as string) || settings.fontSize || "11") || 11;
  const stepSize = (d: number) => { const v = Math.min(96, Math.max(6, curSize() + d)) + "pt"; setSettings((s) => ({ ...s, fontSize: v })); (editor.chain().focus() as any).setFontSize(v).run(); };
  const askTable = () => setTableDialogOpen(true);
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
  const runTableAction = (label: string, action: () => boolean, needsTable = true) => {
    if (needsTable && !editor.isActive("table")) { toast.info("Placez d’abord le curseur dans un tableau."); return; }
    if (action()) toast.success(label);
    else toast.info("Action non disponible pour cette sélection.");
  };

  return (
    <div className="no-print border-b border-border bg-card/95 backdrop-blur-sm select-none">
      <input type="file" ref={objectInput} accept=".docx,.doc,.txt,.md,.csv,.html,.pdf" className="hidden" onChange={async e => {
        const file = e.target.files?.[0]; e.target.value = "";
        if (!file) return;
        try { const result = await importDocumentFile(file); const inserted = editor.chain().focus().insertContent(result.html).run(); inserted ? toast.success("Contenu du fichier inséré.") : toast.error("Le contenu du fichier n’a pas pu être inséré à cet emplacement."); }
        catch (error) { toast.error(error instanceof Error ? error.message : "Insertion impossible"); }
      }} />
      <input type="file" ref={scanInput} accept="image/*" className="hidden" onChange={e => { void scanFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input type="file" ref={fileInputRef} onChange={handleImageUpload} accept="image/*" className="hidden" />

      {/* Onglets principaux du Ruban WPS / Word */}
      <div className="flex flex-nowrap items-center gap-0.5 px-1.5 pt-0.5 border-b border-border/60 overflow-x-auto scrollbar-none">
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
      
      {/* Boîte à outils horizontale défilable sans empilement désordonné */}
      <div className={`writer-tool-panel ${["Accueil", "Insérer"].includes(activeMenu) ? "writer-tool-panel-primary" : ""} ${activeMenu === "Tableau" ? "writer-tool-panel-table" : ""}`}>
    
        {/* OUTILS — commandes courantes accessibles sans chercher dans les autres rubriques */}
        {activeMenu === "Outils" && (
          <div className="writer-tools-command-grid" role="group" aria-label="Commandes rapides et outils du document">
            {btn(<Hash className="w-4 h-4" />, "Compter les mots et caractères", () => {
              const selected = !editor.state.selection.empty;
              const text = selected ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ") : editor.getText();
              const words = (text.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
              const paragraphs = text.split(/\n+/).filter(Boolean).length;
              const characters = Array.from(text).length;
              const charactersNoSpaces = Array.from(text.replace(/\s/gu, "")).length;
              toast.info(`${selected ? "Sélection" : "Document"} : ${words} mots · ${characters} caractères · ${charactersNoSpaces} sans espaces · ${paragraphs} paragraphes · ${pagesCount} page(s)`, { duration: 8000 });
            })}
            {btn(<Search className="w-4 h-4" />, "Rechercher et remplacer", () => setFindOpen(value => !value), findOpen)}
            {findOpen && <div className="writer-tools-find-row flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-2">
              <Input aria-label="Texte à rechercher dans Outils" placeholder="Rechercher…" value={findText} onChange={event => { setFindText(event.target.value); setActiveFindIndex(-1); }} className="h-9 min-w-[110px] flex-1 text-xs" />
              <span aria-live="polite" className="px-1 text-[11px] tabular-nums text-muted-foreground">{findText ? (findMatches.length ? Math.max(0, Math.min(activeFindIndex + 1, findMatches.length)) : 0) : 0}/{findMatches.length}</span>
              <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="Occurrence précédente" disabled={!findMatches.length} onClick={() => handleFindNavigate(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="outline" className="h-9 w-9" aria-label="Occurrence suivante" disabled={!findMatches.length} onClick={() => handleFindNavigate(1)}><ChevronRight className="h-4 w-4" /></Button>
              <Input aria-label="Remplacer par dans Outils" placeholder="Remplacer par…" value={replaceText} onChange={event => setReplaceText(event.target.value)} className="h-9 min-w-[110px] flex-1 text-xs" />
              <Button type="button" size="sm" variant="secondary" className="h-9 text-xs" disabled={!findText} onClick={handleFindReplace}><Replace className="mr-1 h-3.5 w-3.5" />Remplacer tout</Button>
            </div>}
            {btn(<BookOpen className="w-4 h-4" />, speaking ? "Arrêter la lecture vocale" : "Lire le texte à voix haute", () => {
              if (!("speechSynthesis" in window)) { toast.error("La lecture vocale n'est pas disponible sur cet appareil."); return; }
              if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return; }
              const text = editor.state.selection.empty ? editor.getText() : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
              if (!text.trim()) { toast.info("Le papier est vide."); return; }
              const utterance = new SpeechSynthesisUtterance(text.slice(0, 30000));
              utterance.lang = settings.spellcheckLanguage || "fr-FR";
              utterance.onend = () => setSpeaking(false);
              utterance.onerror = () => setSpeaking(false);
              window.speechSynthesis.speak(utterance);
              setSpeaking(true);
            }, speaking)}
            {btn(<SpellCheck className="w-4 h-4" />, settings.spellcheck === false ? "Activer le correcteur" : "Désactiver le correcteur", () => {
              const enabled = settings.spellcheck === false;
              editor.view.dom.setAttribute("spellcheck", String(enabled));
              editor.view.dom.setAttribute("lang", settings.spellcheckLanguage || "fr-FR");
              setSettings(current => ({ ...current, spellcheck: enabled }));
              toast.success(enabled ? "Correction orthographique activée." : "Correction orthographique désactivée.");
            }, settings.spellcheck !== false)}
            <label className="writer-tool-row flex items-center gap-2 px-2 text-xs"><Languages className="h-4 w-4" /><span>Langue du correcteur</span><select aria-label="Langue du correcteur dans Outils" className="ml-auto h-8 max-w-[132px] rounded border border-input bg-background px-1" value={settings.spellcheckLanguage || "fr-FR"} onChange={event => {
              const language = event.target.value;
              editor.view.dom.setAttribute("lang", language);
              setSettings(current => ({ ...current, spellcheckLanguage: language }));
              toast.success(`Langue définie : ${language}`);
            }}><option value="fr-FR">Français</option><option value="en-US">English</option><option value="sw">Kiswahili</option><option value="ln">Lingála</option><option value="pt-PT">Português</option><option value="es-ES">Español</option></select></label>
            {btn(<MessageSquare className="w-4 h-4" />, settings.showComments === false ? "Afficher les commentaires" : "Masquer les commentaires", () => setSettings(current => ({ ...current, showComments: current.showComments === false })), settings.showComments !== false)}
            {btn(<RefreshCw className="w-4 h-4" />, tracking ? "Arrêter le suivi des modifications" : "Suivre les modifications", () => {
              setTracking(editor, !tracking);
              force(value => value + 1);
              toast.success(tracking ? "Suivi des modifications désactivé." : "Suivi des modifications activé.");
            }, tracking)}
            {btn(<CheckSquare className="w-4 h-4" />, "Accepter toutes les modifications", () => {
              const count = acceptAll(editor);
              force(value => value + 1);
              toast.success(`${count} modification(s) acceptée(s).`);
            })}
            {btn(<Trash2 className="w-4 h-4" />, "Refuser toutes les modifications", () => {
              if (!window.confirm("Refuser toutes les modifications suivies ? Les ajouts correspondants seront retirés.")) return;
              const count = rejectAll(editor);
              force(value => value + 1);
              toast.success(`${count} modification(s) refusée(s).`);
            })}
            {fitPaper && btn(<Layout className="w-4 h-4" />, "Ajuster le papier à l'écran", fitPaper)}
            {btn(<Maximize2 className="w-4 h-4" />, isFull ? "Quitter le plein écran" : "Plein écran", toggleFull, isFull)}
          </div>
        )}

        {/* 1. FICHIER */}
        {activeMenu === "Fichier" && (
          <div className="flex items-center gap-1.5">
            {btn(<FilePlus className="w-4 h-4 text-primary" />, "Nouveau", () => {
              if (window.confirm("Créer un nouveau document vierge ? Les modifications non enregistrées seront perdues.")) {
                editor.commands.setContent("<p></p>");
                toast.success("Nouveau document vierge créé");
              }
            })}
            {btn(<FolderOpen className="w-4 h-4 text-amber-500" />, "Ouvrir / Importer", attach)}
            {downloadOriginal && btn(<Download className="w-4 h-4 text-amber-700" />, "Télécharger l’original", downloadOriginal)}
            {btn(<Save className="w-4 h-4 text-emerald-600" />, "Enregistrer", save)}
            <div className="h-5 w-[1px] bg-border mx-1" />
            {btn(<Download className="w-4 h-4 text-blue-600" />, "Exporter PDF", exportPdf)}
            {btn(<Printer className="w-4 h-4" />, "Imprimer", () => window.print())}
            <div className="h-5 w-[1px] bg-border mx-1" />
            {btn(<Save className="w-4 h-4 text-primary" />, "Enregistrer une version", saveVersion)}
            {btn(<FolderOpen className="w-4 h-4 text-primary" />, "Historique des versions", openVersions)}
            <span className="text-[11px] text-muted-foreground px-1">{cloudState}</span>
          </div>
        )}

        {activeMenu === "Accueil" && <div className="writer-home-tools">
          {group("Format de police", <>
            <div className="writer-tool-line">
              {iconOnly(<Bold />, () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"), "Gras")}
              {iconOnly(<Italic />, () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"), "Italique")}
              {iconOnly(<Underline />, () => editor.chain().focus().toggleUnderline().run(), editor.isActive("underline"), "Souligné")}
              {iconOnly(<Strikethrough />, () => editor.chain().focus().toggleStrike().run(), editor.isActive("strike"), "Barré")}
              {iconOnly(<Superscript />, () => editor.chain().focus().toggleSuperscript().run(), editor.isActive("superscript"), "Exposant")}
              {iconOnly(<Subscript />, () => editor.chain().focus().toggleSubscript().run(), editor.isActive("subscript"), "Indice")}
              {iconOnly(<Eraser />, () => editor.chain().focus().unsetAllMarks().run(), false, "Effacer la mise en forme")}
            </div>
            <div className="writer-tool-line">{([1,2,3] as const).map(level => { const HeadingIcon = level === 1 ? Heading1 : level === 2 ? Heading2 : Heading3; return <Button key={level} type="button" variant={editor.isActive("heading", { level }) ? "secondary" : "ghost"} size="sm" aria-label={`Titre ${level}`} title={`Titre ${level}`} className="h-8 gap-1 px-2 text-xs" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level }).run()}><HeadingIcon className="h-4 w-4" /><span className="hidden min-[420px]:inline">Titre {level}</span></Button>; })}<Button type="button" variant="ghost" size="sm" aria-label="Paragraphe normal" title="Paragraphe normal" className="h-8 gap-1 px-2 text-xs" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setParagraph().run()}><Pilcrow className="h-4 w-4" /><span className="hidden min-[420px]:inline">Normal</span></Button></div>
            <label className="writer-select-row"><Type /><span>Police</span><select aria-label="Police" value={editor.getAttributes("textStyle")["fontFamily"] || settings.fontFamily || "Aptos"} onChange={e => { setSettings(s => ({ ...s, fontFamily: e.target.value })); editor.chain().focus().setFontFamily(e.target.value).run(); }}>{["Aptos", "Arial", "Calibri", "Times New Roman", "Cambria", "Georgia", "Garamond", "Verdana", "Courier New"].map(f => <option key={f}>{f}</option>)}</select></label>
            <div className="writer-select-row"><Type /><span>Taille de police</span>{iconOnly(<Minus />, () => stepSize(-1), false, "Diminuer la taille")}<input type="number" aria-label="Taille du texte" min="6" max="96" value={curSize()} onChange={e => { const v = Number(e.target.value); if (v < 6 || v > 96) return; setSettings(s => ({ ...s, fontSize: v + "pt" })); editor.chain().focus().setFontSize(v + "pt").run(); }} />{iconOnly(<Plus />, () => stepSize(1), false, "Augmenter la taille")}</div>
            <div className="writer-tool-line"><label className="writer-color-control" title="Couleur du texte"><Type /><input aria-label="Couleur du texte" type="color" onChange={e => editor.chain().focus().setColor(e.target.value).run()} /></label><select aria-label="Modifier la casse" value="" onChange={e => { if (!changeCase(editor, e.target.value as "upper"|"lower"|"sentence")) toast.info("Sélectionnez le texte à transformer"); }}><option value="">Aa</option><option value="upper">MAJUSCULES</option><option value="lower">minuscules</option><option value="sentence">Phrase</option></select></div>
          </>)}
          {group("Reproduire la mise en forme", <div className="writer-tool-line"><Button variant="ghost" size="sm" onMouseDown={e => e.preventDefault()} onClick={copyFormat}><Paintbrush />Copier le format</Button><Button variant="ghost" size="sm" disabled={!copiedFormat} onMouseDown={e => e.preventDefault()} onClick={pasteFormat}><ClipboardPaste />Coller le format</Button></div>)}
          {group("Surlignage", <div className="writer-tool-line">{iconOnly(<Eraser />, () => editor.chain().focus().unsetHighlight().run(), false, "Sans surlignage")}<label className="writer-color-control"><Highlighter /><input type="color" aria-label="Surlignage" value={highlightColor} onChange={e => { setHighlightColor(e.target.value); editor.chain().focus().setHighlight({ color: e.target.value }).run(); }} /></label></div>)}
          {group("Paragraphes", <>
            <div className="writer-tool-line">{[["left", AlignLeft, "Aligner à gauche"], ["center", AlignCenter, "Centrer"], ["right", AlignRight, "Aligner à droite"], ["justify", AlignJustify, "Justifier"]].map(([align, Icon, label]) => { const I = Icon as typeof AlignLeft; return <Button key={String(align)} size="icon" variant={editor.isActive({ textAlign: align }) ? "secondary" : "ghost"} aria-label={String(label)} title={String(label)} onMouseDown={e => e.preventDefault()} onClick={() => { const ok = editor.chain().focus().setTextAlign(String(align)).run(); ok ? toast.success(String(label) + ".") : toast.info("Sélectionnez un paragraphe."); }}><I /></Button>; })}{!editor.isActive("listItem") && <>{iconOnly(<Indent />, () => { const ok = changeIndent(editor, 1); ok ? toast.success("Retrait gauche augmenté.") : toast.info("Placez le curseur dans un paragraphe."); }, false, "Augmenter le retrait gauche")}{iconOnly(<Outdent />, () => { const ok = changeIndent(editor, -1); ok ? toast.success("Retrait gauche diminué.") : toast.info("Placez le curseur dans un paragraphe."); }, false, "Diminuer le retrait gauche")}</>}</div>
            <label className="writer-select-row"><ArrowDownUp /><span>Interligne</span><select aria-label="Interligne" value={editor.getAttributes("paragraph")["paragraphLine"] || settings.lineSpacing || "1.15"} onChange={e => { setSettings(s => ({ ...s, lineSpacing: e.target.value })); const ok = setParagraphLayout(editor, { paragraphLine: e.target.value }); ok ? toast.success("Interligne appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{["1", "1.15", "1.5", "1.6", "2", "2.5", "3"].map(v => <option key={v} value={String(Number(v))}>{v}</option>)}{String(editor.getAttributes("paragraph")["paragraphLine"] || "").endsWith("pt") && <option value={String(editor.getAttributes("paragraph")["paragraphLine"])}>Personnalisé · {String(editor.getAttributes("paragraph")["paragraphLine"])}</option>}</select></label>
            <label className="writer-select-row"><ArrowDownUp /><span>Après</span><select aria-label="Espacement après le paragraphe" value={String(editor.getAttributes("paragraph")["paragraphSpacing"] ?? "8pt")} onChange={e => { const ok = setParagraphLayout(editor, { paragraphSpacing: e.target.value }); ok ? toast.success("Espacement après appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{["0pt", "4pt", "6pt", "8pt", "10pt", "12pt", "18pt", "24pt"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="writer-select-row"><ArrowDownUp /><span>Avant</span><select aria-label="Espacement avant le paragraphe" value={String(editor.getAttributes("paragraph")["paragraphBefore"] ?? "0pt")} onChange={e => { const ok = setParagraphLayout(editor, { paragraphBefore: e.target.value }); ok ? toast.success("Espacement avant appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{["0pt", "4pt", "6pt", "8pt", "10pt", "12pt", "18pt", "24pt"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="writer-select-row"><Indent /><span>Retrait gauche</span><select aria-label="Retrait gauche" value={String(Number(editor.getAttributes("paragraph")["indent"] || 0) * 1.25)} onChange={e => { const ok = setParagraphLayout(editor, { indent: Number(e.target.value) / 1.25 }); ok ? toast.success("Retrait gauche appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{[0,1.25,2.5,3.75,5,6.25,7.5,8.75,10].map(v => <option key={v} value={v}>{v.toLocaleString("fr-FR")} cm</option>)}</select></label>
            <label className="writer-select-row"><Indent /><span>1re ligne</span><select aria-label="Retrait de première ligne" value={String(editor.getAttributes("paragraph")["firstLineIndent"] ?? 0)} onChange={e => { const ok = setParagraphLayout(editor, { firstLineIndent: Number(e.target.value) }); ok ? toast.success("Retrait de première ligne appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{[-1,-0.5,0,0.5,1,1.25,1.5,2].map(v => <option key={v} value={v}>{v.toLocaleString("fr-FR")} cm</option>)}</select></label>
            <label className="writer-select-row"><Outdent /><span>Retrait droit</span><select aria-label="Retrait droit" value={String(editor.getAttributes("paragraph")["rightIndent"] ?? 0)} onChange={e => { const ok = setParagraphLayout(editor, { rightIndent: Number(e.target.value) }); ok ? toast.success("Retrait droit appliqué.") : toast.info("Placez le curseur dans un paragraphe."); }}>{[0,0.5,1,1.25,1.5,2,2.5,3].map(v => <option key={v} value={v}>{v.toLocaleString("fr-FR")} cm</option>)}</select></label>
            {row(<Eraser />, "Réinitialiser les retraits", () => { const ok = setParagraphLayout(editor, { indent: 0, firstLineIndent: 0, rightIndent: 0 }); ok ? toast.success("Tous les retraits ont été réinitialisés.") : toast.info("Placez le curseur dans un paragraphe."); })}
            {row(<ArrowDownUp />, "Interligne fixe personnalisé", () => { const value = window.prompt("Hauteur de ligne exacte en points :", "18"); if (value === null) return; const n = Number(value); if (!Number.isFinite(n) || n < 6 || n > 120) { toast.error("Saisissez une hauteur comprise entre 6 et 120 points."); return; } const ok = setParagraphLayout(editor, { paragraphLine: n + "pt" }); ok ? toast.success("Interligne personnalisé appliqué.") : toast.info("Placez le curseur dans un paragraphe."); })}
            {row(<WrapText />, "Conserver le paragraphe sur une page", () => { const ok = setParagraphLayout(editor, { keepTogether: !editor.getAttributes("paragraph")["keepTogether"] }); ok ? toast.success(editor.getAttributes("paragraph")["keepTogether"] ? "Paragraphe conservé sur une page." : "Option désactivée.") : toast.info("Placez le curseur dans un paragraphe."); })}
             {row(<Link2 />, "Conserver avec le paragraphe suivant", () => { const ok = setParagraphLayout(editor, { keepWithNext: !editor.getAttributes("paragraph")["keepWithNext"] }); ok ? toast.success(editor.getAttributes("paragraph")["keepWithNext"] ? "Paragraphe lié au suivant." : "Liaison retirée.") : toast.info("Placez le curseur dans un paragraphe ou un titre."); })}
            {row(<Sliders />, "Bordure du paragraphe", () => { const ok = setParagraphLayout(editor, { paragraphBorder: !editor.getAttributes("paragraph")["paragraphBorder"] }); ok ? toast.success(editor.getAttributes("paragraph")["paragraphBorder"] ? "Bordure ajoutée." : "Bordure retirée.") : toast.info("Placez le curseur dans un paragraphe."); })}
          </>)}
          {group("Numérotation", <><div className="writer-tool-line">{iconOnly(<Eraser />, () => { if (!editor.isActive("listItem")) { toast.info("Placez le curseur dans une liste."); return; } const ok = editor.chain().focus().liftListItem("listItem").run(); ok ? toast.success("Liste retirée.") : toast.error("Impossible de retirer cette liste."); }, false, "Sans liste")}{iconOnly(<List />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"), "Puces")}{iconOnly(<ListOrdered />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"), "Numérotation")}{iconOnly(<Indent />, () => { const ok = changeIndent(editor, 1); ok ? toast.success("Niveau de liste augmenté.") : toast.info("Impossible d’augmenter davantage ce niveau."); }, false, "Augmenter le niveau")}{iconOnly(<Outdent />, () => { const ok = changeIndent(editor, -1); ok ? toast.success("Niveau de liste diminué.") : toast.info("Impossible de diminuer ce niveau."); }, false, "Diminuer le niveau")}</div>{row(<ListOrdered />, "Recommencer la numérotation", () => { if (!editor.isActive("orderedList")) { toast.info("Placez le curseur dans une liste numérotée."); return; } const ok = editor.chain().focus().updateAttributes("orderedList", { start: 1 }).run(); ok ? toast.success("Numérotation recommencée à 1.") : toast.error("Impossible de recommencer cette numérotation."); })}{row(<ListOrdered />, "Continuer la numérotation", () => { const { $from } = editor.state.selection; let currentPos = -1; for (let depth = $from.depth; depth > 0; depth--) { if ($from.node(depth).type.name === "orderedList") { currentPos = $from.before(depth); break; } } if (currentPos < 0) { toast.info("Placez le curseur dans une liste numérotée."); return; } const previousLists: Array<{ start: number; count: number; pos: number }> = []; editor.state.doc.descendants((node, pos) => { if (node.type.name === "orderedList" && pos < currentPos) previousLists.push({ start: Number(node.attrs["start"]) || 1, count: node.childCount, pos }); }); const previous = previousLists.at(-1); if (!previous) { toast.info("Aucune liste numérotée précédente à continuer."); return; } const next = previous.start + previous.count; const ok = editor.chain().focus().updateAttributes("orderedList", { start: next }).run(); ok ? toast.success(`Numérotation poursuivie à ${next}.`) : toast.error("Impossible de poursuivre cette numérotation."); })}</>)}
        </div>}
        {activeMenu === "Insérer" && <div className="writer-insert-tools">
          <div className="writer-insert-shortcuts">{row(<ImageIcon />, "Image ou signature", () => fileInputRef.current?.click())}{row(<TableIcon />, "Tableau", askTable)}{row(<FileText />, "Note de bas de page", note)}{row(<BookOpen />, "Table des matières", handleInsertTOC)}</div>
          {group("Objets et ressources", <><label className="writer-select-row"><RectangleHorizontal /><span>Forme</span><select aria-label="Formes" value="" onChange={e => { if (e.target.value) { const name = e.target.value; const inserted = editor.chain().focus().setImage({ src: shapeSrc(name), alt: name }).run(); inserted ? toast.success(`Forme « ${name} » insérée.`) : toast.error("Impossible d’insérer cette forme ici."); } }}><option value="">Choisir…</option>{Object.keys(SHAPES).map(n => <option key={n}>{n}</option>)}</select></label>{row(<RectangleHorizontal />, "Zone de texte", () => { const added = editor.chain().focus().insertContent({ type: "paragraph", attrs: { textBox: true }, content: [] }).run(); if (added) toast.success("Zone de texte ajoutée."); else toast.error("Impossible d’ajouter la zone de texte ici."); })}<Button variant="ghost" className="writer-tool-row" disabled={scanning} onClick={() => scanInput.current?.click()}><ScanText /><span>{scanning ? "Lecture en cours…" : "Scanner un Texte"}</span></Button>{row(<FolderOpen />, "Ressources du document", attach)}</>)}
          {group("Pages", <>{row(<FilePlus />, "Page vierge · portrait global", () => { setSettings(s => ({ ...s, orientation: "Portrait" })); const ok = editor.chain().focus().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run(); ok ? toast.success("Portrait appliqué à tout le document ; page vierge insérée.") : toast.error("Impossible d’insérer la page."); })}{row(<FilePlus />, "Page vierge · paysage global", () => { setSettings(s => ({ ...s, orientation: "Paysage" })); const ok = editor.chain().focus().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run(); ok ? toast.success("Paysage appliqué à tout le document ; page vierge insérée.") : toast.error("Impossible d’insérer la page."); })}{row(<WrapText />, "Saut de page", () => { const ok = editor.chain().focus().insertContent([{ type: "pageBreak" }, { type: "paragraph" }]).run(); ok ? toast.success("Saut de page inséré.") : toast.error("Impossible d’insérer un saut de page ici."); })}<label className="writer-tool-row flex items-center gap-1 px-2 text-xs"><Hash className="h-4 w-4" /><span>Numéro de page</span><select aria-label="Position et format du numéro de page" className="ml-auto h-7 rounded border border-input bg-background px-1 text-xs" value={settings.pageNumbers ? `${settings.pageNumberAlign || "center"}-${settings.pageNumberFormat || "arabic"}` : "none"} onChange={e => { const v = e.target.value; if (v === "none") { setSettings(s => ({ ...s, pageNumbers: false })); return; } const [a, f] = v.split("-") as ["left" | "center" | "right", "arabic" | "roman"]; setSettings(s => ({ ...s, pageNumbers: true, pageNumberAlign: a, pageNumberFormat: f })); }}><option value="none">Aucun</option>{(["left", "center", "right"] as const).flatMap(a => (["arabic", "roman"] as const).map(f => <option key={`${a}-${f}`} value={`${a}-${f}`}>{a === "left" ? "Gauche" : a === "center" ? "Milieu" : "Droite"} · {f === "arabic" ? "1, 2, 3" : "i, ii, iii"}</option>))}</select></label>{row(<PanelTop />, "En-tête", () => editMargin("header"))}{row(<PanelTop />, "Pied de page", () => editMargin("footer"))}</>)}
          {group("Notes et objets", <>{row(<FileText />, "Note de fin", () => { const text = window.prompt("Texte de la note de fin :"); if (!text) return; editor.chain().focus().insertContent([{ type: "text", text: "*", marks: [{ type: "superscript" }] }]).run(); editor.chain().focus("end").insertContent([{ type: "horizontalRule" }, { type: "paragraph", content: [{ type: "text", text: `* ${text}` }] }]).run(); })}{row(<Calendar />, "Date et heure", () => { const added = editor.chain().focus().insertContent(new Date().toLocaleString("fr-FR")).run(); if (added) toast.success("Date et heure insérées."); else toast.error("Insertion de la date impossible."); })}{row(<Link2 />, "Lien", handleInsertLink)}{row(<BookmarkIcon />, "Insérer un signet", addBookmark)}{row(<CaseSensitive />, "Lettrine", () => { const ok = setParagraphLayout(editor, { dropCap: !editor.getAttributes("paragraph")["dropCap"] }); ok ? toast.success(editor.getAttributes("paragraph")["dropCap"] ? "Lettrine activée." : "Lettrine retirée.") : toast.info("Placez le curseur dans un paragraphe."); })}{row(<PaperclipIcon />, "Insérer un objet à partir du fichier", () => objectInput.current?.click())}<label className="writer-select-row"><Type /><span>Symboles</span><select aria-label="Symboles" value="" onChange={e => { if (e.target.value) { const inserted = editor.chain().focus().insertContent(e.target.value).run(); inserted ? toast.success("Symbole inséré.") : toast.error("Impossible d’insérer ce symbole ici."); } }}><option value="">Ω</option>{SYMBOLS.map(c => <option key={c}>{c}</option>)}</select></label></>)}

        </div>}
        {activeMenu === "Tableau" && (
          <div className="writer-table-tools">
            {group("Structure", <>
              
              {row(<Plus />, "Ajouter une ligne après", () => runTableAction("Ligne ajoutée après la sélection.", () => editor.chain().focus().addRowAfter().run()))}
              {row(<Plus />, "Ajouter une ligne avant", () => runTableAction("Ligne ajoutée avant la sélection.", () => editor.chain().focus().addRowBefore().run()))}
              {row(<Plus />, "Ajouter une colonne après", () => runTableAction("Colonne ajoutée après la sélection.", () => editor.chain().focus().addColumnAfter().run()))}
              {row(<Plus />, "Ajouter une colonne avant", () => runTableAction("Colonne ajoutée avant la sélection.", () => editor.chain().focus().addColumnBefore().run()))}
            </>)}
            {group("Cellules", <>
              {row(<Columns />, "Fusionner les cellules", () => runTableAction("Cellules fusionnées.", () => editor.chain().focus().mergeCells().run()))}
              {row(<Columns />, "Fractionner la cellule", () => runTableAction("Cellule fractionnée.", () => editor.chain().focus().splitCell().run()))}
              {row(<TableIcon />, "Activer / retirer l’en-tête", () => runTableAction("En-tête du tableau modifié.", () => (editor.chain().focus() as any).toggleHeaderRow().run()))}
              {row(<Trash2 />, "Supprimer la ligne", () => runTableAction("Ligne supprimée.", () => editor.chain().focus().deleteRow().run()))}
              {row(<Trash2 />, "Supprimer la colonne", () => runTableAction("Colonne supprimée.", () => editor.chain().focus().deleteColumn().run()))}
              {row(<Trash2 />, "Supprimer le tableau", () => runTableAction("Tableau supprimé.", () => editor.chain().focus().deleteTable().run()))}
            </>)}
            {group("Alignement des cellules", <div className="writer-tool-line">
              {iconOnly(<AlignLeft />, () => runTableAction("Contenu aligné à gauche.", () => editor.chain().focus().setTextAlign("left").run()), editor.isActive({ textAlign: "left" }), "Aligner à gauche")}
              {iconOnly(<AlignCenter />, () => runTableAction("Contenu centré.", () => editor.chain().focus().setTextAlign("center").run()), editor.isActive({ textAlign: "center" }), "Centrer")}
              {iconOnly(<AlignRight />, () => runTableAction("Contenu aligné à droite.", () => editor.chain().focus().setTextAlign("right").run()), editor.isActive({ textAlign: "right" }), "Aligner à droite")}
              {iconOnly(<AlignJustify />, () => runTableAction("Contenu justifié.", () => editor.chain().focus().setTextAlign("justify").run()), editor.isActive({ textAlign: "justify" }), "Justifier")}
            </div>)}
          </div>
        )}
        {/* 4. MISE EN PAGE */}
        {activeMenu === "Mise en page" && (
          <div className="flex flex-nowrap items-center gap-1">
            {fitPaper && btn(<Layout className="w-4 h-4" />, "Ajuster à l’écran", fitPaper)}
            <span className="hidden min-[420px]:inline text-xs text-muted-foreground font-medium">Marges :</span>
            <Button type="button" size="sm" variant={settings.margin === "Normales" ? "secondary" : "ghost"} aria-label="Marges normales 2,54 cm" title="Marges normales · 2,54 cm" className="h-8 gap-1 px-2 text-xs font-medium" onClick={() => setSettings((s) => ({ ...s, margin: "Normales" }))}><PanelTop className="h-4 w-4" /><span>2,54 cm</span></Button>
            <Button type="button" size="sm" variant={settings.margin === "Étroites" ? "secondary" : "ghost"} aria-label="Marges étroites 1,27 cm" title="Marges étroites · 1,27 cm" className="h-8 gap-1 px-2 text-xs font-medium" onClick={() => setSettings((s) => ({ ...s, margin: "Étroites" }))}><PanelTop className="h-4 w-4" /><span>1,27 cm</span></Button>

            <div className="h-5 w-[1px] bg-border mx-1" />

            <span className="hidden min-[420px]:inline text-xs text-muted-foreground font-medium">Orientation :</span>
            <Button type="button" size="sm" variant={settings.orientation === "Portrait" ? "secondary" : "ghost"} aria-label="Orientation portrait A4" title="Portrait · A4" className="h-8 gap-1 px-2 text-xs font-medium" onClick={() => setSettings((s) => ({ ...s, orientation: "Portrait" }))}><RectangleVertical className="h-4 w-4" /><span className="hidden min-[420px]:inline">Portrait</span></Button>
            <Button type="button" size="sm" variant={settings.orientation === "Paysage" ? "secondary" : "ghost"} aria-label="Orientation paysage" title="Paysage" className="h-8 gap-1 px-2 text-xs font-medium" onClick={() => setSettings((s) => ({ ...s, orientation: "Paysage" }))}><RectangleHorizontal className="h-4 w-4" /><span className="hidden min-[420px]:inline">Paysage</span></Button>

            <div className="h-5 w-[1px] bg-border mx-1" />

            <span className="hidden min-[420px]:inline text-xs text-muted-foreground font-medium">Format :</span>
            <select aria-label="Format du papier" className="h-8 px-1 text-xs rounded-md border border-input bg-background" value={settings.format} onChange={e => setSettings(s => ({ ...s, format: e.target.value as PageSettings["format"] }))}>
              <option value="A4">A4 (21 × 29,7 cm)</option>
              <option value="A5">A5 (14,8 × 21 cm)</option>
              <option value="B5">B5 (17,6 × 25 cm)</option>
              <option value="Letter">Lettre US (21,6 × 27,9 cm)</option>
              <option value="A3">A3 (29,7 × 42 cm)</option>
              <option value="Legal">Legal (21,6 × 35,6 cm)</option>
            </select>
            <Button type="button" size="sm" variant={settings.margin === "Larges" ? "secondary" : "ghost"} aria-label="Marges larges 3,5 cm" title="Marges larges · 3,5 cm" className="h-8 gap-1 px-2 text-xs" onClick={() => setSettings(s => ({ ...s, margin: "Larges" }))}><PanelTop className="h-4 w-4" /><span>3,5 cm</span></Button>
            <div className="h-5 w-[1px] bg-border mx-1" />
            <span className="hidden min-[420px]:inline text-xs text-muted-foreground font-medium">Colonnes :</span>
            {[1, 2, 3].map(n => <Button key={n} type="button" size="sm" variant={(settings.columns || 1) === n ? "secondary" : "ghost"} className="h-8 w-8 text-xs" onClick={() => setSettings(s => ({ ...s, columns: n }))}>{n}</Button>)}
            <Button type="button" size="sm" variant={settings.pageBorder ? "secondary" : "ghost"} aria-label="Bordure de page" title="Bordure de page" className="h-8 gap-1 px-2 text-xs" onClick={() => setSettings(s => ({ ...s, pageBorder: !s.pageBorder }))}><Square className="h-4 w-4" /><span className="hidden min-[420px]:inline">Bordure</span></Button>
            <Button type="button" size="sm" variant={settings.watermark ? "secondary" : "ghost"} aria-label="Filigrane" title="Filigrane" className="h-8 gap-1 px-2 text-xs" onClick={() => { const value = window.prompt("Texte du filigrane :", settings.watermark); if (value !== null) setSettings(s => ({ ...s, watermark: value.trim() })); }}><Stamp className="h-4 w-4" /><span className="hidden min-[420px]:inline">Filigrane</span></Button>
            <Button type="button" size="sm" variant={settings.differentFirstPage ? "secondary" : "ghost"} aria-label="Première page différente" title="Première page différente" className="h-8 gap-1 px-2 text-xs" onClick={() => setSettings(s => ({ ...s, differentFirstPage: !s.differentFirstPage }))}><Square className="h-4 w-4" /><span className="hidden min-[420px]:inline">1re page distincte</span></Button>
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">En-tête <select aria-label="Distance de l’en-tête depuis le bord" className="h-8 rounded-md border border-input bg-background px-1 text-xs" value={settings.headerDistance || "1.25cm"} onChange={e => setSettings(s => ({ ...s, headerDistance: e.target.value }))}>{["0.5cm","1cm","1.25cm","1.5cm","2cm","2.5cm"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">Pied <select aria-label="Distance du pied depuis le bord" className="h-8 rounded-md border border-input bg-background px-1 text-xs" value={settings.footerDistance || "1.25cm"} onChange={e => setSettings(s => ({ ...s, footerDistance: e.target.value }))}>{["0.5cm","1cm","1.25cm","1.5cm","2cm","2.5cm"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">Alignement en-tête <select aria-label="Alignement de l’en-tête" className="h-8 rounded-md border border-input bg-background px-1 text-xs" value={settings.headerAlign || "center"} onChange={e => setSettings(s => ({ ...s, headerAlign: e.target.value as "left" | "center" | "right" }))}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label>
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">Alignement pied <select aria-label="Alignement du pied de page" className="h-8 rounded-md border border-input bg-background px-1 text-xs" value={settings.footerAlign || "center"} onChange={e => setSettings(s => ({ ...s, footerAlign: e.target.value as "left" | "center" | "right" }))}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label>
            <Button type="button" size="sm" variant="ghost" aria-label="Rogner l'image" title="Rogner l'image" className="h-8 gap-1 px-2 text-xs" onClick={() => void cropImage()}><Scissors className="h-4 w-4" /><span className="hidden min-[420px]:inline">Rogner</span></Button>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">Couleur de page<input aria-label="Couleur de page" type="color" className="h-7 w-8 rounded border border-input" value={settings.pageColor || "#ffffff"} onChange={e => setSettings(s => ({ ...s, pageColor: e.target.value }))} /></label>
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => { const f = window.prompt("Équation (ex. x^2 + y_1 = sqrt(a))"); if (!f) return; const html = f.replace(/[<>&]/g, "").replace(/sqrt\(([^)]*)\)/g, "√($1)").replace(/\^(\w+)/g, "<sup>$1</sup>").replace(/_(\w+)/g, "<sub>$1</sub>"); editor.chain().focus().insertContent(`<em>${html}</em> `).run(); } }><Sigma className="mr-1 h-4 w-4" /><span className="hidden min-[420px]:inline">Équation</span></Button>
          </div>
        )}

        {/* 5. RÉFÉRENCES */}
        {/* 6. RÉVISER */}
        {activeMenu === "Révision" && (
          <div className="flex flex-nowrap items-center gap-1">
            {btn(<Hash className="w-4 h-4" />, "Nombre de mots", () => {
              const text = editor.state.selection.empty ? editor.getText() : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
              const words = (text.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
              const paras = editor.state.selection.empty ? editor.state.doc.childCount : text.split(/\n+/).filter(Boolean).length;
              toast.info(`${words} mots · ${text.replace(/\s/g, "").length} caractères (sans espaces) · ${text.length} avec espaces · ${paras} paragraphes · ${pagesCount} page(s)`, { duration: 8000 });
            })}
            {btn(<BookOpen className="w-4 h-4" />, speaking ? "Arrêter la lecture" : "Lecture vocale", () => {
              if (!("speechSynthesis" in window)) { toast.error("La lecture vocale n'est pas disponible sur cet appareil."); return; }
              if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return; }
              const text = editor.state.selection.empty ? editor.getText() : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
              if (!text.trim()) { toast.info("Le papier est vide."); return; }
              const u = new SpeechSynthesisUtterance(text.slice(0, 30000)); u.lang = "fr-FR"; u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false);
              window.speechSynthesis.speak(u); setSpeaking(true);
            }, speaking)}
            {btn(<CheckSquare className="w-4 h-4" />, settings.spellcheck === false ? "Orthographe désactivée" : "Vérification orthographique", () => { const on = settings.spellcheck === false; editor.view.dom.setAttribute("spellcheck", String(on)); setSettings(s => ({ ...s, spellcheck: on })); toast.success(on ? "Les fautes sont soulignées sur le papier" : "Soulignement des fautes désactivé"); }, settings.spellcheck !== false)}
            <label className="flex h-8 items-center gap-1 rounded-md border border-input px-2 text-[11px]"><span>Langue</span><select aria-label="Langue de vérification orthographique" className="max-w-[112px] bg-background" value={settings.spellcheckLanguage || "fr-FR"} onChange={e => { const language = e.target.value; editor.view.dom.setAttribute("lang", language); setSettings(s => ({ ...s, spellcheckLanguage: language })); toast.success(`Langue de correction : ${language}`); }}><option value="fr-FR">Français</option><option value="en-US">English</option><option value="sw">Kiswahili</option><option value="ln">Lingála</option><option value="pt-PT">Português</option><option value="es-ES">Español</option></select></label>
            {btn(<Sparkles className="w-4 h-4 text-gold" />, "Correction & style BERSA", correct)}
            {translate && <select aria-label="Traducteur" value="" onChange={e => { const v = e.target.value; if (v) translate(v); }} className="shrink-0 h-7 px-1 text-[11px] rounded-md border border-input bg-background">
              <option value="">Traducteur…</option>
              {["anglais", "français", "lingala", "swahili", "espagnol", "portugais", "allemand", "arabe"].map(l => <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>)}
            </select>}
            <div className="h-5 w-[1px] bg-border mx-1" />
            {btn(<Plus className="w-4 h-4 text-amber-500" />, "Insérer un commentaire", () => {
              if (editor.state.selection.empty) { toast.info("Sélectionnez d'abord le passage à commenter."); return; }
              const text = window.prompt("Votre commentaire :"); if (!text) return;
              const author = localStorage.getItem("bersa_review_author");
              editor.chain().focus().setMark("comment", { text: author ? `${author} : ${text}` : text }).run(); force(x => x + 1); toast.success("Commentaire ajouté");
            })}
            {btn(<Eye className="w-4 h-4" />, "Afficher les commentaires", () => setSettings(s => ({ ...s, showComments: s.showComments === false })), settings.showComments !== false)}
            {comments.length > 0 && (
              <select aria-label="Commentaires" className="h-8 px-1 text-xs rounded-md border border-input bg-background max-w-[160px]" value="" onChange={e => { const c = comments[Number(e.target.value)]; if (!c) return; if (window.confirm(`« ${c.text} »\n\nSupprimer ce commentaire ?`)) { removeComment(editor, c.from, c.to); force(x => x + 1); } else editor.chain().focus().setTextSelection({ from: c.from, to: c.to }).run(); }}>
                <option value="">Commentaires ({comments.length})</option>
                {comments.map((c, i) => <option key={i} value={i}>{c.text.slice(0, 40)}</option>)}
              </select>
            )}
            <div className="h-5 w-[1px] bg-border mx-1" />
            {btn(<CheckSquare className="w-4 h-4 text-emerald-600" />, "Suivi des modifications", () => { setTracking(editor, !tracking); force(x => x + 1); toast.success(tracking ? "Suivi désactivé" : "Suivi activé : vos ajouts apparaissent en vert"); }, tracking)}
            {btn(<Eye className="w-4 h-4" />, "Afficher les révisions", () => setSettings(s => ({ ...s, showRevisions: s.showRevisions === false })), settings.showRevisions !== false)}
            {btn(<Type className="w-4 h-4" />, "Afficher les marques", () => setSettings(s => ({ ...s, showMarks: !s.showMarks })), !!settings.showMarks)}
            {btn(<CheckSquare className="w-4 h-4" />, "Tout accepter", () => { const n = acceptAll(editor); toast.success(`${n} ajout(s) accepté(s)`); })}
            {btn(<Trash2 className="w-4 h-4 text-destructive" />, "Tout refuser", () => { if (!window.confirm("Refuser toutes les modifications suivies et retirer leurs ajouts ?")) return; const n = rejectAll(editor); force(x => x + 1); toast.success(`${n} ajout(s) retiré(s)`); })}
            {btn(<Signature className="w-4 h-4" />, "Modifier le nom d'utilisateur", () => { const v = window.prompt("Nom affiché dans vos commentaires :", localStorage.getItem("bersa_review_author") || ""); if (v === null) return; localStorage.setItem("bersa_review_author", v.trim()); toast.success(v.trim() ? `Nom enregistré : ${v.trim()}` : "Nom retiré"); })}
          </div>
        )}

        {/* 7. AFFICHER */}
        {activeMenu === "Afficher" && (
          <div className="flex flex-wrap items-center gap-1">
            {btn(<Search className="w-4 h-4" />, "Rechercher et remplacer", () => setFindOpen(o => !o), findOpen)}
            {findOpen && <>
              <Input aria-label="Texte à rechercher" placeholder="Rechercher" value={findText} onChange={e => { setFindText(e.target.value); setActiveFindIndex(-1); }} className="h-8 w-[min(9rem,38vw)] shrink-0 text-xs" />
              <span aria-live="polite" className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{findText ? (findMatches.length ? Math.min(activeFindIndex + 1, findMatches.length) : 0) : 0}/{findMatches.length}</span>
              <Button type="button" size="icon" variant="outline" aria-label="Occurrence précédente" title="Occurrence précédente" className="h-8 w-8 shrink-0" disabled={!findText || !findMatches.length} onClick={() => handleFindNavigate(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button type="button" size="icon" variant="outline" aria-label="Occurrence suivante" title="Occurrence suivante" className="h-8 w-8 shrink-0" disabled={!findText || !findTextMatches(editor, findText).length} onClick={() => handleFindNavigate(1)}><ChevronRight className="h-4 w-4" /></Button>
              <Input aria-label="Texte de remplacement" placeholder="Remplacer par" value={replaceText} onChange={e => setReplaceText(e.target.value)} className="h-8 w-[min(9rem,38vw)] shrink-0 text-xs" />
              <Button type="button" size="sm" variant="secondary" className="h-8 shrink-0 text-xs" onClick={handleFindReplace}><Replace className="mr-1 h-3 w-3" />Tout remplacer</Button>
            </>}
            {btn(<Eye className="w-4 h-4" />, "Mode nuit", () => setSettings(s => ({ ...s, nightMode: !s.nightMode, eyeCare: false })), !!settings.nightMode)}
            {btn(<Eye className="w-4 h-4 text-amber-600" />, "Protection des yeux", () => setSettings(s => ({ ...s, eyeCare: !s.eyeCare, nightMode: false })), !!settings.eyeCare)}
            <select aria-label="Mode d’affichage du document" value={settings.viewMode} onChange={e => setSettings(s => ({ ...s, viewMode: e.target.value as PageSettings["viewMode"] }))} className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"><option value="page">Page d’impression</option><option value="lecture">Lecture mobile</option></select>
            
            <div className="h-5 w-[1px] bg-border mx-1" />
            <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">Lecture
              <input type="range" min={1} max={Math.max(1, pagesCount)} value={Math.min(readPage, pagesCount)} aria-label="Progression de la lecture" className="w-20" onChange={e => { const n = Number(e.target.value); setReadPage(n); goToPage(n); }} />
              <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">{Math.min(readPage, pagesCount)}</span>/{pagesCount}
            </label>
            <div className="h-5 w-[1px] bg-border mx-1" />
            <span className="shrink-0 text-xs text-muted-foreground">Fond</span>
            {[["#ffffff", "Aucun (blanc)"], ["#1f2937", "Noir"], ["#9ca3af", "Gris"], ["#bfdbfe", "Bleu"], ["#fed7aa", "Pêche"], ["#fef3c7", "Crème"]].map(([c, n]) => (
              <button key={c} type="button" aria-label={`Arrière-plan ${n}`} title={n} onClick={() => setSettings(s => ({ ...s, pageColor: c }))} className={`h-6 w-6 shrink-0 rounded-full border ${(settings.pageColor || "#ffffff") === c ? "ring-2 ring-primary" : "border-border"}`} style={{ background: c }} />
            ))}
            <div className="h-5 w-[1px] bg-border mx-1" />
            <select aria-label="Marges" value={settings.margin} onChange={e => setSettings(s => ({ ...s, margin: e.target.value as PageSettings["margin"] }))} className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"><option value="Normales">Marges normales</option><option value="Étroites">Marges étroites</option><option value="Larges">Marges larges</option></select>
            <select aria-label="Taille du papier" value={settings.format} onChange={e => setSettings(s => ({ ...s, format: e.target.value as PageSettings["format"] }))} className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs">{["A4", "A5", "B5", "Letter", "Legal", "A3"].map(f => <option key={f} value={f}>Papier {f}</option>)}</select>
            <select aria-label="Orientation" value={settings.orientation} onChange={e => setSettings(s => ({ ...s, orientation: e.target.value as PageSettings["orientation"] }))} className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"><option value="Portrait">Portrait</option><option value="Paysage">Paysage</option></select>
            <div className="h-5 w-[1px] bg-border mx-1" />
            <select aria-label="Signets" value="" onChange={e => { if (e.target.value) goBookmark(e.target.value); }} className="h-8 shrink-0 max-w-[120px] rounded-md border border-input bg-background px-1 text-xs"><option value="">Signets ({bookmarks.length})</option>{bookmarks.map(b => <option key={b} value={b}>{b}</option>)}</select>
            <select aria-label="Maquette du document" value="" onChange={e => { const el = headingEls[Number(e.target.value)]; el?.scrollIntoView({ block: "start", behavior: "smooth" }); }} className="h-8 shrink-0 max-w-[140px] rounded-md border border-input bg-background px-1 text-xs"><option value="">Maquette ({headingEls.length})</option>{headingEls.map((h, i) => <option key={i} value={i}>{"— ".repeat(Number(h.tagName[1]) - 1)}{(h.textContent || "").slice(0, 40)}</option>)}</select>
            <select aria-label="Vignettes des pages" value="" onChange={e => { if (e.target.value) goToPage(Number(e.target.value)); }} className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"><option value="">Vignettes</option>{Array.from({ length: pagesCount }, (_, i) => <option key={i} value={i + 1}>Page {i + 1}</option>)}</select>
            <div className="h-5 w-[1px] bg-border mx-1" />
            {iconOnly(<ZoomOut />, () => setSettings(s => ({ ...s, zoom: `${Math.max(20, (parseFloat(s.zoom) || 100) - 10)}%` })), false, "Réduire")}
            <span className="shrink-0 text-xs font-semibold">{Math.round(parseFloat(settings.zoom) || 100)}%</span>
            {iconOnly(<ZoomIn />, () => setSettings(s => ({ ...s, zoom: `${Math.min(400, (parseFloat(s.zoom) || 100) + 10)}%` })), false, "Agrandir")}
            {btn(<Layout className="w-4 h-4" />, "Règle", () => setSettings(s => ({ ...s, ruler: !s.ruler })), settings.ruler)}
            {btn(<ListOrdered className="w-4 h-4" />, "Numéros de ligne dans Word", () => setSettings(s => ({ ...s, lineNumbers: !s.lineNumbers })), settings.lineNumbers)}
            {btn(<ZoomIn className="w-4 h-4" />, isFull ? "Quitter le plein écran" : "Plein écran", toggleFull, isFull)}
          </div>
        )}

      </div>
      {tableDialogOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setTableDialogOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="writer-table-dialog-title" className="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-xl">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h3 id="writer-table-dialog-title" className="text-base font-semibold">Insérer un tableau</h3>
              <Button type="button" size="icon" variant="ghost" aria-label="Fermer" onClick={() => setTableDialogOpen(false)}><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">Choisissez les dimensions. La première ligne sera préparée comme en-tête.</p>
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
