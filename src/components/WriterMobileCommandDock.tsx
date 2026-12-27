import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import {
  Maximize, Keyboard, KeyboardOff, TextCursor,
  ZoomIn, ZoomOut, Plus, ListOrdered,
  Search, Replace, Monitor, Smartphone, X,
  Columns2, File, FileText, History, TextCursorInput,
  CaseSensitive, CheckSquare, Eye, Table as TableIcon, BookOpen,
  Hash as HashIcon, ScanText, Sparkles, Scaling, ArrowLeftRight, SlidersHorizontal,
  PanelsTopLeft, Minimize, CircleChevronLeft, CircleChevronRight, FileSearch, Scan, Check,
  FilePlus, Image as ImageIcon, Workflow, PanelTop,
  Type, Sigma, Footprints, MessageSquare, Bookmark as BookmarkIcon, FilePlus2, Trash2, Paperclip as PaperclipIcon, PenLine, ShieldCheck, CircleHelp,
  Lock, Unlock, Info, CheckCircle2, ChevronLeft, ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditorRibbon, type PageSettings } from "@/components/EditorRibbon";
import { WriterDocumentScanner } from "@/components/WriterDocumentScanner";
import { findTextMatches, replaceAllText } from "@/lib/writer-commands";
import { countWriterWords } from "@/lib/writer-statistics";
import { collectFootnotes, insertFootnote, updateFootnote, deleteFootnote, applyFootnoteOptions } from "@/lib/footnotes";
import { writerPageMarkerScrollTop, type WriterFitMode } from "@/lib/writer-viewport";
import { pageGeometry } from "@/lib/writer-layout";
import { toast } from "sonner";
import * as LucideIcons from "lucide-react";

function getInsertIcon(iconName: string) {
  const Icon = (LucideIcons as unknown as Record<string, React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>>)[iconName];
  if (!Icon) throw new Error(`Icône Lucide introuvable pour la commande d’insertion : ${iconName}`);
  return Icon;
}

type DockPanel = "fit" | "text" | "paragraph" | "image" | "menu" | "insert" | "improve" | "scan" | "keyboard" | null;


function WriterFitIcon() {
  return <Maximize className="writer-dock-wps-icon writer-dock-unified-icon" data-testid="writer-fit-toolbar-icon" aria-hidden="true" />;
}

function WriterTextIcon() {
  return <svg className="writer-dock-wps-icon writer-dock-unified-icon" data-testid="writer-text-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.8 18 8.1 6h1.8l4.3 12M5.3 14h7.4M15.5 10.2h5M18 7.7v10.6" /></svg>;
}

function WriterImageToolbarIcon() {
  return <svg className="writer-dock-wps-icon writer-dock-unified-icon" data-testid="writer-image-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="1.2" /><circle cx="15.7" cy="9" r="1.5" /><path d="m5.2 17 4.4-4.5 2.7 2.5 2.1-2 4.4 4" /></svg>;
}

function WriterKeyboardToolbarIcon() {
  return <svg className="writer-dock-wps-icon writer-dock-unified-icon" data-testid="writer-keyboard-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.8" y="5.5" width="18.4" height="13" rx="1.5" /><path d="M5.8 9h.1M9 9h.1M12.2 9h.1M15.4 9h.1M18.2 9h.1M5.8 12h.1M9 12h.1M12.2 12h.1M15.4 12h.1M18.2 12h.1M8 15.5h8" /></svg>;
}

function ParagraphToolbarIcon() {
  return (
    <svg
      className="writer-dock-paragraph-icon writer-dock-unified-icon"
      data-testid="writer-paragraph-toolbar-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 5h13M8 9h13M8 13h13M8 17h9" />
      <path d="M4 4v16M2 7h4M2 17h4" />
      <path d="m4 5-2 2 2 2M4 15l-2 2 2 2" />
    </svg>
  );
}

export function WriterMobileCommandDock({
  editor, settings, setSettings, fitPaper, fitMode = "auto", fitActive = false, attach, correct, translate,
  exportPdf, exportDocument, saveVersion, openVersions, cloudState,
  keyboardOffset, assistantPanel, openAssistantPanel, openTextPanelRequest = 0, assistantChatOpen, onPanelVisibilityChange,
}: {
  editor: Editor | null;
  settings: PageSettings;
  setSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
  fitPaper: (mode?: WriterFitMode) => void;
  fitMode?: WriterFitMode;
  fitActive?: boolean;
  attach: () => void;
  correct: () => void;
  translate: (lang: string) => void;
  exportPdf: () => void;
  exportDocument: (format: "docx" | "txt") => void;
  saveVersion: () => void;
  openVersions: () => void;
  cloudState: string;
  keyboardOffset: number;
  assistantPanel?: ReactNode;
  openAssistantPanel?: boolean;
  openTextPanelRequest?: number;
  assistantChatOpen?: boolean;
  onPanelVisibilityChange?: (isOpen: boolean) => void;
}) {
  const [panel, setPanel] = useState<DockPanel>(null);
  const [menuTab, setMenuTab] = useState("Accueil");
  const [helpSearch, setHelpSearch] = useState("");
  const [menuGroup, setMenuGroup] = useState("Accueil");
  const [insertCategory, setInsertCategory] = useState<string | null>(null);
  const [insertSubcategory, setInsertSubcategory] = useState<string | null>(null);
  const [tableGridRows, setTableGridRows] = useState(3);
  const [tableGridCols, setTableGridCols] = useState(3);
  const [findValue, setFindValue] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const [documentLocked, setDocumentLocked] = useState(false);
  const documentLockedRef = useRef(false);
  const originalEditableRef = useRef<boolean | null>(null);
  const documentLockedStateRef = useRef(documentLocked);
  documentLockedStateRef.current = documentLocked;
  const [scanBusy, setScanBusy] = useState(false);
  const [scanText, setScanText] = useState("");
  const [fitCurrentPage, setFitCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoomInput, setZoomInput] = useState(String(Math.round(parseFloat(settings.zoom) || 100)));
  const [, setStatsRevision] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== "undefined" && Boolean(document.fullscreenElement));
  const currentPageRef = useRef(1);
  const scanInputRef = useRef<HTMLInputElement>(null);
  const scanGalleryInputRef = useRef<HTMLInputElement>(null);
  const scanMultiInputRef = useRef<HTMLInputElement>(null);
  const keyboardLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardLongPressTriggered = useRef(false);
  const clearKeyboardLongPress = () => {
    if (keyboardLongPressTimer.current !== null) {
      clearTimeout(keyboardLongPressTimer.current);
      keyboardLongPressTimer.current = null;
    }
  };
  useEffect(() => {
    if (openAssistantPanel) setPanel("improve");
  }, [openAssistantPanel]);
  useEffect(() => {
    if (openTextPanelRequest > 0) setPanel("text");
  }, [openTextPanelRequest]);
  useEffect(() => {
    const activeEditor = editor;
    if (!activeEditor) return;
    if (documentLockedStateRef.current) {
      originalEditableRef.current = activeEditor.isEditable;
      documentLockedRef.current = true;
      activeEditor.setEditable(false);
    }
    return () => {
      if (documentLockedRef.current) {
        activeEditor.setEditable(originalEditableRef.current ?? true);
        documentLockedRef.current = false;
        originalEditableRef.current = null;
      }
    };
  }, [editor]);
  useEffect(() => {
    if (!editor || typeof editor.on !== "function" || typeof editor.off !== "function") return;
    const refreshStats = () => setStatsRevision(value => value + 1);
    editor.on("update", refreshStats);
    const dom = editor.view.dom;
    const observer = typeof MutationObserver !== "undefined" && typeof HTMLElement !== "undefined" && dom instanceof HTMLElement
      ? new MutationObserver(refreshStats)
      : null;
    observer?.observe(dom, { attributes: true, attributeFilter: ["data-pages"] });
    return () => {
      editor.off("update", refreshStats);
      observer?.disconnect();
    };
  }, [editor]);

  useEffect(() => {
    const syncZoom = () => setZoomInput(String(Math.round(parseFloat(settings.zoom) || 100)));
    syncZoom();
  }, [settings.zoom]);
  useEffect(() => {
    setPageInput(String(fitCurrentPage));
  }, [fitCurrentPage]);
  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFullscreen);
    syncFullscreen();
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  useEffect(() => {
    onPanelVisibilityChange?.(panel !== null);
    return () => onPanelVisibilityChange?.(false);
  }, [panel, onPanelVisibilityChange]);
  useEffect(() => () => {
    if (keyboardLongPressTimer.current !== null) clearTimeout(keyboardLongPressTimer.current);
  }, []);
  useEffect(() => {
    if (!editor) return;
    const sheet = editor.view.dom;
    // Les éditeurs simulés par les tests peuvent exposer un objet view.dom non-DOM.
    // En production, la navigation exige un vrai élément monté dans le document.
    if (typeof HTMLElement === "undefined" || !(sheet instanceof HTMLElement)) return;
    const desk = sheet.closest<HTMLElement>(".writer-paper-desk");
    const updateCurrentPage = () => {
      const total = Math.max(1, Number(sheet.dataset["pages"]) || 1);
      const anchor = window.innerHeight * 0.45;
      const markers = Array.from(sheet.querySelectorAll<HTMLElement>(".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]"));
      const visiblePage = markers.reduce((page, marker) => {
        const nextPage = Number(marker.dataset["nextPage"]);
        return Number.isFinite(nextPage) && marker.getBoundingClientRect().top <= anchor
          ? Math.max(page, nextPage) : page;
      }, 1);
      const next = Math.min(total, Math.max(1, visiblePage));
      if (next !== currentPageRef.current) {
        currentPageRef.current = next;
        setFitCurrentPage(next);
      }
    };
    desk?.addEventListener("scroll", updateCurrentPage, { passive: true });
    window.addEventListener("scroll", updateCurrentPage, { passive: true });
    const observer = new MutationObserver(updateCurrentPage);
    observer.observe(sheet, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pages", "data-next-page"] });
    updateCurrentPage();
    return () => {
      desk?.removeEventListener("scroll", updateCurrentPage);
      window.removeEventListener("scroll", updateCurrentPage);
      observer.disconnect();
    };
  }, [editor]);
  if (!editor) return null;

  const toolMatches = findValue ? findTextMatches(editor, findValue) : [];
  const navigateToolMatch = (requestedIndex: number) => {
    const matches = findTextMatches(editor, findValue);
    if (!matches.length) { toast.info("Aucune occurrence trouvée."); return; }
    const index = (requestedIndex + matches.length) % matches.length;
    const match = matches[index];
    if (!match) return;
    setFindMatchIndex(index);
    editor.chain().focus().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run();
    toast.info(`Occurrence ${index + 1} sur ${matches.length}.`);
  };
  const replaceCurrentToolMatch = () => {
    const matches = findTextMatches(editor, findValue);
    if (!matches.length) { toast.info("Aucune occurrence à remplacer."); return; }
    const index = Math.min(findMatchIndex, matches.length - 1);
    const match = matches[index];
    if (!match) return;
    editor.chain().focus().insertContentAt({ from: match.from, to: match.to }, replaceValue).run();
    setFindMatchIndex(Math.min(index, Math.max(0, matches.length - 2)));
    toast.success("Occurrence remplacée.");
  };
  const toggle = (next: Exclude<DockPanel, null>) => setPanel(current => current === next ? null : next);
  const updateZoom = (delta: number) => setSettings(s => ({ ...s, zoom: `${Math.max(20, Math.min(400, (parseFloat(s.zoom) || 100) + delta))}%` }));
  const setZoom = (value: number) => setSettings(s => ({ ...s, zoom: `${Math.max(20, Math.min(400, value))}%` }));
  const totalPages = Math.max(1, Number(editor.view.dom.dataset["pages"]) || 1);
  const commitZoomInput = () => {
    const value = Number(zoomInput);
    if (!Number.isInteger(value) || value < 20 || value > 400) {
      toast.error("Le zoom doit être un nombre entier entre 20 et 400.");
      setZoomInput(String(Math.round(parseFloat(settings.zoom) || 100)));
      return;
    }
    setZoom(value);
  };
  const commitPageInput = () => {
    const value = Number(pageInput);
    if (!Number.isInteger(value) || value < 1 || value > totalPages) {
      toast.error(`Saisissez un numéro entre 1 et ${totalPages}.`);
      setPageInput(String(fitCurrentPage));
      return;
    }
    goToPage(value);
  };
  const goToPage = (page: number) => {
    const total = Math.max(1, Number(editor.view.dom.dataset["pages"]) || 1);
    const target = Math.max(1, Math.min(total, Math.floor(page)));
    currentPageRef.current = target;
    setFitCurrentPage(target);
    const sheet = editor.view.dom;
    if (typeof HTMLElement === "undefined" || !(sheet instanceof HTMLElement)) return;
    const stride = pageGeometry(sheet.clientWidth, settings.orientation === "Paysage", settings.format).stride;
    const markers = Array.from(sheet.querySelectorAll<HTMLElement>(".auto-page-gap[data-next-page], .writer-explicit-gap[data-next-page]"));
    const marker = markers.find(item => Number(item.dataset["nextPage"]) === target);
    const desk = sheet.closest<HTMLElement>(".writer-paper-desk");
    if (target === 1) {
      if (desk) desk.scrollTo({ top: 0, behavior: "smooth" });
      else window.scrollTo({ top: sheet.getBoundingClientRect().top + window.scrollY, behavior: "smooth" });
      return;
    }
    if (marker) {
      // Le marqueur occupe l’espace restant de la page précédente :
      // le haut de la page cible se trouve après le marqueur, pas avant.
      const nextPageTop = marker.getBoundingClientRect().bottom;
      if (desk) desk.scrollTo({ top: writerPageMarkerScrollTop(desk.scrollTop, nextPageTop, desk.getBoundingClientRect().top), behavior: "smooth" });
      else window.scrollTo({ top: writerPageMarkerScrollTop(window.scrollY, nextPageTop), behavior: "smooth" });
      return;
    }
    if (desk) desk.scrollTo({ top: Math.max(0, sheet.getBoundingClientRect().top - desk.getBoundingClientRect().top + (target - 1) * stride), behavior: "smooth" });
    else window.scrollTo({ top: sheet.getBoundingClientRect().top + window.scrollY + (target - 1) * stride, behavior: "smooth" });
  };
  const toggleDocumentFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { toast.error("Le plein écran n’est pas disponible sur cet appareil."); }
  };

  const selectionText = () => editor.state.selection.empty
    ? editor.getText()
    : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "\n");
  const ribbon = (tab: string, hideTabs = false, subcategory: string | null = panel === "menu" ? null : insertSubcategory, menuPresentation = false) => (
    <div className={`writer-dock-ribbon ${panel === "menu" ? "writer-dock-menu-ribbon" : ""}`} data-menu-subcategory={subcategory || ""} aria-label={`Panneau ${tab}`}>
      <EditorRibbon
        key={tab}
        editor={editor}
        tab={tab}
        setTab={value => { setMenuGroup(value); setMenuTab(value === "Afficher" ? "Affichage" : value === "Révision" ? "Révision" : value); }}
        settings={settings}
        setSettings={setSettings}
        fitPaper={fitPaper}
        attach={attach}
        correct={correct}
        translate={translate}
        exportPdf={exportPdf}
        exportDocument={exportDocument}
        saveVersion={saveVersion}
        openVersions={openVersions}
        cloudState={cloudState}
        initialSubcategory={subcategory}
        hideTabs={hideTabs}
        menuPresentation={menuPresentation}
      />
    </div>
  );

  const paragraphPanel = (
    <div className="writer-fit-panel writer-paragraph-panel" aria-label="Commandes de paragraphe">
      {ribbon("Paragraphe")}
    </div>
  );

  const morePanel = (
    <div className="writer-mobile-panel-content" aria-label="Améliorer">
      {assistantPanel}
      <div className="writer-mobile-group-title">Recherche et remplacement</div>
      <div className="writer-mobile-find">
        <input aria-label="Rechercher dans le document" placeholder="Rechercher un texte" value={findValue} onChange={e => setFindValue(e.target.value)} />
        <input aria-label="Remplacer par" placeholder="Remplacer par" value={replaceValue} onChange={e => setReplaceValue(e.target.value)} />
        <Button type="button" size="sm" disabled={!findValue} onClick={() => {
          const matches = findTextMatches(editor, findValue);
          const first = matches[0];
          if (!first) { toast.info("Aucune occurrence trouvée."); return; }
          editor.chain().focus().setTextSelection({ from: first.from, to: first.to }).scrollIntoView().run();
          toast.success(`${matches.length} occurrence(s) trouvée(s).`);
        }}><Search /> Rechercher</Button>
        <Button type="button" size="sm" variant="secondary" disabled={!findValue} onClick={() => {
          const count = replaceAllText(editor, findValue, replaceValue);
          count ? toast.success(`${count} remplacement(s) effectué(s).`) : toast.info("Texte introuvable.");
        }}><Replace /> Remplacer</Button>
      </div>
      <div className="writer-mobile-group-title">Statistiques du document</div>
      <div className="writer-mobile-stat-grid">
        <div><HashIcon /><strong>{countWriterWords(editor.getText())}</strong><span>Mots</span></div>
        <div><TextCursorInput /><strong>{Array.from(editor.getText()).length}</strong><span>Caractères</span></div>
        <div><CaseSensitive /><strong>{Array.from(editor.getText().replace(/\s/g, "")).length}</strong><span>Sans espaces</span></div>
        <div><ListOrdered /><strong>{editor.getText().split(/\n+/).filter(Boolean).length}</strong><span>Paragraphes</span></div>
        <div><File /><strong>{Number(editor.view.dom.dataset["pages"]) || 1}</strong><span>Pages</span></div>
      </div>
    </div>
  );

  const improveMenuPanel = (
    <div className="writer-mobile-panel-content" aria-label="Amélioration du texte">
      {assistantPanel || (
        <div className="flex flex-col gap-2 p-2">
          <p className="text-xs text-muted-foreground">Sélectionnez un passage ou placez le curseur dans le document pour améliorer votre rédaction.</p>
          <Button type="button" size="sm" onClick={correct}><Sparkles className="mr-1 h-4 w-4" />Améliorer le texte</Button>
        </div>
      )}
    </div>
  );

  const scanPanel = <WriterDocumentScanner editor={editor} />;
  const insertSubcategories: Record<string, Array<[string, string]>> = {
    "Pages": [["Page de garde","FilePlus"],["Page vierge","File"],["Saut de page","FilePlus2"],["Saut de section","Columns2"],["Disposition des pages","Files"],["Dupliquer une page","Copy"]],
    "Table des matières": [["Automatique","List"],["Personnalisée","ListOrdered"],["Actualiser","RefreshCw"],["Paramètres","Settings2"],["Niveaux de titres","ListTree"],["Supprimer","Trash2"]],
    "Tableaux": [["Insérer","Table"],["Dessiner","PencilRuler"],["Lignes","Rows3"],["Colonnes","Columns3"],["Fusionner","Combine"],["Fractionner","Split"],["Styles","Palette"],["Bordures et couleurs","Paintbrush"],["Convertir","ArrowLeftRight"],["Alignement","AlignLeft"],["Supprimer","Trash2"]],
    "Formes": [["Formes géométriques","Shapes"],["Étoiles","Star"],["Flèches","ArrowUpRight"],["Bulles","MessageSquare"],["Organigrammes","Workflow"],["Bannières","Flag"],["Dessin libre","Pencil"],["Remplissage","Palette"],["Contour","Square"],["Taille et position","Move"],["Organiser","Layers"]],
    "Illustration": [["Images","ImagePlus"],["Appareil photo","Camera"],["Images en ligne","Globe"],["Icônes","Shapes"],["SmartArt","LayoutTemplate"],["Graphiques","ChartColumn"],["Capture d’écran","Monitor"],["Rogner","Crop"],["Ajuster l’image","SlidersHorizontal"]],
    "Notes de bas de page": [["Insérer une note","Footprints"],["Numérotation","ListOrdered"],["Note précédente","ArrowLeft"],["Note suivante","ArrowRight"],["Options des notes","Settings"],["Convertir en note de fin","Repeat"],["Séparateur","SeparatorHorizontal"],["Supprimer une note","Trash2"]],
    "En-tête": [["Insérer","PanelTop"],["Modèles","GalleryHorizontal"],["Alignement","AlignLeft"],["Position","Ruler"],["Première page différente","FileCheck"],["Pages paires et impaires","Files"],["Lier aux sections","Link"],["Délier","Unlink"],["Supprimer","Trash2"]],
    "Pied de page": [["Insérer","PanelBottom"],["Modèles","GalleryHorizontal"],["Alignement","AlignLeft"],["Position","Ruler"],["Numéro de page","Hash"],["Format des numéros","ListOrdered"],["Première page différente","FileCheck"],["Pages paires et impaires","Files"],["Lier aux sections","Link"],["Supprimer","Trash2"]],
    "Textes": [["Zone de texte","TextCursor"],["WordArt","Type"],["Lettrine","BetweenHorizontalStart"],["Quick Parts","Bookmark"],["Ligne de signature","PenLine"],["Date et heure","CalendarClock"],["Propriétés du document","FileText"],["Objet","Package"]],
    "Équation et symboles": [["Équation","Sigma"],["Fractions","Divide"],["Racines","Radical"],["Exposants et indices","Superscript"],["Intégrales","Sigma"],["Sommes","Sigma"],["Limites","ChartNoAxesCombined"],["Matrices","Grid3x3"],["Lettres grecques","Omega"],["Symboles spéciaux","Code"]],
    "Commentaires": [["Nouveau commentaire","MessageSquarePlus"],["Précédent","ArrowLeft"],["Suivant","ArrowRight"],["Afficher les commentaires","MessagesSquare"],["Résoudre","CheckCheck"],["Supprimer","Trash2"]],
    "Objet à partir d’un fichier": [["Insérer un objet","Paperclip"]],
  };
  // Le Menu est le centre de classement : chaque entrée ouvre un panneau
  // fonctionnel déjà fourni par EditorRibbon ou par le scanner existant.
  // Les commandes de la barre inférieure restent des raccourcis vers ces mêmes panneaux.
  const subcategoryTab: Record<string, string> = {"Pages":"Pages","Table des matières":"Table des matières","Tableaux":"Tableau","Formes":"Formes","Illustration":"Image","Illustrations":"Image","Notes de bas de page":"Insérer","En-tête":"En-tête","Pied de page":"Pied de page","Textes":"Textes","Équation et symboles":"Équation et symboles","Commentaires":"Commentaire","Objet à partir d’un fichier":"Textes"};
  const menuTabOptions = [
    ["Accueil", "Accueil", Type],
    ["Fichier", "Fichier", File],
    ["Insertion", "Insérer", Plus],
    ["Affichage", "Afficher", Eye],
    ["Révision", "Révision", CheckSquare],
    ["Références", "Références", BookOpen],
    ["Mise en page", "Mise en page", PanelsTopLeft],
    ["Écrire", "Écrire", PenLine],
    ["Outils", "Outils", SlidersHorizontal],
    ["Protection", "Protection", ShieldCheck],
    ["Aide", "Aide", CircleHelp],
  ] as const;
  const insertTableFromGrid = (rows: number, cols: number) => {
    const inserted = editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    if (inserted) toast.success(`Tableau ${rows} × ${cols} inséré dans le document.`);
    else toast.error("Insertion impossible à cet emplacement.");
  };

  const runFootnoteSubcategory = (label: string) => {
    const items = collectFootnotes(editor);
    const selectionPos = editor.state.selection.from;
    const nearestIndex = items.reduce((best, item, index) => {
      if (best < 0) return index;
      return Math.abs(item.pos - selectionPos) < Math.abs(items[best]!.pos - selectionPos) ? index : best;
    }, -1);
    const focusFootnote = (index: number) => {
      const target = items[index];
      if (!target) { toast.info("Aucune note de bas de page dans ce document."); return; }
      editor.chain().focus().setNodeSelection(target.pos).scrollIntoView().run();
    };
    if (label === "Insérer une note") {
      const position = editor.state.selection.from;
      insertFootnote(editor, "");
      const added = collectFootnotes(editor).find(item => item.pos >= position);
      if (!added) { toast.error("La note n’a pas pu être insérée."); return; }
      toast.success("Note de bas de page insérée.");
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLTextAreaElement>(`[data-fn-input="${added.number}"]`);
        input?.scrollIntoView({ block: "center" });
        input?.focus({ preventScroll: true });
      });
      return;
    }
    if (label === "Note précédente") { focusFootnote(nearestIndex < 0 ? -1 : Math.max(0, nearestIndex - 1)); return; }
    if (label === "Note suivante") { focusFootnote(nearestIndex < 0 ? -1 : Math.min(items.length - 1, nearestIndex + 1)); return; }
    if (label === "Supprimer une note") {
      if (nearestIndex < 0) { toast.info("Aucune note à supprimer."); return; }
      deleteFootnote(editor, items[nearestIndex]!.pos);
      toast.success("Note supprimée.");
      return;
    }
    if (label === "Convertir en note de fin") {
      const value = window.prompt("Texte de la note de fin :");
      if (!value?.trim()) return;
      const inserted = editor.chain().focus().insertContent([{ type: "text", text: "†", marks: [{ type: "superscript" }] }]).run()
        && editor.chain().focus("end").insertContent([{ type: "horizontalRule" }, { type: "paragraph", content: [{ type: "text", text: `† ${value.trim()}` }] }]).run();
      inserted ? toast.success("Note de fin ajoutée.") : toast.error("Impossible d’insérer la note de fin.");
      return;
    }
    if (label === "Numérotation" || label === "Options des notes") {
      const format = window.prompt("Numérotation : 1 = chiffres arabes, 2 = chiffres romains, 3 = lettres", "1");
      if (format === null) return;
      const formats = { "1": "arabic", "2": "roman", "3": "letters", arabic: "arabic", roman: "roman", letters: "letters" } as const;
      const numberFormat = formats[format.trim().toLowerCase() as keyof typeof formats];
      if (!numberFormat) { toast.info("Choisissez 1, 2 ou 3 pour le format de numérotation."); return; }
      const startValue = window.prompt("Commencer la numérotation à :", "1");
      if (startValue === null) return;
      const startAt = Number(startValue);
      if (!Number.isInteger(startAt) || startAt < 1 || startAt > 999) { toast.info("Le numéro de départ doit être compris entre 1 et 999."); return; }
      let separatorStyle: "solid" | "dotted" | "double" | "none" | undefined;
      if (label === "Options des notes") {
        const separator = window.prompt("Séparateur : 1 = trait continu, 2 = pointillé, 3 = double, 4 = aucun", "1");
        if (separator === null) return;
        const separators = { "1": "solid", "2": "dotted", "3": "double", "4": "none", solid: "solid", dotted: "dotted", double: "double", none: "none" } as const;
        separatorStyle = separators[separator.trim().toLowerCase() as keyof typeof separators];
        if (!separatorStyle) { toast.info("Choisissez 1, 2, 3 ou 4 pour le séparateur."); return; }
      }
      const applied = applyFootnoteOptions(editor, separatorStyle ? { numberFormat, startAt, separatorStyle } : { numberFormat, startAt });
      applied ? toast.success("Options de numérotation appliquées à toutes les notes.") : toast.info("Insérez d’abord une note de bas de page.");
      return;
    }
    if (label === "Séparateur") {
      const separator = window.prompt("Séparateur : 1 = trait continu, 2 = pointillé, 3 = double, 4 = aucun", "1");
      if (separator === null) return;
      const separators = { "1": "solid", "2": "dotted", "3": "double", "4": "none", solid: "solid", dotted: "dotted", double: "double", none: "none" } as const;
      const separatorStyle = separators[separator.trim().toLowerCase() as keyof typeof separators];
      if (!separatorStyle) { toast.info("Choisissez 1, 2, 3 ou 4 pour le séparateur."); return; }
      const applied = applyFootnoteOptions(editor, { separatorStyle });
      applied ? toast.success("Séparateur des notes mis à jour.") : toast.info("Insérez d’abord une note de bas de page.");
      return;
    }
  };

  const keyboardPanel = (
    <div className="writer-mobile-panel-content writer-mobile-keyboard-panel">
      <Button type="button" variant="outline" onClick={() => { editor.commands.focus(); setPanel(null); }}><Keyboard /> Afficher le clavier Android</Button>
      <Button type="button" variant="outline" onClick={() => { (document.activeElement as HTMLElement | null)?.blur?.(); setPanel(null); }}><KeyboardOff /> Masquer le clavier</Button>
      <Button type="button" variant="ghost" onClick={() => { editor.commands.focus(); toast.info("Curseur réactivé à sa dernière position."); }}><TextCursor /> Revenir au curseur</Button>
    </div>
  );

  // Un seul arbre de commandes pour la barre inférieure Insérer et l’onglet Menu > Insertion.
  // Les deux accès partagent ainsi catégories, sous-panneaux, état et gestionnaires d’actions.
  const insertPanel = (
        <div className="writer-mobile-panel-content writer-insert-panel" aria-label="Rubriques Insérer">
          {insertCategory === "Notes de bas de page" ? (
            <section className="writer-fit-group" aria-label="Panneau autonome Notes de bas de page">
              <div className="flex items-center justify-between gap-2">
                <strong>Notes de bas de page</strong>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setInsertCategory(null); setInsertSubcategory(null); }}>Toutes les rubriques</Button>
              </div>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sous-rubriques Notes de bas de page">
                {(insertSubcategories["Notes de bas de page"] || []).map(([label,iconName]) => {
                  const Icon = getInsertIcon(iconName);
                  return <button key={label} type="button" className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-2 py-2 text-left text-xs hover:bg-accent" aria-label={`Ouvrir la sous-rubrique ${label}`} onClick={() => { setInsertSubcategory(label); if (insertCategory === "Notes de bas de page") runFootnoteSubcategory(label); else { const target = subcategoryTab[insertCategory] || "Insérer"; setMenuTab(target === "Révision" ? "Révision" : "Insérer"); setMenuGroup(target); setPanel("menu"); } }}><Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{label}</span></button>;
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" onClick={() => {
                  const pos = editor.state.selection.from;
                  insertFootnote(editor, "");
                  const added = collectFootnotes(editor).find(item => item.pos >= pos);
                  toast.success("Note de bas de page insérée.");
                  if (added) requestAnimationFrame(() => {
                    const input = document.querySelector<HTMLTextAreaElement>(`[data-fn-input="${added.number}"]`);
                    input?.scrollIntoView({ block: "center" });
                    input?.focus({ preventScroll: true });
                  });
                }}><FilePlus /> Insérer une note</Button>
                <Button type="button" variant="outline" onClick={() => {
                  const value = window.prompt("Texte de la note de fin :");
                  if (!value?.trim()) return;
                  const ok = editor.chain().focus().insertContent([{ type: "text", text: "†", marks: [{ type: "superscript" }] }]).run()
                    && editor.chain().focus("end").insertContent([{ type: "horizontalRule" }, { type: "paragraph", content: [{ type: "text", text: `† ${value.trim()}` }] }]).run();
                  ok ? toast.success("Note de fin ajoutée.") : toast.error("Impossible d’insérer la note de fin.");
                }}><FilePlus2 /> Insérer une note de fin</Button>
                <Button type="button" variant="outline" onClick={() => {
                  const items = collectFootnotes(editor);
                  if (!items.length) { toast.info("Aucune note dans ce document."); return; }
                  const current = items.findIndex(item => item.pos === editor.state.selection.from);
                  const target = items[current < 0 ? 0 : Math.max(0, current - 1)];
                  if (target) editor.chain().focus().setNodeSelection(target.pos).scrollIntoView().run();
                }}><CircleChevronLeft /> Note précédente</Button>
                <Button type="button" variant="outline" onClick={() => {
                  const items = collectFootnotes(editor);
                  if (!items.length) { toast.info("Aucune note dans ce document."); return; }
                  const current = items.findIndex(item => item.pos === editor.state.selection.from);
                  const target = items[current < 0 ? 0 : Math.min(items.length - 1, current + 1)];
                  if (target) editor.chain().focus().setNodeSelection(target.pos).scrollIntoView().run();
                }}><CircleChevronRight /> Note suivante</Button>
              </div>
              <div className="writer-mobile-group-title">Afficher et modifier les notes</div>
              {collectFootnotes(editor).length ? collectFootnotes(editor).map(item => (
                <div key={item.number} className="rounded-lg border p-2 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <strong>Note {item.number}</strong>
                    <div className="flex gap-1">
                      <Button type="button" size="icon" variant="ghost" aria-label={`Atteindre la note ${item.number}`} onClick={() => editor.chain().focus().setNodeSelection(item.pos).scrollIntoView().run()}><BookmarkIcon /></Button>
                      <Button type="button" size="icon" variant="ghost" aria-label={`Supprimer la note ${item.number}`} onClick={() => { deleteFootnote(editor, item.pos); toast.success("Note supprimée."); }}><Trash2 /></Button>
                    </div>
                  </div>
                  <textarea aria-label={`Contenu de la note ${item.number}`} rows={2} defaultValue={item.note} placeholder="Saisissez le contenu de cette note…" onBlur={event => updateFootnote(editor, item.pos, event.currentTarget.value)} className="w-full rounded-md border border-input bg-background p-2 text-sm" />
                </div>
              )) : <p className="text-sm text-muted-foreground">Aucune note de bas de page. Placez le curseur dans le texte puis choisissez « Insérer une note ».</p>}
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                **Numérotation automatique** · Les appels de notes suivent leur ordre d’apparition et se renumérotent lorsque des notes sont supprimées.
              </div>
            </section>
          ) : (
            <>
              {!insertCategory && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Catégories d’insertion">
                {([
                  ["Pages", FilePlus, "Couverture · Page vierge · Sauts"],
                  ["Tableaux", TableIcon, "Créer · Lignes · Colonnes"],
                  ["Formes", Workflow, "Insérer · Modifier · Dimensionner"],
                  ["Illustration", ImageIcon, "Images · Graphiques · Captures"],
                  ["Notes de bas de page", Footprints, "Notes · Notes de fin"],
                  ["En-tête", PanelTop, "Insérer · Modifier · Position"],
                  ["Pied de page", FilePlus2, "Insérer · Modifier · Numéros"],
                  ["Textes", Type, "Zone · WordArt · Lettrine"],
                  ["Équation et symboles", Sigma, "Formules · Fractions · Caractères"],
                  ["Commentaires", MessageSquare, "Ajouter · Parcourir · Supprimer"],
                  ["Table des matières", BookOpen, "Créer · Actualiser · Naviguer"],
                  ["Objet à partir d’un fichier", PaperclipIcon, "Insérer un document comme objet"],
                ] as const).map(([label, Icon, detail]) => (
                  <button
                    key={label}
                    type="button"
                    className="flex min-h-[104px] flex-col items-center justify-center gap-1 rounded-xl border border-border bg-card p-3 text-center transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={label}
                    aria-pressed={insertCategory === label}
                    onClick={event => {
                      event.stopPropagation();
                      setInsertCategory(label);
                      setInsertSubcategory(label === "Objet à partir d’un fichier" ? "Insérer un objet" : null);
                      if (label === "Objet à partir d’un fichier") { setMenuTab("Insérer"); setMenuGroup("Textes"); setPanel("menu"); }
                    }}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <strong className="text-sm leading-tight">{label}</strong>
                    <span className="text-xs text-muted-foreground">{detail}</span>
                  </button>
                ))}
              </div>}
              {insertCategory && (
                <section className="mt-3 flex flex-col gap-3" aria-label={`Fonctionnalités ${insertCategory}`}>
                  <div className="flex items-center justify-between gap-2">
                    <strong>{insertCategory}</strong>
                    <div className="flex items-center gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => setInsertCategory(null)}>Retour</Button>{insertSubcategory && <Button type="button" size="sm" variant="secondary" onClick={() => setInsertSubcategory(null)}>Sous-catégories</Button>}</div>
                  </div>

                  <div className="grid grid-cols-2 gap-2" role="group" aria-label={`Sous-rubriques ${insertCategory}`}>
                    {!insertSubcategory && (insertSubcategories[insertCategory] || []).map(([label,iconName]) => {
                      const Icon = getInsertIcon(iconName);
                      return <button key={label} type="button" className="flex min-h-12 items-center gap-2 rounded-lg border border-border bg-card px-2 py-2 text-left text-xs hover:bg-accent" aria-label={`Ouvrir la sous-rubrique ${label}`} onClick={() => { setInsertSubcategory(label); }}>
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{label}</span>
                      </button>;
                    })}
                  </div>
                  {insertSubcategory && <section className="writer-insert-subcategory-panel mt-2 flex flex-col gap-2" aria-label={`Contenu de la sous-rubrique ${insertSubcategory}`}>
                    <div className="border-b border-border pb-1 text-xs font-semibold">{insertSubcategory}</div>
                    {insertCategory === "Tableaux" && insertSubcategory === "Insérer" && <div className="rounded-xl border border-border bg-card p-3" aria-label="Insérer un tableau">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm">Insérer un tableau</strong>
                      <span className="rounded-md bg-muted px-2 py-1 text-xs font-semibold tabular-nums" aria-live="polite">{tableGridRows} × {tableGridCols}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">Touchez une case pour choisir le nombre de lignes et de colonnes.</p>
                    <div className="mt-3 flex justify-center rounded-lg bg-muted/40 p-3">
                      <div className="grid grid-cols-8 gap-1" role="group" aria-label="Grille de sélection des dimensions du tableau">
                        {Array.from({ length: 80 }, (_, index) => {
                          const rowIndex = Math.floor(index / 8);
                          const colIndex = index % 8;
                          const selected = rowIndex < tableGridRows && colIndex < tableGridCols;
                          return <button
                            key={index}
                            type="button"
                            className={`h-6 w-6 rounded-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/25" : "border-border bg-background hover:border-primary/60"}`}
                            aria-label={`Insérer un tableau de ${rowIndex + 1} lignes et ${colIndex + 1} colonnes`}
                            aria-pressed={tableGridRows === rowIndex + 1 && tableGridCols === colIndex + 1}
                            title={`${rowIndex + 1} × ${colIndex + 1}`}
                            onMouseDown={event => event.preventDefault()}
                            onMouseEnter={() => { setTableGridRows(rowIndex + 1); setTableGridCols(colIndex + 1); }}
                            onFocus={() => { setTableGridRows(rowIndex + 1); setTableGridCols(colIndex + 1); }}
                            onClick={() => insertTableFromGrid(rowIndex + 1, colIndex + 1)}
                          />
                        })}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>Aperçu de la taille sélectionnée</span>
                      <span>Maximum : 10 × 8</span>
                    </div>
                  </div>}
                    {ribbon(subcategoryTab[insertCategory] || "Insérer", false, insertSubcategory, true)}
                  </section>}
                </section>
              )}
            </>
          )}
        </div>
  );

  return createPortal(
    <div className="home-editor writer-mobile-dock-portal" style={{ display: "contents" }}>
    {!assistantChatOpen && panel && panel !== "keyboard" && (
        <section className="writer-dock-open-panel" data-open-panel={panel} role="region" aria-label={`Panneau ${({ fit: "Ajuster à l’écran", text: "Texte", paragraph: "Paragraphe", image: "Image", insert: "Insérer", menu: "Menu", improve: "Améliorer", scan: "Scanner" } as Record<string, string>)[panel] || panel}`}>
          <header className="writer-dock-open-panel-header">
            <strong>{({ fit: "Ajuster à l’écran", text: "Texte", paragraph: "Paragraphe", image: "Image", insert: "Insérer", menu: "Menu", improve: "Améliorer", scan: "Scanner" } as Record<string, string>)[panel] || panel}</strong>
            <button type="button" aria-label="Fermer le panneau" title="Fermer" onClick={() => setPanel(null)}><X size={20} /></button>
          </header>
          <div
            className="writer-dock-open-panel-body"
            data-testid="writer-dock-panel-scroll-region"
            tabIndex={0}
            role="region"
            aria-label={panel === "text" ? "Commandes du panneau Texte" : panel === "improve" ? "Contenu défilant du panneau Améliorer" : `Contenu défilant du panneau ${panel}`}
          >
      {panel === "fit" && (
        <div className="writer-mobile-panel-content writer-fit-panel" aria-label="Ajuster à l’écran">
          <section className="writer-fit-group" aria-label="Ajustement">
            <h4>Ajustement</h4>
            <div className="writer-fit-tool-grid writer-fit-three">
              <button type="button" className={fitActive && fitMode === "page" ? "selected" : ""} aria-pressed={fitActive && fitMode === "page"} onClick={() => fitPaper("page")}><Scan /><span>Ajuster à la page</span>{fitActive && fitMode === "page" && <small><Check size={12} /> Actif</small>}</button>
              <button type="button" className={fitActive && fitMode === "auto" ? "selected" : ""} aria-pressed={fitActive && fitMode === "auto"} onClick={() => fitPaper("auto")}><Scaling /><span>Ajustement auto</span>{fitActive && fitMode === "auto" && <small><Check size={12} /> Actif</small>}</button>
              <button type="button" className={fitActive && fitMode === "width" ? "selected" : ""} aria-pressed={fitActive && fitMode === "width"} onClick={() => fitPaper("width")}><ArrowLeftRight /><span>Ajuster largeur</span>{fitActive && fitMode === "width" && <small><Check size={12} /> Actif</small>}</button>
            </div>
          </section>
          <section className="writer-fit-group" aria-label="Zoom">
            <h4>Zoom</h4>
            <div className="writer-fit-value-card" aria-live="polite">
              <span>Grossissement actuel</span><strong>{Math.round(parseFloat(settings.zoom) || 100)}%</strong>
              <small>Limites : 20% à 400%</small>
            </div>
            <div className="writer-fit-tool-grid writer-fit-three">
              <button type="button" disabled={(parseFloat(settings.zoom) || 100) <= 20} onClick={() => updateZoom(-10)}><ZoomOut /><span>Réduire</span></button>
              <button type="button" disabled={(parseFloat(settings.zoom) || 100) >= 400} onClick={() => updateZoom(10)}><ZoomIn /><span>Agrandir</span></button>
              <button type="button" className="writer-fit-precision" onClick={() => { const input = document.getElementById("writer-fit-zoom-value"); input?.focus(); }}><SlidersHorizontal /><span>Zoom précis</span></button>
            </div>
            <label className="writer-fit-number-field" htmlFor="writer-fit-zoom-value">Valeur exacte (%)
              <div><input id="writer-fit-zoom-value" type="number" inputMode="numeric" min="20" max="400" step="1" value={zoomInput} onChange={e => setZoomInput(e.target.value)} onBlur={commitZoomInput} onKeyDown={e => { if (e.key === "Enter") { commitZoomInput(); e.currentTarget.blur(); } }} /><button type="button" onClick={commitZoomInput}>Appliquer</button></div>
            </label>
            <label className="writer-mobile-zoom-slider">Réglage rapide · {Math.round(parseFloat(settings.zoom) || 100)}%
              <input type="range" min="20" max="400" step="5" value={Math.round(parseFloat(settings.zoom) || 100)} onChange={e => setZoom(Number(e.target.value))} />
            </label>
          </section>
          <section className="writer-fit-group" aria-label="Présentation">
            <h4>Présentation</h4>
            <div className="writer-fit-tool-grid writer-fit-three">
              <button type="button" className={settings.viewMode === "page" && Math.round(parseFloat(settings.zoom) || 100) === 100 ? "selected" : ""} aria-pressed={settings.viewMode === "page" && Math.round(parseFloat(settings.zoom) || 100) === 100} onClick={() => setSettings(s => ({ ...s, viewMode: "page", zoom: "100%" }))}><File /><span>Une page</span>{settings.viewMode === "page" && Math.round(parseFloat(settings.zoom) || 100) === 100 && <small><Check size={12} /> Actif</small>}</button>
              <button type="button" className={settings.viewMode === "multiple" ? "selected" : ""} aria-pressed={settings.viewMode === "multiple"} onClick={() => setSettings(s => ({ ...s, viewMode: "multiple", zoom: "100%" }))}><PanelsTopLeft /><span>Plusieurs pages</span>{settings.viewMode === "multiple" && <small><Check size={12} /> Actif</small>}</button>
              <button type="button" className={settings.viewMode === "lecture" ? "selected" : ""} aria-pressed={settings.viewMode === "lecture"} onClick={() => setSettings(s => ({ ...s, viewMode: "lecture" }))}><BookOpen /><span>Mode lecture</span>{settings.viewMode === "lecture" && <small><Check size={12} /> Actif</small>}</button>
            </div>
          </section>
          <section className="writer-fit-group" aria-label="Écran">
            <h4>Écran</h4>
            <div className="writer-fit-tool-grid writer-fit-two">
              <button type="button" disabled={!document.fullscreenEnabled} className={isFullscreen ? "selected" : ""} aria-pressed={isFullscreen} onClick={() => { if (!document.fullscreenElement) void toggleDocumentFullscreen(); }}><Maximize /><span>Plein écran</span>{isFullscreen && <small><Check size={12} /> Actif</small>}</button>
              <button type="button" disabled={!document.fullscreenElement} onClick={() => { if (document.fullscreenElement) void toggleDocumentFullscreen(); }}><Minimize /><span>Quitter plein écran</span></button>
            </div>
          </section>
          <section className="writer-fit-group" aria-label="Navigation">
            <h4>Navigation</h4>
            <div className="writer-fit-page-status" aria-live="polite"><span>Page affichée</span><strong>{fitCurrentPage} <small>/ {totalPages}</small></strong></div>
            <div className="writer-fit-tool-grid writer-fit-three">
              <button type="button" disabled={fitCurrentPage <= 1} onClick={() => goToPage(Math.max(1, currentPageRef.current - 1))}><CircleChevronLeft /><span>Page précédente</span></button>
              <button type="button" onClick={() => { setPageInput(String(fitCurrentPage)); document.getElementById("writer-fit-page-value")?.focus(); }}><FileSearch /><span>Atteindre une page</span></button>
              <button type="button" disabled={fitCurrentPage >= totalPages} onClick={() => goToPage(Math.min(totalPages, currentPageRef.current + 1))}><CircleChevronRight /><span>Page suivante</span></button>
            </div>
            <label className="writer-fit-number-field" htmlFor="writer-fit-page-value">Numéro de page
              <div><input id="writer-fit-page-value" type="number" inputMode="numeric" min="1" max={totalPages} step="1" value={pageInput} onChange={e => setPageInput(e.target.value)} onBlur={() => { if (pageInput === "") setPageInput(String(fitCurrentPage)); }} onKeyDown={e => { if (e.key === "Enter") { commitPageInput(); e.currentTarget.blur(); } }} /><button type="button" onClick={commitPageInput}>Aller</button></div>
            </label>
          </section>
        </div>
      )}
      {panel === "text" && ribbon("Accueil")}
      {panel === "paragraph" && paragraphPanel}
      {panel === "image" && ribbon("Image")}
      {panel === "insert" && insertPanel}
      {panel === "menu" && (
        <div className="writer-mobile-menu-panel writer-mobile-menu-panel-approved flex min-h-0 flex-col gap-3 rounded-xl border border-border bg-background p-3" aria-label="Menu BERSA Writer">
          <div className="writer-mobile-menu-shortcuts flex min-w-0 flex-row flex-nowrap gap-1 overflow-x-auto overscroll-x-contain touch-pan-x rounded-lg bg-muted/60" role="tablist" aria-label="Rubriques du Menu" style={{ flex: "0 0 auto" }}>
            {menuTabOptions.map(([label, groupKey], index) => (
              <button
                type="button"
                role="tab"
                key={label}
                id={`writer-menu-tab-${index}`}
                data-menu-tab-index={index}
                title={label}
                aria-label={label}
                aria-selected={menuTab === label}
                aria-controls="writer-menu-content"
                tabIndex={menuTab === label ? 0 : -1}
                className={menuTab === label ? "active" : ""}
                onClick={() => {
                  setMenuTab(label);
                  setMenuGroup(groupKey);
                  setInsertSubcategory(null);
                }}
                onKeyDown={event => {
                  const currentIndex = Number(event.currentTarget.dataset["menuTabIndex"]);
                  let nextIndex = currentIndex;
                  if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % menuTabOptions.length;
                  else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + menuTabOptions.length) % menuTabOptions.length;
                  else if (event.key === "Home") nextIndex = 0;
                  else if (event.key === "End") nextIndex = menuTabOptions.length - 1;
                  else return;
                  event.preventDefault();
                  const nextTab = menuTabOptions[nextIndex];
                  if (!nextTab) return;
                  setMenuTab(nextTab[0]);
                  setMenuGroup(nextTab[1]);
                  setInsertSubcategory(null);
                  event.currentTarget.parentElement
                    ?.querySelector<HTMLButtonElement>(`[data-menu-tab-index="${nextIndex}"]`)
                    ?.focus();
                }}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div
            id="writer-menu-content"
            className="writer-mobile-menu-content writer-menu-window-surface min-h-0 overflow-y-auto overscroll-contain touch-pan-y"
            role="region"
            aria-label={`Commandes ${menuTab === "Révision" ? "Révision" : menuTab}`}
            aria-describedby={`writer-menu-tab-${Math.max(0, menuTabOptions.findIndex(([label]) => label === menuTab))}`}
            tabIndex={0}
          >
            {menuTab === "Accueil" ? (
              <div className="writer-menu-home-sections writer-menu-ribbon-sections">
                {ribbon("Accueil", true, null, true)}
              </div>
            ) : menuTab === "Fichier" ? (
              <div className="writer-menu-file-sections writer-menu-ribbon-sections writer-menu-standard-sections">
                {ribbon("Fichier", true, null, true)}
              </div>
            ) : menuTab === "Insertion" ? (
              <div className="writer-menu-insert-sections writer-menu-ribbon-sections writer-menu-standard-sections">
                {insertPanel}
              </div>
            ) : menuTab === "Mise en page" ? (
              <div className="writer-menu-layout-sections writer-menu-ribbon-sections writer-menu-standard-sections flex flex-col gap-3">
                {ribbon("Mise en page", true, null, true)}
                {ribbon("Paragraphe", true, null, true)}
              </div>
            ) : menuTab === "Révision" ? (
              <div className="writer-menu-review-sections writer-menu-ribbon-sections">
                {ribbon("Révision", true, null, true)}
                {ribbon("Révision linguistique", true, null, true)}
              </div>
            ) : menuTab === "Outils" ? (
              <div className="writer-mobile-panel-content writer-menu-standard-sections flex flex-col gap-3 p-2" aria-label="Outils du document">
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Search className="h-4 w-4" aria-hidden="true" />Recherche et remplacement</h3>
                  <div className="flex min-w-0 items-center gap-2">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input aria-label="Rechercher dans le document" placeholder="Rechercher un texte" value={findValue} onChange={e => { setFindValue(e.target.value); setFindMatchIndex(0); }} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" />
                    <Button type="button" size="icon" variant="ghost" aria-label="Effacer la recherche" disabled={!findValue} onClick={() => { setFindValue(""); setFindMatchIndex(0); }}><X className="h-4 w-4" /></Button>
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <Replace className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input aria-label="Remplacer par" placeholder="Remplacer par" value={replaceValue} onChange={e => setReplaceValue(e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" />
                    <Button type="button" size="icon" variant="ghost" aria-label="Effacer le remplacement" disabled={!replaceValue} onClick={() => setReplaceValue("")}><X className="h-4 w-4" /></Button>
                  </div>
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {!findValue ? "Saisissez un texte pour rechercher dans le document." : toolMatches.length ? `${toolMatches.length} occurrence(s) trouvée(s) · ${Math.min(findMatchIndex + 1, toolMatches.length)}/${toolMatches.length}` : "Aucune occurrence trouvée."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" disabled={!findValue || !toolMatches.length} onClick={() => navigateToolMatch(findMatchIndex)}><Search className="mr-1 h-4 w-4" />Rechercher</Button>
                    <Button type="button" size="sm" variant="outline" disabled={!toolMatches.length} aria-label="Occurrence précédente" onClick={() => navigateToolMatch(findMatchIndex - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Précédente</Button>
                    <Button type="button" size="sm" variant="outline" disabled={!toolMatches.length} aria-label="Occurrence suivante" onClick={() => navigateToolMatch(findMatchIndex + 1)}><ChevronRight className="mr-1 h-4 w-4" />Suivante</Button>
                    <Button type="button" size="sm" variant="secondary" disabled={!toolMatches.length} onClick={replaceCurrentToolMatch}><Replace className="mr-1 h-4 w-4" />Remplacer</Button>
                    <Button type="button" size="sm" variant="secondary" disabled={!toolMatches.length} onClick={() => {
                      const count = replaceAllText(editor, findValue, replaceValue);
                      setFindMatchIndex(0);
                      count ? toast.success(`${count} remplacement(s) effectué(s).`) : toast.info("Texte introuvable.");
                    }}><CheckCircle2 className="mr-1 h-4 w-4" />Tout remplacer</Button>
                  </div>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4" aria-hidden="true" />Statistiques du document</h3>
                  <div className="writer-mobile-stat-grid" aria-label="Statistiques actualisées du document">
                    <div><HashIcon aria-hidden="true" /><strong>{countWriterWords(editor.getText())}</strong><span>Mots</span></div>
                    <div><TextCursorInput aria-hidden="true" /><strong>{Array.from(editor.getText()).length}</strong><span>Caractères</span></div>
                    <div><CaseSensitive aria-hidden="true" /><strong>{Array.from(editor.getText().replace(/[\s]/g, "")).length}</strong><span>Sans espaces</span></div>
                    <div><ListOrdered aria-hidden="true" /><strong>{editor.getText().split(/[\n]+/).filter(Boolean).length}</strong><span>Paragraphes</span></div>
                    <div><File aria-hidden="true" /><strong>{Number(editor.view.dom.dataset["pages"]) || 1}</strong><span>Pages</span></div>
                  </div>
                  <p className="text-xs text-muted-foreground">Les statistiques se mettent à jour à chaque modification du document.</p>
                </section>
              </div>
            ) : menuTab === "Protection" ? (
              <div className="writer-mobile-panel-content writer-menu-standard-sections flex flex-col gap-3 p-2" aria-label="Protection du document">
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Verrouillage de l’édition</h3>
                  <div className="flex items-center justify-between gap-3 rounded-md border border-border p-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {documentLocked ? <Lock className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Unlock className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <strong className="text-sm">{documentLocked ? "Édition verrouillée" : "Édition autorisée"}</strong>
                        <span className="text-xs text-muted-foreground" aria-live="polite">{documentLocked ? "La saisie directe dans la zone du document est bloquée." : "La saisie dans le document est autorisée."}</span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border px-2 py-1 text-xs" data-testid="writer-protection-state">{documentLocked ? "Verrouillé" : "Ouvert"}</span>
                  </div>
                  <Button type="button" size="sm" variant={documentLocked ? "secondary" : "default"} className="self-start" aria-pressed={documentLocked} onClick={() => {
                    const nextLocked = !documentLocked;
                    if (nextLocked) {
                      originalEditableRef.current = editor.isEditable;
                      documentLockedRef.current = true;
                      editor.setEditable(false);
                    } else {
                      editor.setEditable(originalEditableRef.current ?? true);
                      originalEditableRef.current = null;
                      documentLockedRef.current = false;
                    }
                    setDocumentLocked(nextLocked);
                    toast.success(nextLocked ? "Édition verrouillée sur cet appareil." : "Édition autorisée.");
                  }}>
                    {documentLocked ? <Unlock className="mr-1 h-4 w-4" aria-hidden="true" /> : <Lock className="mr-1 h-4 w-4" aria-hidden="true" />}
                    {documentLocked ? "Autoriser l’édition" : "Verrouiller l’édition"}
                  </Button>
                </section>
                <section className="flex flex-col gap-1 rounded-md border border-border p-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Info className="h-4 w-4" aria-hidden="true" />Limites de cette protection</h3>
                  <p className="text-xs text-muted-foreground">Ce verrouillage local bloque la saisie directe dans l’éditeur sur cet appareil. Il ne protège pas le fichier par mot de passe, ne chiffre pas son contenu et ne remplace pas les droits d’accès au stockage ou au partage.</p>
                  <p className="text-xs text-muted-foreground">Le verrouillage est automatiquement levé lorsque l’éditeur est démonté ou remplacé.</p>
                </section>
              </div>
            ) : menuTab === "Aide" ? (
              <div className="writer-menu-standard-sections flex flex-col gap-3 p-2" aria-label="Aide BERSA Writer">
                <section className="flex items-start gap-3 rounded-lg border border-border p-3">
                  <CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <h3 className="text-sm font-semibold">Guide d’orientation BERSA Writer</h3>
                    <p className="text-xs text-muted-foreground">Ce guide vous indique où trouver les commandes et comment réaliser les opérations courantes. Touchez une rubrique pour ouvrir directement sa fenêtre.</p>
                  </div>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><BookOpen className="h-4 w-4" aria-hidden="true" />Démarrer en 4 étapes</h3>
                  <ol className="list-decimal space-y-1.5 pl-5 text-xs text-muted-foreground">
                    <li>Ouvrez un document existant ou créez-en un depuis l’écran d’accueil.</li>
                    <li>Touchez la page pour placer le curseur, puis saisissez votre texte avec le clavier.</li>
                    <li>Sélectionnez un passage pour le mettre en forme ; utilisez les barres Texte et Paragraphe pour régler son apparence.</li>
                    <li>Enregistrez votre travail, puis exportez-le en DOCX ou PDF depuis Fichier.</li>
                  </ol>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><PanelsTopLeft className="h-4 w-4" aria-hidden="true" />Toutes les fenêtres du Menu</h3>
                  <p className="text-xs text-muted-foreground">La rangée des onglets se fait défiler horizontalement ; le panneau de commandes défile verticalement. Les rubriques ci-dessous ouvrent leur fenêtre correspondante.</p>
                  <label className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Rechercher une fonction dans l’aide"
                      placeholder="Ex. : police, tableau, page, protection…"
                      value={helpSearch}
                      onChange={event => setHelpSearch(event.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                    />
                    {helpSearch.trim() && <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => setHelpSearch("")}>Effacer</Button>}
                  </label>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Accès direct aux rubriques du Menu">
                    {menuTabOptions
                      .filter(([label]) => label !== "Aide")
                      .filter(([label, groupKey]) => {
                        const searchable = ({
                          "Accueil": "police taille couleur surlignage paragraphe liste numérotation format accueil",
                          "Fichier": "ouvrir créer enregistrer exporter docx pdf imprimer partager document",
                          "Insertion": "tableau image forme page note pied de page en-tête équation symbole commentaire",
                          "Affichage": "zoom écran ajuster largeur hauteur page règle navigation",
                          "Révision": "commentaire correction langue orthographe suivi modifications comparer",
                          "Références": "note bas page citation bibliographie table matières index source",
                          "Mise en page": "marge orientation format papier colonne saut page",
                          "Écrire": "rédaction dessin texte manuscrit assistance",
                          "Outils": "rechercher remplacer statistiques mots caractères pages",
                          "Protection": "verrouiller déverrouiller édition sécurité",
                        } as Record<string, string>)[label] || "";
                        return `${label} ${groupKey} ${searchable}`.toLocaleLowerCase("fr").includes(helpSearch.trim().toLocaleLowerCase("fr"));
                      })
                      .map(([label, groupKey, Icon]) => (
                        <Button key={label} type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => { setMenuTab(label); setMenuGroup(groupKey); setInsertSubcategory(null); setHelpSearch(""); }}>
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{label}</span>
                        </Button>
                      ))}
                  </div>
                  {helpSearch.trim() && !menuTabOptions.some(([label, groupKey]) => {
                    const searchable = ({
                      "Accueil": "police taille couleur surlignage paragraphe liste numérotation format accueil",
                      "Fichier": "ouvrir créer enregistrer exporter docx pdf imprimer partager document",
                      "Insertion": "tableau image forme page note pied de page en-tête équation symbole commentaire",
                      "Affichage": "zoom écran ajuster largeur hauteur page règle navigation",
                      "Révision": "commentaire correction langue orthographe suivi modifications comparer",
                      "Références": "note bas page citation bibliographie table matières index source",
                      "Mise en page": "marge orientation format papier colonne saut page",
                      "Écrire": "rédaction dessin texte manuscrit assistance",
                      "Outils": "rechercher remplacer statistiques mots caractères pages",
                      "Protection": "verrouiller déverrouiller édition sécurité",
                    } as Record<string, string>)[label] || "";
                    return label !== "Aide" && `${label} ${groupKey} ${searchable}`.toLocaleLowerCase("fr").includes(helpSearch.trim().toLocaleLowerCase("fr"));
                  }) && <p className="text-xs text-muted-foreground" role="status">Aucune rubrique ne correspond. Essayez un autre mot-clé.</p>}
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Type className="h-4 w-4" aria-hidden="true" />Retrouver rapidement une fonction</h3>
                  <div className="space-y-2 text-xs">
                    <div><strong>Fichier et gestion du document</strong><p className="text-muted-foreground">Ouvrez ou créez un document depuis l’accueil. Dans Fichier, retrouvez les opérations de gestion et de sortie proposées par votre version ; enregistrez régulièrement et choisissez DOCX pour poursuivre la modification ou PDF pour partager une mise en page figée.</p></div>
                    <div><strong>Texte et paragraphes</strong><p className="text-muted-foreground">Utilisez Texte pour la police, la taille, les styles, la couleur et le surlignage ; Paragraphe pour l’alignement, les retraits, les listes et l’espacement. Les réglages s’appliquent à la sélection ou au paragraphe actif.</p></div>
                    <div><strong>Ajouter et organiser le contenu</strong><p className="text-muted-foreground">Insertion permet d’ajouter des pages, tableaux, images, formes, zones de texte, notes de bas de page, en-têtes, pieds de page, équations et commentaires. Touchez une sous-rubrique pour afficher ses commandes spécialisées.</p></div>
                    <div><strong>Images et numérisation</strong><p className="text-muted-foreground">Sélectionnez une image pour régler sa taille, sa position et son habillage. Scanner sert à capturer un document papier, ajuster son cadrage et appliquer un nettoyage avant de l’utiliser.</p></div>
                    <div><strong>Révision et références</strong><p className="text-muted-foreground">Révision rassemble les outils de relecture et de suivi des modifications. Références donne accès aux fonctions documentaires disponibles, notamment les notes, citations et éléments de référence ; vérifiez le résultat dans le document avant export.</p></div>
                    <div><strong>Présentation de la page</strong><p className="text-muted-foreground">Mise en page règle le format papier, l’orientation, les marges, les colonnes et certains espacements. Affichage règle la lecture et la présentation à l’écran ; Ajuster adapte la page à la largeur ou à la hauteur visible.</p></div>
                    <div><strong>Assistance à la rédaction</strong><p className="text-muted-foreground">Améliorer propose les outils d’aide à la correction, à la reformulation et à la traduction. Écrire donne accès aux outils de rédaction et de dessin. Relisez toujours le texte généré avant de le conserver.</p></div>
                    <div><strong>Outils et sécurité</strong><p className="text-muted-foreground">Outils contient la recherche, le remplacement et les statistiques du document. Protection verrouille temporairement la saisie sur cet appareil ; ce n’est pas un mot de passe, un chiffrement du fichier ni un contrôle des droits de partage.</p></div>
                  </div>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><TextCursorInput className="h-4 w-4" aria-hidden="true" />Sélection et commandes contextuelles</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                    <li>Un appui dans la page place le curseur à l’endroit choisi ; maintenez le doigt sur un mot pour commencer une sélection.</li>
                    <li>Étendez la sélection avec les poignées, puis utilisez Copier, Couper, Coller ou Tout sélectionner selon le besoin.</li>
                    <li>Les commandes de mise en forme s’appliquent au texte sélectionné ; sans sélection, elles concernent la saisie à venir ou le paragraphe actif.</li>
                    <li>Après une insertion ou une modification importante, vérifiez le résultat sur la page avant de poursuivre.</li>
                  </ul>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Scaling className="h-4 w-4" aria-hidden="true" />Affichage et navigation dans le document</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                    <li>Utilisez les commandes de zoom pour agrandir ou réduire l’affichage sans modifier volontairement la mise en page du document.</li>
                    <li>Dans Ajuster, choisissez l’adaptation à la largeur ou à la page entière ; utilisez les commandes de page pour vous déplacer dans les documents longs.</li>
                    <li>Le zoom change la taille d’affichage, pas le format papier, les marges ni le contenu enregistré.</li>
                  </ul>
                </section>
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Smartphone className="h-4 w-4" aria-hidden="true" />Gestes utiles sur téléphone</h3>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                    <li>Faites défiler les onglets du Menu latéralement pour voir toutes les fenêtres.</li>
                    <li>Faites défiler le panneau vers le haut ou le bas pour atteindre les commandes.</li>
                    <li>Touchez la page pour placer le curseur ; sélectionnez du texte pour afficher les actions contextuelles.</li>
                    <li>Utilisez Ajuster pour adapter la page à l’écran et Clavier pour revenir à la saisie.</li>
                  </ul>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Accès rapide aux barres de l’éditeur">
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("text")}><TextCursor className="h-4 w-4 shrink-0" aria-hidden="true" />Texte</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("paragraph")}><ListOrdered className="h-4 w-4 shrink-0" aria-hidden="true" />Paragraphe</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("image")}><ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />Image</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("improve")}><Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />Améliorer</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("scan")}><Scan className="h-4 w-4 shrink-0" aria-hidden="true" />Scanner</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => { setPanel("insert"); setInsertCategory(null); setInsertSubcategory(null); }}><Plus className="h-4 w-4 shrink-0" aria-hidden="true" />Insérer</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("fit")}><Maximize className="h-4 w-4 shrink-0" aria-hidden="true" />Ajuster</Button>
                    <Button type="button" variant="outline" size="sm" className="min-w-0 justify-start gap-2" onClick={() => setPanel("keyboard")}><Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />Clavier</Button>
                  </div>
                </section>
                <section className="rounded-md border border-border p-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold"><Info className="h-4 w-4" aria-hidden="true" />À propos et limites</h3>
                  <p className="mt-1 text-xs text-muted-foreground">BERSA Writer — Berceau du Savoir. Les commandes visibles peuvent dépendre du type de document, de la sélection et des fonctions disponibles dans votre version. Pensez à enregistrer avant une opération importante. Le verrouillage de Protection est local et temporaire ; il ne remplace pas un mot de passe ni les droits de partage.</p>
                </section>
              </div>
            ) : (
              <div className="writer-menu-standard-sections writer-menu-ribbon-sections" aria-label={`Commandes ${menuTab}`}>
                {ribbon(menuGroup, true, null, true)}
              </div>
            )}
          </div>
        </div>
      )}
      {panel === "improve" && morePanel}
      {panel === "scan" && scanPanel}
          </div>
        </section>
      )}

    <div
      className="no-print writer-bottom-dock"
      style={{
        position: "fixed",
        bottom: `${Math.max(6, keyboardOffset + 6)}px`,
        left: "0",
        right: "0",
        marginLeft: "auto",
        marginRight: "auto",
        transform: "none",
        width: "calc(100vw - 12px)",
        display: assistantChatOpen ? "none" : undefined,
      }}
    >
      {panel === "keyboard" && keyboardPanel}
      <div className="writer-bottom-dock-bar writer-bottom-dock-bar-scroll" role="group" aria-label="Barres principales de Writer" style={{ position: "relative", order: 1, left: "50%", transform: "translateX(-50%)", width: "calc(100vw - 12px)", maxWidth: "min(calc(100vw - 12px), 760px)", margin: 0, boxSizing: "border-box" }}>
        <div className="writer-dock-scroll-lane" aria-label="Commandes principales et commandes complémentaires, faire défiler horizontalement">
          <button type="button" aria-label="Ajuster à l’écran" title="Ajuster à l’écran" data-dock-panel="fit" className={panel === "fit" ? "active active-fit" : ""} aria-expanded={panel === "fit"} onClick={() => toggle("fit")}><WriterFitIcon /><span>Ajuster</span></button>
          <button type="button" data-dock-panel="text" className={panel === "text" ? "active active-text" : ""} aria-expanded={panel === "text"} onClick={() => toggle("text")}><WriterTextIcon /><span>Texte</span></button>
          <button type="button" data-dock-panel="paragraph" className={panel === "paragraph" ? "active active-paragraph" : ""} aria-expanded={panel === "paragraph"} onClick={() => toggle("paragraph")}><ParagraphToolbarIcon /><span>Paragraphe</span></button>
          <button type="button" data-dock-panel="image" className={panel === "image" ? "active active-image" : ""} aria-expanded={panel === "image"} onClick={() => toggle("image")}><WriterImageToolbarIcon /><span>Image</span></button>
          <button type="button" data-dock-panel="scan" className={panel === "scan" ? "active active-scan" : ""} aria-expanded={panel === "scan"} onClick={() => toggle("scan")}><ScanText className="writer-dock-unified-icon" aria-hidden="true" /><span>Scanner</span></button>
          <button type="button" data-dock-panel="improve" className={panel === "improve" ? "active active-improve" : ""} aria-expanded={panel === "improve"} onClick={() => toggle("improve")}><Sparkles className="writer-dock-unified-icon" aria-hidden="true" /><span>Améliorer</span></button>
        </div>
          <button type="button" className={`writer-dock-fixed ${panel === "menu" ? "active active-menu" : ""}`} data-dock-panel="menu" aria-expanded={panel === "menu"} onClick={() => { setMenuTab("Accueil"); setMenuGroup("Accueil"); setInsertCategory(null); setInsertSubcategory(null); setPanel("menu"); }}><img className="writer-dock-tools-icon writer-dock-unified-icon" src="/outils-icon.png" alt="" aria-hidden="true" loading="eager" fetchPriority="high" decoding="async" /><span>Menu</span></button>
          <button type="button" className={`writer-dock-fixed ${panel === "insert" ? "active active-insert" : ""}`} data-dock-panel="insert" aria-expanded={panel === "insert"} onClick={() => toggle("insert")}><Plus className="writer-dock-unified-icon" /><span>Insérer</span></button>
          <button
            type="button"
            className={`writer-dock-fixed ${panel === "keyboard" ? "active active-keyboard" : ""}`}
            data-dock-panel="keyboard"
          aria-label="Clavier"
          aria-expanded={panel === "keyboard"}
          title="Toucher : afficher le clavier · Appui long : options"
          onPointerDown={event => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            clearKeyboardLongPress();
            keyboardLongPressTriggered.current = false;
            keyboardLongPressTimer.current = setTimeout(() => {
              keyboardLongPressTriggered.current = true;
              setPanel("keyboard");
            }, 550);
          }}
          onTouchStart={() => {
            clearKeyboardLongPress();
            keyboardLongPressTriggered.current = false;
            keyboardLongPressTimer.current = setTimeout(() => {
              keyboardLongPressTriggered.current = true;
              setPanel("keyboard");
            }, 550);
          }}
          onPointerUp={clearKeyboardLongPress}
          onTouchEnd={clearKeyboardLongPress}
          onTouchCancel={clearKeyboardLongPress}
          onPointerLeave={clearKeyboardLongPress}
          onPointerCancel={clearKeyboardLongPress}
          onContextMenu={event => {
            event.preventDefault();
            clearKeyboardLongPress();
            keyboardLongPressTriggered.current = true;
            setPanel("keyboard");
          }}
          onClick={() => {
            if (keyboardLongPressTriggered.current) {
              keyboardLongPressTriggered.current = false;
              return;
            }
            clearKeyboardLongPress();
            if (keyboardOffset > 80 || editor.isFocused) {
              editor.view.dom.blur();
              setPanel(null);
            } else {
              setPanel(null);
              editor.commands.focus();
            }
          }}
        >
          <WriterKeyboardToolbarIcon />
          <span>Clavier</span>
        </button>
      </div>
    </div>
    </div>,
    document.body,
  );
}
