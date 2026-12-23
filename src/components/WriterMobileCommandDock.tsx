import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import {
  Maximize, Type, Image as ImageIcon, Keyboard, KeyboardOff, TextCursor,
  ZoomIn, ZoomOut, RotateCcw, Undo2, Redo2, Plus, AlignLeft, AlignCenter,
  AlignRight, AlignJustify, List, ListOrdered, IndentIncrease, IndentDecrease,
  Search, Replace, Monitor, Smartphone, SlidersHorizontal, X,
  Columns2, File, Paintbrush, History, ImagePlus, TextCursorInput,
  CaseSensitive, CheckSquare, Eye, Table as TableIcon, BookOpen,
  Hash as HashIcon, ScanText, Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditorRibbon, type PageSettings } from "@/components/EditorRibbon";
import { changeIndent, findTextMatches, replaceAllText } from "@/lib/writer-commands";
import { setParagraphLayout } from "@/lib/writer-layout";
import { countWriterWords } from "@/lib/writer-statistics";
import { toast } from "sonner";

type DockPanel = "fit" | "text" | "paragraph" | "image" | "menu" | "insert" | "improve" | "scan" | "keyboard" | null;


function WriterFitIcon() {
  return <Maximize className="writer-dock-wps-icon" data-testid="writer-fit-toolbar-icon" aria-hidden="true" />;
}

function WriterTextIcon() {
  return <svg className="writer-dock-wps-icon" data-testid="writer-text-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.8 18 8.1 6h1.8l4.3 12M5.3 14h7.4M15.5 10.2h5M18 7.7v10.6" /></svg>;
}

function WriterImageToolbarIcon() {
  return <svg className="writer-dock-wps-icon" data-testid="writer-image-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="1.2" /><circle cx="15.7" cy="9" r="1.5" /><path d="m5.2 17 4.4-4.5 2.7 2.5 2.1-2 4.4 4" /></svg>;
}

function WriterKeyboardToolbarIcon() {
  return <svg className="writer-dock-wps-icon" data-testid="writer-keyboard-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.8" y="5.5" width="18.4" height="13" rx="1.5" /><path d="M5.8 9h.1M9 9h.1M12.2 9h.1M15.4 9h.1M18.2 9h.1M5.8 12h.1M9 12h.1M12.2 12h.1M15.4 12h.1M18.2 12h.1M8 15.5h8" /></svg>;
}

function ParagraphToolbarIcon() {
  return (
    <svg
      className="writer-dock-paragraph-icon"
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
  editor, settings, setSettings, fitPaper, attach, correct, translate,
  exportPdf, exportDocument, saveVersion, openVersions, cloudState,
  keyboardOffset, assistantPanel, openAssistantPanel, assistantChatOpen, onPanelVisibilityChange,
}: {
  editor: Editor | null;
  settings: PageSettings;
  setSettings: React.Dispatch<React.SetStateAction<PageSettings>>;
  fitPaper: () => void;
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
  assistantChatOpen?: boolean;
  onPanelVisibilityChange?: (isOpen: boolean) => void;
}) {
  const [panel, setPanel] = useState<DockPanel>(null);
  const [menuTab, setMenuTab] = useState("Accueil");
  const [findValue, setFindValue] = useState("");
  const [replaceValue, setReplaceValue] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [scanText, setScanText] = useState("");
  const scanInputRef = useRef<HTMLInputElement>(null);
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
    onPanelVisibilityChange?.(panel !== null);
    return () => onPanelVisibilityChange?.(false);
  }, [panel, onPanelVisibilityChange]);
  useEffect(() => () => {
    if (keyboardLongPressTimer.current !== null) clearTimeout(keyboardLongPressTimer.current);
  }, []);
  if (!editor) return null;

  const toggle = (next: Exclude<DockPanel, null>) => setPanel(current => current === next ? null : next);
  const updateZoom = (delta: number) => setSettings(s => ({ ...s, zoom: `${Math.max(20, Math.min(400, (parseFloat(s.zoom) || 100) + delta))}%` }));
  const selectionText = () => editor.state.selection.empty
    ? editor.getText()
    : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "\n");
  const paragraphAction = (label: string, action: () => boolean) => {
    const ok = action();
    ok ? toast.success(label) : toast.info("Action non disponible à cet emplacement.");
  };
  const ribbon = (tab: string) => (
    <div className="writer-dock-ribbon" aria-label={`Panneau ${tab}`}>
      <EditorRibbon
        key={tab}
        editor={editor}
        tab={tab}
        setTab={value => { setMenuTab(value); }}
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
      />
    </div>
  );

  const paragraphPanel = (
    <div className="writer-mobile-panel-content" aria-label="Commandes de paragraphe">
      <div className="writer-mobile-command-group">
        <span className="writer-mobile-group-title">Alignement</span>
        <div className="writer-mobile-command-row">
          {([["left", AlignLeft, "Gauche"], ["center", AlignCenter, "Centrer"], ["right", AlignRight, "Droite"], ["justify", AlignJustify, "Justifier"]] as const).map(([align, Icon, label]) => (
            <Button key={align} type="button" size="icon" variant={editor.isActive({ textAlign: align }) ? "secondary" : "ghost"} aria-label={label} title={label} onMouseDown={e => e.preventDefault()} onClick={() => paragraphAction(label, () => editor.chain().focus().setTextAlign(align).run())}><Icon /></Button>
          ))}
        </div>
      </div>
      <div className="writer-mobile-command-group">
        <span className="writer-mobile-group-title">Listes et retraits</span>
        <div className="writer-mobile-command-row">
          <Button type="button" size="icon" variant={editor.isActive("bulletList") ? "secondary" : "ghost"} title="Puces" aria-label="Puces" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBulletList().run()}><List /></Button>
          <Button type="button" size="icon" variant={editor.isActive("orderedList") ? "secondary" : "ghost"} title="Numérotation" aria-label="Numérotation" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered /></Button>
          <Button type="button" size="icon" variant="ghost" title="Augmenter le retrait" aria-label="Augmenter le retrait" onMouseDown={e => e.preventDefault()} onClick={() => { const ok = changeIndent(editor, 1); ok ? toast.success("Retrait augmenté.") : toast.info("Placez le curseur dans un paragraphe."); }}><IndentIncrease /></Button>
          <Button type="button" size="icon" variant="ghost" title="Diminuer le retrait" aria-label="Diminuer le retrait" onMouseDown={e => e.preventDefault()} onClick={() => { const ok = changeIndent(editor, -1); ok ? toast.success("Retrait diminué.") : toast.info("Placez le curseur dans un paragraphe."); }}><IndentDecrease /></Button>
        </div>
      </div>
      <div className="writer-mobile-select-grid">
        <label>Interligne
          <select value={String(editor.getAttributes("paragraph")["paragraphLine"] || settings.lineSpacing || "1.15")} onChange={e => { const v = e.target.value; setSettings(s => ({ ...s, lineSpacing: v })); paragraphAction("Interligne appliqué.", () => setParagraphLayout(editor, { paragraphLine: v })); }}>
            {["1", "1.15", "1.5", "2", "2.5", "3"].map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <label>Espacement après
          <select value={String(editor.getAttributes("paragraph")["paragraphSpacing"] ?? "8pt")} onChange={e => paragraphAction("Espacement appliqué.", () => setParagraphLayout(editor, { paragraphSpacing: e.target.value }))}>
            {["0pt", "4pt", "6pt", "8pt", "12pt", "18pt", "24pt"].map(v => <option key={v}>{v}</option>)}
          </select>
        </label>
        <label>Retrait première ligne
          <select value={String(editor.getAttributes("paragraph")["firstLineIndent"] ?? 0)} onChange={e => paragraphAction("Retrait appliqué.", () => setParagraphLayout(editor, { firstLineIndent: Number(e.target.value) }))}>
            {[-1, -0.5, 0, 0.5, 1, 1.25, 1.5, 2].map(v => <option key={v} value={v}>{v.toLocaleString("fr-FR")} cm</option>)}
          </select>
        </label>
      </div>
      <p className="writer-mobile-panel-note">Les retraits, espacements et alignements s’appliquent au paragraphe du curseur ou à la sélection.</p>
    </div>
  );

  const morePanel = (
    <div className="writer-mobile-panel-content" aria-label="Améliorer">
      <div className="writer-mobile-command-row">
        <Button type="button" variant="outline" size="sm" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Undo2 /> Annuler</Button>
        <Button type="button" variant="outline" size="sm" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Redo2 /> Rétablir</Button>
        <Button type="button" variant="outline" size="sm" onClick={openVersions}><History /> Historique</Button>
      </div>
      <div className="writer-mobile-stat-grid">
        <div><HashIcon /><strong>{countWriterWords(editor.getText())}</strong><span>Mots</span></div>
        <div><TextCursorInput /><strong>{editor.getText().length}</strong><span>Caractères</span></div>
        <div><CaseSensitive /><strong>{editor.getText().replace(/\s/g, "").length}</strong><span>Sans espaces</span></div>
        <div><ListOrdered /><strong>{editor.getText().split(/\n+/).filter(Boolean).length}</strong><span>Paragraphes</span></div>
        <div><File /><strong>{Number(editor.view.dom.dataset["pages"]) || 1}</strong><span>Pages</span></div>
      </div>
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
      {assistantPanel}
    </div>
  );

  const scanPanel = (
    <div className="writer-mobile-panel-content writer-mobile-scan-panel" aria-label="Scanner le texte">
      <p className="writer-mobile-panel-note">Photographiez une page ou choisissez une image pour reconnaître son texte et l’insérer dans le document.</p>
      <input ref={scanInputRef} type="file" accept="image/*" capture="environment" aria-label="Choisir ou photographier une page" onChange={async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        setScanBusy(true); setScanText("");
        try {
          const { createWorker } = await import("tesseract.js");
          const worker = await createWorker("fra+eng");
          try {
            const result = await worker.recognize(file);
            const recognized = result.data.text.trim();
            setScanText(recognized);
            if (recognized) {
              editor.chain().focus().insertContent(recognized).run();
              toast.success("Texte reconnu et inséré dans le document.");
            } else toast.info("Aucun texte lisible détecté. Essayez une image plus nette.");
          } finally { await worker.terminate(); }
        } catch (error) {
          console.error("Writer OCR scan failed", error);
          toast.error("La reconnaissance du texte a échoué. Réessayez avec une image plus nette.");
        } finally { setScanBusy(false); e.target.value = ""; }
      }} />
      <Button type="button" variant="outline" disabled={scanBusy} onClick={() => scanInputRef.current?.click()}>
        <ScanText /> {scanBusy ? "Reconnaissance en cours…" : "Scanner le texte"}
      </Button>
      {scanText && <div className="writer-mobile-scan-result" aria-live="polite">{scanText}</div>}
    </div>
  );

  const keyboardPanel = (
    <div className="writer-mobile-panel-content writer-mobile-keyboard-panel">
      <Button type="button" variant="outline" onClick={() => { editor.commands.focus(); setPanel(null); }}><Keyboard /> Afficher le clavier Android</Button>
      <Button type="button" variant="outline" onClick={() => { (document.activeElement as HTMLElement | null)?.blur?.(); setPanel(null); }}><KeyboardOff /> Masquer le clavier</Button>
      <Button type="button" variant="ghost" onClick={() => { editor.commands.focus(); toast.info("Curseur réactivé à sa dernière position."); }}><TextCursor /> Revenir au curseur</Button>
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
          <div className="writer-dock-open-panel-body" data-testid="writer-dock-panel-scroll-region">
      {panel === "fit" && (
        <div className="writer-mobile-panel-content" aria-label="Ajuster à l’écran">
          <div className="writer-mobile-command-row">
            <Button type="button" variant="outline" onClick={() => { fitPaper(); setPanel(null); }}><Maximize /> Ajuster à l’écran</Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Réduire le zoom" title="Réduire le zoom" onClick={() => updateZoom(-10)}><ZoomOut /></Button>
            <strong className="writer-mobile-zoom-value">{Math.round(parseFloat(settings.zoom) || 100)}%</strong>
            <Button type="button" size="icon" variant="ghost" aria-label="Augmenter le zoom" title="Augmenter le zoom" onClick={() => updateZoom(10)}><ZoomIn /></Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Réinitialiser le zoom" title="Réinitialiser le zoom" onClick={() => setSettings(s => ({ ...s, zoom: "100%" }))}><RotateCcw /></Button>
          </div>
          <label className="writer-mobile-zoom-slider">Zoom
            <input type="range" min="20" max="400" step="5" value={Math.round(parseFloat(settings.zoom) || 100)} onChange={e => setSettings(s => ({ ...s, zoom: `${e.target.value}%` }))} />
          </label>
          <div className="writer-mobile-command-row">
            <Button type="button" size="sm" variant={settings.viewMode === "page" ? "secondary" : "ghost"} onClick={() => setSettings(s => ({ ...s, viewMode: "page" }))}><Monitor /> Page</Button>
            <Button type="button" size="sm" variant={settings.viewMode === "lecture" ? "secondary" : "ghost"} onClick={() => setSettings(s => ({ ...s, viewMode: "lecture" }))}><Smartphone /> Lecture mobile</Button>
          </div>
        </div>
      )}
      {panel === "text" && ribbon("Accueil")}
      {panel === "paragraph" && paragraphPanel}
      {panel === "image" && ribbon("Image")}
      {panel === "insert" && ribbon("Insérer")}
      {panel === "menu" && (
        <div className="writer-mobile-menu-panel">
          <div className="writer-mobile-menu-shortcuts">
            {([
              ["Accueil", "Accueil", Type], ["Insérer", "Insérer", ImagePlus], ["Fichier", "Fichier", File],
              ["Mise en page", "Mise en page", Columns2], ["Révision", "Révision", CheckSquare],
              ["Afficher", "Afficher", Eye], ["Tableau", "Tableau", TableIcon],
              ["Dessin", "Insérer", Paintbrush], ["Paramètres", "Afficher", SlidersHorizontal],
              ["Références", "Références", BookOpen],
            ] as const).map(([label, target, Icon]) => (
              <button type="button" key={label} className={menuTab === target ? "active" : ""} onClick={() => setMenuTab(target)}>
                <Icon aria-hidden="true" /><span>{label}</span>
              </button>
            ))}
          </div>
          {ribbon(menuTab)}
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
        <div className="writer-dock-scroll-lane" aria-label="Commandes principales, faire défiler horizontalement">
          <button type="button" aria-label="Ajuster à l’écran" title="Ajuster à l’écran" data-dock-panel="fit" className={panel === "fit" ? "active active-fit" : ""} aria-expanded={panel === "fit"} onClick={() => toggle("fit")}><WriterFitIcon /><span>Ajuster</span></button>
          <button type="button" data-dock-panel="text" className={panel === "text" ? "active active-text" : ""} aria-expanded={panel === "text"} onClick={() => toggle("text")}><WriterTextIcon /><span>Texte</span></button>
          <button type="button" data-dock-panel="paragraph" className={panel === "paragraph" ? "active active-paragraph" : ""} aria-expanded={panel === "paragraph"} onClick={() => toggle("paragraph")}><ParagraphToolbarIcon /><span>Paragraphe</span></button>
          <button type="button" data-dock-panel="image" className={panel === "image" ? "active active-image" : ""} aria-expanded={panel === "image"} onClick={() => toggle("image")}><WriterImageToolbarIcon /><span>Image</span></button>
          <button type="button" data-dock-panel="scan" className={panel === "scan" ? "active active-scan" : ""} aria-expanded={panel === "scan"} onClick={() => toggle("scan")}><ScanText /><span>Scanner</span></button>
          <button type="button" data-dock-panel="improve" className={panel === "improve" ? "active active-improve" : ""} aria-expanded={panel === "improve"} onClick={() => toggle("improve")}><Sparkles /><span>Améliorer</span></button>
        </div>
        <button type="button" data-dock-panel="insert" className={panel === "insert" ? "active active-insert writer-dock-fixed" : "writer-dock-fixed"} aria-expanded={panel === "insert"} onClick={() => toggle("insert")}><Plus /><span>Insérer</span></button>
        <button type="button" data-dock-panel="menu" className={panel === "menu" ? "active active-menu writer-dock-fixed" : "writer-dock-fixed"} aria-expanded={panel === "menu"} onClick={() => toggle("menu")}><img className="writer-dock-tools-icon" src="/outils-icon.png" alt="" aria-hidden="true" /><span>Menu</span></button>
        <button
          type="button"
          data-dock-panel="keyboard" className={panel === "keyboard" ? "active active-keyboard writer-dock-fixed" : "writer-dock-fixed"}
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
