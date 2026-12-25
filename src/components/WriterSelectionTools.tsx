import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  Copy, Scissors, ClipboardPaste, Bold, Italic, ListChecks,
  Type, Highlighter, Search, Languages, SpellCheck, X, Underline, Strikethrough,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, Undo2, Redo2, Trash2, History, Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { findTextMatches } from "@/lib/writer-commands";
import { assistantActions } from "@/lib/assistant-actions";
import "./WriterSelectionTools.css";

type Range = { from: number; to: number };
type Point = { left: number; top: number; bottom: number };

export function WriterSelectionTools({
  editor,
  keyboardOffset = 0,
  spellcheckEnabled = true,
  translate,
  improve,
  openHistory,
}: {
  editor: Editor | null;
  keyboardOffset?: number;
  spellcheckEnabled?: boolean;
  translate?: (language: string) => void;
  improve?: (action: string, request: string) => void;
  openHistory?: () => void;
}) {
  const [range, setRange] = useState<Range | null>(null);
  const [caretPoint, setCaretPoint] = useState<Point | null>(null);
  const [menuPoint, setMenuPoint] = useState<Point | null>(null);
  const [dragPoint, setDragPoint] = useState<{ x: number; y: number; text: string } | null>(null);
  const [formatOpen, setFormatOpen] = useState(false);
  const [measuredMenuHeight, setMeasuredMenuHeight] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const [spellcheckOn, setSpellcheckOn] = useState(spellcheckEnabled);
  const [translateLanguage, setTranslateLanguage] = useState("Anglais");
  const [improveTone, setImproveTone] = useState("professionnel");
  useEffect(() => { setSpellcheckOn(spellcheckEnabled); }, [spellcheckEnabled]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const previousCaretColor = dom.style.caretColor;
    dom.style.caretColor = "transparent";
    dom.classList.add("writer-custom-caret-active");
    return () => {
      dom.style.caretColor = previousCaretColor;
      dom.classList.remove("writer-custom-caret-active");
    };
  }, [editor]);
  const imageInput = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ edge: "from" | "to" | "caret"; pointerId: number; fixed?: number } | null>(null);

  const updateSelection = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const selection = editor.state.selection;
    // Une image sélectionnée est un objet, pas une plage de texte : ne jamais
    // ouvrir le menu Copier/Couper du texte sur une NodeSelection.
    if (selection instanceof NodeSelection) {
      setFormatOpen(false);
      setRange(null);
      setMenuPoint(null);
      setCaretPoint(null);
      setDragPoint(null);
      return;
    }
    if (selection.empty) {
      setFormatOpen(false);
      setRange(null);
      setMenuPoint(null);
      if (editor.isFocused) {
        try { const caret = editor.view.coordsAtPos(selection.from); setCaretPoint({ left: caret.left, top: caret.top, bottom: caret.bottom }); }
        catch { setCaretPoint(null); }
      } else setCaretPoint(null);
      return;
    }
    setCaretPoint(null);
    const next = { from: selection.from, to: selection.to };
    setRange(next);
    try {
      const start = editor.view.coordsAtPos(next.from);
      const end = editor.view.coordsAtPos(next.to);
      setMenuPoint({
        left: Math.max(8, Math.min(window.innerWidth - 8, (start.left + end.right) / 2)),
        top: Math.min(start.top, end.top),
        bottom: Math.max(start.bottom, end.bottom),
      });
    } catch {
      setMenuPoint(null);
    }
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    updateSelection();
    editor.on("selectionUpdate", updateSelection);
    editor.on("transaction", updateSelection);
    editor.on("focus", updateSelection);
    editor.on("blur", updateSelection);
    window.addEventListener("resize", updateSelection);
    window.addEventListener("scroll", updateSelection, true);
    return () => {
      editor.off("selectionUpdate", updateSelection);
      editor.off("transaction", updateSelection);
      editor.off("focus", updateSelection);
      editor.off("blur", updateSelection);
      window.removeEventListener("resize", updateSelection);
      window.removeEventListener("scroll", updateSelection, true);
    };
  }, [editor, updateSelection]);

  useEffect(() => {
    if (!range || !menuRef.current) return;
    const measure = () => {
      const height = menuRef.current?.getBoundingClientRect().height ?? 0;
      if (height > 0) setMeasuredMenuHeight(height);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [range, formatOpen]);

  const selectedText = () => {
    if (!editor || !range) return "";
    return editor.state.doc.textBetween(range.from, range.to, "\n");
  };

  const copy = async () => {
    if (!editor || !range) return;
    const doc = editor.state.doc;
    const value = doc.textBetween(range.from, range.to, "\n");
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Texte copié.");
    } catch {
      toast.error("Copie impossible : autorisez l’accès au presse-papiers.");
    }
  };

  const cut = async () => {
    if (!editor || !range) return;
    const doc = editor.state.doc;
    const value = doc.textBetween(range.from, range.to, "\n");
    try {
      await navigator.clipboard.writeText(value);
      const current = editor.state.selection;
      if (!editor.state.doc.eq(doc) || current.from !== range.from || current.to !== range.to) {
        toast.error("La sélection a changé : aucune suppression effectuée.");
        return;
      }
      editor.chain().focus().setTextSelection(range).deleteSelection().run();
      toast.success("Texte coupé.");
    } catch {
      toast.error("Coupe impossible. Le texte n’a pas été supprimé.");
    }
  };

  const paste = async () => {
    if (!editor) return;
    const initialDoc = editor.state.doc;
    const initial = editor.state.selection;
    try {
      const value = await navigator.clipboard.readText();
      if (!value) { toast.info("Le presse-papiers est vide."); return; }
      const current = editor.state.selection;
      if (!editor.state.doc.eq(initialDoc) || current.from !== initial.from || current.to !== initial.to) {
        toast.error("La position a changé : collage annulé.");
        return;
      }
      editor.chain().focus().insertContent(value).run();
      toast.success("Texte collé.");
    } catch {
      toast.error("Collage indisponible. Utilisez le clavier Android.");
    }
  };

  const selectAll = () => editor?.chain().focus().selectAll().run();
  const undo = () => editor?.chain().focus().undo().run();
  const redo = () => editor?.chain().focus().redo().run();
  const deleteSelection = () => editor?.chain().focus().deleteSelection().run();
  const toggleBold = () => editor?.chain().focus().toggleBold().run();
  const toggleItalic = () => editor?.chain().focus().toggleItalic().run();
  const toggleHighlight = () => editor?.chain().focus().toggleHighlight().run();
  const cycleParagraphAlignment = () => {
    if (!editor) return;
    const current = editor.getAttributes("paragraph")["textAlign"] as string | undefined;
    const order = ["left", "center", "right", "justify"] as const;
    const index = order.indexOf((current || "left") as typeof order[number]);
    editor.chain().focus().setTextAlign(order[(index + 1) % order.length]!).run();
  };


  const search = () => {
    if (!editor) return;
    const query = window.prompt("Rechercher dans le document :", selectedText());
    if (!query?.trim()) return;
    const matches = findTextMatches(editor, query.trim());
    if (!matches.length) { toast.info("Aucune occurrence trouvée."); return; }
    editor.chain().focus().setTextSelection({ from: matches[0]!.from, to: matches[0]!.to }).scrollIntoView().run();
    toast.success(`${matches.length} occurrence(s) trouvée(s).`);
  };
  const openGoogleSearch = () => {
    const query = selectedText().trim();
    if (!query) { toast.info("Sélectionnez d’abord un texte."); return; }
    window.open("https://www.google.com/search?q=" + encodeURIComponent(query), "_blank", "noopener,noreferrer");
  };

  const openGoogleTranslate = () => {
    const query = selectedText().trim();
    if (!query) { toast.info("Sélectionnez d’abord un texte."); return; }
    window.open("https://translate.google.com/?sl=auto&tl=fr&text=" + encodeURIComponent(query) + "&op=translate", "_blank", "noopener,noreferrer");
  };

  const runImprove = (id: string) => {
    if (!editor || !improve) { toast.info("L’amélioration intelligente n’est pas disponible."); return; }
    const sourceText = selectedText().trim();
    if (!sourceText) { toast.info("Sélectionnez d’abord le texte à améliorer."); return; }
    const request = id === "translate"
      ? `Traduis fidèlement en ${translateLanguage} le texte suivant. Conserve les paragraphes, le registre et les noms propres, sans commentaire :\n\n${sourceText}`
      : id === "tone"
        ? `Réécris le texte avec un ton ${improveTone}. Préserve le sens, les faits, les noms, les dates et les références :\n\n${sourceText}`
        : sourceText;
    improve(id, request);
  };

  const doTranslate = () => {
    if (!translate) { toast.info("La traduction n’est pas disponible pour le moment."); return; }
    const language = window.prompt("Langue de traduction (ex. anglais, français, lingala) :", "anglais");
    if (language?.trim()) translate(language.trim());
  };

  const toggleSpellcheck = () => {
    if (!editor) return;
    const next = !spellcheckOn;
    setSpellcheckOn(next);
    editor.view.dom.setAttribute("spellcheck", String(next));
    editor.commands.focus();
    toast.success(next ? "Vérification orthographique activée." : "Vérification orthographique désactivée.");
  };

  const beginDrag = (edge: "from" | "to" | "caret", event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!editor || (edge !== "caret" && !range)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (edge === "caret") {
      const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (hit) editor.chain().setTextSelection(hit.pos).run();
    }
    dragRef.current = { edge, pointerId: event.pointerId, ...(edge === "from" ? { fixed: range!.to } : edge === "to" ? { fixed: range!.from } : {}) };
  };

  const moveDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!editor || !dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!hit) return;
    if (dragRef.current.edge === "caret") {
      editor.chain().setTextSelection(hit.pos).run();
    } else {
      const fixed = dragRef.current.fixed;
      if (fixed === undefined) return;
      const from = dragRef.current.edge === "from" ? Math.min(hit.pos, fixed) : Math.min(fixed, hit.pos);
      const to = dragRef.current.edge === "from" ? Math.max(hit.pos, fixed) : Math.max(fixed, hit.pos);
      editor.chain().setTextSelection({ from, to }).run();
    }
    const excerpt = editor.state.doc.textBetween(Math.max(0, hit.pos - 9), Math.min(editor.state.doc.content.size, hit.pos + 9), " ");
    setDragPoint({ x: event.clientX, y: event.clientY, text: excerpt || "│" });
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragPoint(null);
    updateSelection();
  };

  const handleImage = (file?: File) => {
    if (!editor || !file) return;
    if (!file.type.startsWith("image/")) { toast.error("Choisissez une image."); return; }
    if (file.size > 8 * 1024 * 1024) { toast.error("Image trop volumineuse (8 Mo maximum)."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || "");
      if (src.startsWith("data:image/")) {
        editor.chain().focus().setImage({ src, alt: file.name }).run();
        toast.success("Image insérée.");
      }
    };
    reader.onerror = () => toast.error("Lecture de l’image impossible.");
    reader.readAsDataURL(file);
  };

  if (!editor) return null;
  const startPoint = range ? editor.view.coordsAtPos(range.from) : null;
  const endPoint = range ? editor.view.coordsAtPos(range.to) : null;
  const availableBottom = window.innerHeight - Math.max(0, keyboardOffset);
  // Le panneau s'ouvre toujours sous la sélection ; son contenu défile vers le bas.
  const menuTop = menuPoint ? Math.max(8, menuPoint.bottom + 8) : 8;
  const menuMaxHeight = Math.max(72, availableBottom - menuTop - 8);
  const menuWidth = Math.min(320, Math.max(0, window.innerWidth - 24));
  const paragraphAlignment = String(editor.getAttributes("paragraph")["textAlign"] || "left");
  const ParagraphIcon = paragraphAlignment === "center" ? AlignCenter : paragraphAlignment === "right" ? AlignRight : paragraphAlignment === "justify" ? AlignJustify : AlignLeft;
  const menuLeft = Math.max(8, (window.innerWidth - menuWidth) / 2);

  return typeof document === "undefined" ? null : createPortal((
    <>
      {!range && caretPoint && editor.isFocused && (
        <div className="writer-selection-handles" aria-label="Curseur de saisie précis">
          <button type="button" className="writer-selection-handle writer-selection-caret-handle" aria-label="Déplacer le curseur d’écriture"
            style={{ left: caretPoint.left, top: caretPoint.top }}
            onPointerDown={event => beginDrag("caret", event)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <span style={{ height: Math.max(18, caretPoint.bottom - caretPoint.top) }} />
          </button>
        </div>
      )}
      {range && startPoint && endPoint && (
        <div className="writer-selection-handles" aria-label="Poignées de sélection du texte">
          <button type="button" className="writer-selection-handle writer-selection-handle-start" aria-label="Déplacer le début de la sélection"
            style={{ left: startPoint.left, top: startPoint.bottom }}
            onPointerDown={event => beginDrag("from", event)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <span />
          </button>
          <button type="button" className="writer-selection-handle writer-selection-handle-end" aria-label="Déplacer la fin de la sélection"
            style={{ left: endPoint.right, top: endPoint.bottom }}
            onPointerDown={event => beginDrag("to", event)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <span />
          </button>
        </div>
      )}
      {dragPoint && (
        <div className="writer-selection-loupe" style={{ left: Math.max(8, Math.min(window.innerWidth - 128, dragPoint.x - 60)), top: Math.max(8, dragPoint.y - 88) }}>
          {dragPoint.text}
        </div>
      )}
      {range && menuPoint && (
        <div ref={menuRef} className="writer-selection-menu" data-layout="two-rows" role="toolbar" aria-label="Commandes du texte sélectionné"
          style={{ left: menuLeft, top: menuTop, maxHeight: menuMaxHeight }}>
          <div className="writer-selection-primary">
            <div className="writer-selection-quick-heading">Actions rapides</div>
            <div className="writer-selection-primary-line writer-selection-scroll-line" aria-label="Sélection, presse-papiers et actions rapides">
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => void copy()} aria-label="Copier"><Copy/><span>Copier</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => void cut()} aria-label="Couper"><Scissors/><span>Couper</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => void paste()} aria-label="Coller"><ClipboardPaste/><span>Coller</span></button>
              <button type="button" className="writer-selection-wide-label" onMouseDown={e => e.preventDefault()} onClick={selectAll} aria-label="Tout sélectionner"><ListChecks/><span>Tout sélectionner</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={undo} aria-label="Annuler"><Undo2/><span>Annuler</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={redo} aria-label="Rétablir"><Redo2/><span>Rétablir</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => openHistory?.()} aria-label="Historique" disabled={!openHistory}><History/><span>Historique</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={deleteSelection} aria-label="Effacer la sélection"><Trash2/><span>Effacer</span></button>
            </div>
            <div className="writer-selection-primary-line writer-selection-scroll-line" aria-label="Mise en forme et actions complémentaires">
              <button type="button" className={editor.isActive("bold") ? "is-active" : ""} onMouseDown={e => e.preventDefault()} onClick={toggleBold} aria-label="Gras" aria-pressed={editor.isActive("bold")}><Bold/><span>Gras</span></button>
              <button type="button" className={editor.isActive("italic") ? "is-active" : ""} onMouseDown={e => e.preventDefault()} onClick={toggleItalic} aria-label="Italique" aria-pressed={editor.isActive("italic")}><Italic/><span>Italique</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { cycleParagraphAlignment(); setFormatOpen(false); }} aria-label={"Paragraphe : " + paragraphAlignment} title={"Alignement : " + paragraphAlignment}><ParagraphIcon/><span>Paragraphe</span></button>
              <button type="button" className={formatOpen ? "is-active" : ""} onMouseDown={e => e.preventDefault()} onClick={() => setFormatOpen(value => !value)} aria-label="Format" aria-expanded={formatOpen}><Type/><span>Format</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={toggleHighlight}><Highlighter/><span>Surligner</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={search}><Search/><span>Recherche</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={doTranslate}><Languages/><span>Traduire</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={openGoogleSearch}><Search/><span>Google</span></button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={openGoogleTranslate}><Languages/><span>Google Trad.</span></button>
              <button type="button" className={spellcheckOn ? "is-active" : ""} onMouseDown={e => e.preventDefault()} onClick={toggleSpellcheck} aria-pressed={spellcheckOn}><SpellCheck/><span>Orthographe</span></button>
            </div>
          </div>
          <section className="writer-selection-ai" aria-label="Amélioration intelligente">
            <div className="writer-selection-ai-heading"><Sparkles aria-hidden="true"/><span>Amélioration intelligente</span></div>
            <div className="writer-selection-ai-settings">
              <label>Traduire vers
                <select aria-label="Traduire vers" value={translateLanguage} onChange={event => setTranslateLanguage(event.target.value)}>
                  {["Anglais", "Français", "Lingala", "Swahili", "Espagnol", "Portugais", "Allemand", "Arabe"].map(language => <option key={language} value={language}>{language}</option>)}
                </select>
              </label>
              <label>Ton
                <select aria-label="Ton" value={improveTone} onChange={event => setImproveTone(event.target.value)}>
                  {["professionnel", "académique", "administratif", "amical", "persuasif"].map(tone => <option key={tone} value={tone}>{tone.charAt(0).toUpperCase() + tone.slice(1)}</option>)}
                </select>
              </label>
            </div>
            <div className="writer-selection-ai-grid">
              {assistantActions.filter(([id]) => id !== "continue").map(([id, label]) => (
                <button key={id} type="button" disabled={!improve} onMouseDown={event => event.preventDefault()} onClick={() => runImprove(id)} aria-label={label}>
                  <Sparkles aria-hidden="true"/><span>{label}</span>
                </button>
              ))}
            </div>
          </section>
          {formatOpen && (
            <div className="writer-selection-format">
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline/> Souligner</button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough/> Barré</button>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={toggleHighlight}><Highlighter/> Surligner</button>
              <button type="button" onClick={() => setFormatOpen(false)} aria-label="Fermer le format"><X/></button>
            </div>
          )}
        </div>
      )}
      <input ref={imageInput} className="writer-selection-file" type="file" accept="image/*" onChange={event => { handleImage(event.target.files?.[0]); event.currentTarget.value = ""; }} />
    </>
  ), document.body);
}
