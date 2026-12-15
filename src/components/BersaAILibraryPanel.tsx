import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BarChart3 } from "lucide-react";
import { BersaAIDataAnalysisPanel } from "@/components/BersaAIDataAnalysisPanel";
import { Textarea } from "@/components/ui/textarea";
import { Upload, X, RefreshCw, Trash2 } from "lucide-react";
import type { KnowledgeItem } from "../../bersa-ai/src/local-knowledge";

interface Props {
  items: KnowledgeItem[];
  busy: boolean;
  error: string;
  title: string;
  text: string;
  onTitleChange: (value: string) => void;
  onTextChange: (value: string) => void;
  onSave: () => void;
  onImport: (file?: File) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function BersaAILibraryPanel(props: Props) {
  const [analysisItemId, setAnalysisItemId] = useState("");
  const analysisItem = props.items.find((item) => item.id === analysisItemId);

  return (
    <section className="shrink-0 border-b bg-muted/30 p-3">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div><h2 className="text-sm font-semibold">Mémoire et documents locaux</h2><p className="text-[11px] text-muted-foreground">Privés à cet appareil et séparés par compte. Les extraits pertinents enrichissent les réponses.</p></div>
          <Button size="icon" variant="ghost" onClick={props.onClose} aria-label="Fermer la bibliothèque"><X className="size-4" /></Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <div className="grid gap-2">
            <input value={props.title} onChange={(event) => props.onTitleChange(event.target.value)} placeholder="Titre de votre note ou mémoire" className="h-9 rounded-md border bg-background px-3 text-sm" />
            <Textarea value={props.text} onChange={(event) => props.onTextChange(event.target.value)} placeholder="Ajoutez une information ou un élément à retenir…" rows={2} />
          </div>
          <div className="flex flex-col gap-2">
            <Button size="sm" onClick={props.onSave} disabled={props.busy || !props.title.trim() || !props.text.trim()}>Enregistrer la note</Button>
            <label className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
              {props.busy ? <RefreshCw className="size-4 animate-spin" /> : <Upload className="size-4" />} Importer un fichier
              <input type="file" className="sr-only" accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.json,.xml,.html,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff" disabled={props.busy} onChange={(event) => { props.onImport(event.target.files?.[0]); event.currentTarget.value = ""; }} />
            </label>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground">PDF, DOCX, Excel XLSX (30 feuilles, 10 000 lignes et 200 colonnes maximum par feuille), TXT, Markdown, CSV, JSON et images · 15 Mo maximum. Le premier chargement du lecteur Excel nécessite Internet. OCR local des PDF scannés (8 pages) et images ; téléchargement initial des langues requis.</p>
        {props.error && <p role="alert" className="text-xs text-destructive">{props.error}</p>}
        {analysisItem && <BersaAIDataAnalysisPanel item={analysisItem} onClose={() => setAnalysisItemId("")} />}
        {props.items.length ? <div className="max-h-36 space-y-1 overflow-y-auto">{props.items.map((item) => <div key={item.id} className="flex items-center gap-2 rounded-lg border bg-background px-2 py-1.5 text-xs"><span className="min-w-0 flex-1 truncate"><strong>{item.kind === "memory" ? "Note" : item.kind === "source" ? "Source Web" : "Document"} :</strong> {item.title}</span>{item.kind === "document" && /\.(csv|json|xlsx)$/i.test(item.title) && <button onClick={() => setAnalysisItemId(item.id)} className="rounded p-1 text-muted-foreground hover:bg-accent" aria-label={"Analyser " + item.title}><BarChart3 className="size-3.5" /></button>}<button onClick={() => props.onDelete(item.id)} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" aria-label={"Supprimer " + item.title}><Trash2 className="size-3.5" /></button></div>)}</div> : <p className="text-xs text-muted-foreground">Votre bibliothèque est vide.</p>}
      </div>
    </section>
  );
}
