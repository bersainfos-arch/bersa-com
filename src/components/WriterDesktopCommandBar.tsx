import { useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { Menu, Redo2, Undo2, Save, FilePlus, FolderOpen, Pencil, Share2, FileDown, History, Printer, Info, X, ZoomIn, ZoomOut, Trash2 } from "lucide-react";
import { BackGlyph } from "@/components/BackGlyph";

export type WriterOpenDraft = {
  id: string;
  title: string;
  updatedAt: string;
  wordCount: number;
  previewText?: string;
};

type Props = {
  editor: Editor | null;
  zoom: string;
  onZoomChange: (value: number) => void;
  onBack: () => void;
  drafts: WriterOpenDraft[];
  draftsLoading?: boolean;
  onRefreshDrafts: () => void;
  onOpenDraft: (id: string) => void;
  onSave: () => void;
  onSaveAs: () => void;
  onNew: () => void;
  onOpenFile: () => void;
  onRename: () => void;
  onShare: () => void;
  onShareLink: () => void;
  onDelete: () => void;
  onExportPdf: () => void;
  onVersions: () => void;
  onProperties: () => void;
};

export function WriterDesktopCommandBar(props: Props) {
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const zoomValue = Math.round(Number.parseFloat(props.zoom) || 100);
  const closePanels = () => { setDraftsOpen(false); setFileMenuOpen(false); };
  const menuAction = (label: string, Icon: typeof Save, action: () => void) => (
    <button type="button" key={label} onClick={() => { closePanels(); action(); }} className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100">
      <Icon className="h-4 w-4 shrink-0 text-slate-600" />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="writer-desktop-command-bar no-print sticky top-0 z-[60] mx-auto flex h-7 w-full max-w-[1120px] shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-[#f2f3f5] px-1 shadow-[0_1px_2px_rgba(15,23,42,0.06)]" aria-label="Commandes rapides du document">
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <button type="button" aria-label="Retour" title="Retour" onClick={props.onBack} className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-700 hover:bg-slate-200">
          <BackGlyph className="h-4 w-4" />
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label="Annuler" title="Annuler" disabled={!props.editor?.can().undo()} onClick={() => props.editor?.chain().focus().undo().run()} className="flex h-7 w-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200 disabled:opacity-35">
            <Undo2 className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Rétablir" title="Rétablir" disabled={!props.editor?.can().redo()} onClick={() => props.editor?.chain().focus().redo().run()} className="flex h-7 w-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200 disabled:opacity-35">
            <Redo2 className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative shrink-0">
        <button type="button" aria-label="Documents ouverts" title="Documents ouverts" aria-expanded={draftsOpen} onClick={() => { setDraftsOpen(value => !value); setFileMenuOpen(false); if (!draftsOpen) props.onRefreshDrafts(); }} className="flex h-7 min-w-9 items-center justify-center rounded-sm border border-slate-300 bg-white px-1.5 text-xs font-semibold tabular-nums text-slate-800 shadow-sm hover:bg-slate-50">
          {props.drafts.length}
        </button>
        {draftsOpen && (
          <div className="absolute left-1/2 top-7 z-[90] flex max-h-[min(68dvh,34rem)] w-[min(25rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#f5f6f8] p-3 text-slate-900 shadow-2xl">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
              <strong className="text-sm">Documents ouverts ({props.drafts.length})</strong>
              <button type="button" aria-label="Fermer" onClick={() => setDraftsOpen(false)} className="rounded p-1 hover:bg-slate-200"><X className="h-4 w-4" /></button>
            </div>
            <div className="mb-3 flex shrink-0 items-center gap-2 rounded-lg bg-white px-2 py-1.5">
              <ZoomOut className="h-4 w-4 text-slate-500" />
              <input aria-label="Niveau de zoom" type="range" min="20" max="400" step="5" value={zoomValue} onChange={event => props.onZoomChange(Number(event.target.value))} className="min-w-0 flex-1 accent-blue-600" />
              <ZoomIn className="h-4 w-4 text-slate-500" />
              <span className="w-10 text-right text-xs tabular-nums">{zoomValue}%</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {props.draftsLoading ? <p className="py-6 text-center text-xs text-slate-500">Chargement des documents…</p> : props.drafts.length ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {props.drafts.map(draft => (
                    <button type="button" key={draft.id} onClick={() => { setDraftsOpen(false); props.onOpenDraft(draft.id); }} className="group min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                      <span className="mb-2 flex h-28 w-full flex-col overflow-hidden rounded-md border border-slate-100 bg-white p-2 text-[8px] leading-[1.35] text-slate-500 shadow-inner">
                        <span className="mb-1 block truncate border-b border-slate-100 pb-1 text-[9px] font-bold text-slate-800">{draft.title}</span>
                        <span className="line-clamp-6 break-words">{draft.previewText || "Aperçu du document"}</span>
                        <span className="mt-auto flex flex-col gap-1 pt-1 opacity-60"><span className="h-px w-full bg-slate-200" /><span className="h-px w-4/5 bg-slate-200" /><span className="h-px w-3/5 bg-slate-200" /></span>
                      </span>
                      <span className="block w-full truncate text-xs font-semibold text-slate-800">{draft.title}</span>
                      <span className="mt-1 block text-[10px] text-slate-500">{draft.wordCount} mots</span>
                      <span className="mt-0.5 block text-[9px] text-slate-400">{Number.isNaN(new Date(draft.updatedAt).getTime()) ? "Date inconnue" : new Date(draft.updatedAt).toLocaleDateString("fr-FR")}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="py-6 text-center text-xs text-slate-500">Aucun document enregistré dans votre espace.</p>}
            </div>
          </div>
        )}
      </div>

      <button type="button" onClick={props.onSave} className="flex h-7 items-center justify-center rounded bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
        Enregistrer
      </button>

      <div className="relative ml-auto shrink-0">
        <button type="button" aria-label="Menu Fichier" title="Menu Fichier" aria-expanded={fileMenuOpen} onClick={() => { setFileMenuOpen(value => !value); setDraftsOpen(false); }} className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-200">
          <Menu className="h-[18px] w-[18px]" />
        </button>
        {fileMenuOpen && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-[100] bg-slate-950/20" role="presentation" onClick={() => setFileMenuOpen(false)}>
            <aside role="dialog" aria-modal="true" aria-label="Menu Fichier" className="absolute right-2 top-2 flex max-h-[min(58dvh,28rem)] w-[min(17rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl" onClick={event => event.stopPropagation()}>
              <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-3">
                <strong className="text-sm font-semibold text-slate-900">Fichier</strong>
                <button type="button" aria-label="Fermer le menu Fichier" onClick={() => setFileMenuOpen(false)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"><X className="h-4 w-4" /></button>
              </div>
              <div className="min-h-0 overflow-y-auto overscroll-contain p-2">
                {menuAction("Enregistrer", Save, props.onSave)}
                {menuAction("Nouveau document", FilePlus, props.onNew)}
                {menuAction("Ouvrir un fichier", FolderOpen, props.onOpenFile)}
                {menuAction("Renommer", Pencil, props.onRename)}
                {menuAction("Enregistrer sous…", Save, props.onSaveAs)}
                {menuAction("Exporter en PDF", FileDown, props.onExportPdf)}
                {menuAction("Partager", Share2, props.onShare)}
                {menuAction("Partager par lien", Share2, props.onShareLink)}
                {menuAction("Envoyer à (Email / WhatsApp)", Share2, props.onShare)}
                {menuAction("Supprimer", Trash2, props.onDelete)}
                {menuAction("Historique des versions", History, props.onVersions)}
                {menuAction("Propriétés", Info, props.onProperties)}
                {menuAction("Imprimer", Printer, () => window.print())}
              </div>
            </aside>
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}
