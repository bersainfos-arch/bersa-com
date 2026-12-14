import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { loadLocalBersaEngine, checkLocalEngineCapability } from "../../bersa-ai/src/browser-engine";
import {
  createDraftCheckpoint,
  draftRemainingLocalDocument,
  generateLocalPlan,
  getWritingProgress,
  type WritingRequest,
} from "../../bersa-ai/src/writing/workflow";
import type { DraftCheckpoint } from "../../bersa-ai/src/writing/checkpoint";
import type { PlanSection } from "../../bersa-ai/src/writing/plan";
import type { BersaDocumentKind } from "../../bersa-ai/src/writing/document-blueprints";
import { ArrowLeft, BookOpen, BrainCircuit, CheckCircle2, Copy, Download, LoaderCircle, Pause, Play, RotateCcw } from "lucide-react";

export const Route = createFileRoute("/bersa-ai-redaction")({
  head: () => ({ meta: [
    { title: "Atelier de rédaction local — BERSA AI" },
    { name: "description", content: "Rédaction structurée et autonome sur votre appareil." },
  ] }),
  component: BersaAIWritingPage,
});

type SavedWriting = { request: WritingRequest; plan: PlanSection[]; checkpoint: DraftCheckpoint | null };

const STORAGE_PREFIX = "bersa-ai-writing-v1";
const DOCUMENT_TYPES: Array<{ value: BersaDocumentKind; label: string }> = [
  { value: "dissertation", label: "Dissertation" },
  { value: "memoire", label: "Mémoire" },
  { value: "these", label: "Thèse" },
  { value: "article", label: "Article scientifique" },
  { value: "rapport", label: "Rapport" },
  { value: "ebook", label: "Ebook / Livre" },
  { value: "protocol", label: "Protocole de recherche" },
  { value: "case-study", label: "Étude de cas" },
  { value: "professional-study", label: "Étude professionnelle" },
];

function BersaAIWritingPage() {
  const { user } = useAuth();
  const storageKey = `${STORAGE_PREFIX}-${user?.id ?? "guest"}`;
  const [loaded, setLoaded] = useState(false);
  const [request, setRequest] = useState<WritingRequest>({
    subject: "",
    kind: "memoire",
    targetWords: 5000,
    userRequirements: [],
    sourceNotes: [],
  });
  const [plan, setPlan] = useState<PlanSection[]>([]);
  const [checkpoint, setCheckpoint] = useState<DraftCheckpoint | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineLoading, setEngineLoading] = useState(false);
  const [engineProgress, setEngineProgress] = useState(0);
  const [engineMessage, setEngineMessage] = useState("Le modèle local doit être activé.");
  const [engineError, setEngineError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"idle" | "plan" | "draft">("idle");
  const [currentSection, setCurrentSection] = useState("");
  const [liveDraft, setLiveDraft] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const data = JSON.parse(saved) as SavedWriting;
        if (data?.request && Array.isArray(data.plan)) {
          setRequest(data.request);
          setPlan(data.plan);
          setCheckpoint(data.checkpoint ?? null);
        }
      }
    } catch {
      localStorage.removeItem(storageKey);
    }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    const data: SavedWriting = { request, plan, checkpoint };
    localStorage.setItem(storageKey, JSON.stringify(data));
  }, [loaded, storageKey, request, plan, checkpoint]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const progress = checkpoint ? getWritingProgress(checkpoint) : null;

  async function activateEngine() {
    if (engineReady || engineLoading) return;
    setEngineLoading(true);
    setEngineError("");
    const capability = checkLocalEngineCapability();
    if (!capability.supported) {
      setEngineError(capability.reason || "Cet appareil ne prend pas en charge WebGPU.");
      setEngineLoading(false);
      return;
    }
    try {
      await loadLocalBersaEngine(({ progress, text }) => {
        setEngineProgress(progress);
        setEngineMessage(text);
      });
      setEngineReady(true);
      setEngineProgress(100);
      setEngineMessage("Modèle local prêt sur cet appareil.");
    } catch (cause) {
      setEngineError(cause instanceof Error ? cause.message : "Échec du chargement du modèle.");
    } finally {
      setEngineLoading(false);
    }
  }

  async function createPlan() {
    if (!engineReady || !request.subject.trim() || busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setStage("plan");
    setError("");
    setPlan([]);
    setCheckpoint(null);
    try {
      const generated = await generateLocalPlan(request, controller.signal);
      setPlan(generated);
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(cause instanceof Error ? cause.message : "Impossible de générer le plan.");
      }
    } finally {
      setBusy(false);
      setStage("idle");
      abortRef.current = null;
    }
  }

  function approvePlan() {
    if (!plan.length || checkpoint) return;
    try {
      const next = createDraftCheckpoint(`bersa-${Date.now()}`, plan, request.targetWords);
      setCheckpoint(next);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le plan ne peut pas être validé.");
    }
  }

  async function startDrafting() {
    if (!checkpoint || !engineReady || busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setStage("draft");
    setError("");
    setLiveDraft("");
    try {
      const finalCheckpoint = await draftRemainingLocalDocument(checkpoint, request, {
        signal: controller.signal,
        onSectionStart: (section) => {
          setCurrentSection(section.title);
          setLiveDraft("");
        },
        onChunk: (_section, text) => setLiveDraft(text),
        onCheckpoint: (next) => {
          setCheckpoint(next);
          setLiveDraft("");
        },
      });
      setCheckpoint(finalCheckpoint);
      setCurrentSection("");
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(cause instanceof Error ? cause.message : "La rédaction a été interrompue.");
      }
    } finally {
      setBusy(false);
      setStage("idle");
      abortRef.current = null;
    }
  }

  async function copyDocument() {
    if (!progress?.text) return;
    try { await navigator.clipboard.writeText(progress.text); }
    catch { setError("La copie n'est pas autorisée par ce navigateur."); }
  }

  function downloadDocument() {
    if (!progress?.text) return;
    const blob = new Blob([progress.text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "document-bersa-ai.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function resetDocument() {
    if (busy) return;
    setPlan([]);
    setCheckpoint(null);
    setCurrentSection("");
    setLiveDraft("");
    setError("");
  }

  return (
    <AppShell minimal>
      <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-5xl flex-col gap-4 px-3 py-4 sm:px-6 sm:py-6">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/bersa-ai" className="grid size-9 shrink-0 place-items-center rounded-xl border hover:bg-muted" aria-label="Retour à BERSA AI"><ArrowLeft className="size-4" /></Link>
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#102c68] text-amber-300"><BookOpen className="size-5" /></div>
            <div className="min-w-0"><h1 className="truncate text-lg font-bold">Atelier de rédaction</h1><p className="text-xs text-muted-foreground">Moteur local indépendant · BERSA AI</p></div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void activateEngine()} disabled={engineReady || engineLoading} className="shrink-0 gap-2">
            {engineLoading ? <LoaderCircle className="size-4 animate-spin" /> : <BrainCircuit className="size-4" />}
            {engineReady ? "Moteur prêt" : engineLoading ? `${engineProgress}%` : "Activer"}
          </Button>
        </header>

        {!engineReady && (
          <section className="rounded-xl border bg-card p-4">
            <p className="text-sm font-semibold">{engineMessage}</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${engineProgress}%` }} /></div>
            <p className="mt-2 text-xs text-muted-foreground">Le modèle fonctionne sur l'appareil, sans clé API Gemini ou Groq. Le premier téléchargement nécessite une connexion Internet et un navigateur compatible WebGPU.</p>
            {engineError && <p className="mt-2 text-sm text-destructive">{engineError}</p>}
          </section>
        )}

        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="mb-4"><h2 className="font-semibold">1. Définir le document</h2><p className="text-xs text-muted-foreground">Indiquez le sujet, le type et le volume souhaité.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm sm:col-span-2">Sujet du document
              <Textarea value={request.subject} onChange={(event) => setRequest((old) => ({ ...old, subject: event.target.value }))} placeholder="Décrivez précisément le sujet à traiter…" rows={3} disabled={busy || !!checkpoint} />
            </label>
            <label className="grid gap-1 text-sm">Type de document
              <select value={request.kind} onChange={(event) => setRequest((old) => ({ ...old, kind: event.target.value as BersaDocumentKind }))} disabled={busy || !!checkpoint} className="h-10 rounded-md border bg-background px-3">
                {DOCUMENT_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Nombre de mots souhaité
              <input type="number" min={300} max={50000} step={100} value={request.targetWords} onChange={(event) => setRequest((old) => ({ ...old, targetWords: Math.max(300, Math.min(50000, Number(event.target.value) || 300)) }))} disabled={busy || !!checkpoint} className="h-10 rounded-md border bg-background px-3" />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => void createPlan()} disabled={!engineReady || busy || !request.subject.trim() || !!checkpoint} className="gap-2">
              {stage === "plan" ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}
              {stage === "plan" ? "Génération du plan…" : "Générer le plan"}
            </Button>
            {busy && <Button variant="destructive" onClick={() => abortRef.current?.abort()} className="gap-2"><Pause className="size-4" /> Arrêter</Button>}
          </div>
        </section>

        {plan.length > 0 && (
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-semibold">2. Plan proposé</h2><p className="text-xs text-muted-foreground">Vérifiez le plan avant de le valider.</p></div>{checkpoint && <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700"><CheckCircle2 className="size-4" /> Plan validé</span>}</div>
            <ol className="space-y-2">
              {plan.map((section) => <li key={section.id} style={{ paddingLeft: `${Math.max(0, section.level - 1) * 16}px` }} className="flex gap-2 text-sm"><span className="text-muted-foreground">{section.order + 1}.</span><span>{section.title}</span></li>)}
            </ol>
            {!checkpoint && <Button className="mt-4" onClick={approvePlan}>Valider ce plan</Button>}
          </section>
        )}

        {checkpoint && progress && (
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="font-semibold">3. Rédaction séquentielle</h2><p className="text-xs text-muted-foreground">Le moteur suit le plan validé et sauvegarde chaque rubrique terminée.</p></div>
              <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => void copyDocument()} disabled={!progress.text}><Copy className="mr-1 size-4" /> Copier</Button><Button variant="outline" size="sm" onClick={downloadDocument} disabled={!progress.text}><Download className="mr-1 size-4" /> TXT</Button></div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.completedSections}/{progress.totalSections}</p><p className="text-[11px] text-muted-foreground">Rubriques</p></div>
              <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.totalWords.toLocaleString("fr-FR")}</p><p className="text-[11px] text-muted-foreground">Mots rédigés</p></div>
              <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.completion}%</p><p className="text-[11px] text-muted-foreground">Avancement</p></div>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.completion}%` }} /></div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => void startDrafting()} disabled={!engineReady || busy || progress.remainingSections === 0} className="gap-2">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}{busy ? "Rédaction en cours…" : progress.remainingSections ? "Continuer la rédaction" : "Document terminé"}</Button>
              <Button variant="outline" onClick={resetDocument} disabled={busy} className="gap-2"><RotateCcw className="size-4" /> Nouveau document</Button>
            </div>
            {currentSection && <p className="mt-3 text-sm font-medium">Rubrique en cours : {currentSection}</p>}
            {liveDraft && <div className="mt-3 max-h-72 overflow-auto rounded-lg border bg-background p-3 text-sm leading-7 whitespace-pre-wrap">{liveDraft}</div>}
            {progress.text && <div className="mt-4 border-t pt-4"><h3 className="mb-2 text-sm font-semibold">Document sauvegardé</h3><div className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg bg-background p-3 text-sm leading-7">{progress.text}</div></div>}
          </section>
        )}

        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <p className="pb-3 text-center text-[11px] text-muted-foreground">Les données de rédaction sont conservées localement dans ce navigateur et séparées par compte. Les réponses dépendent des capacités et des limites du modèle chargé.</p>
      </div>
    </AppShell>
  );
}
