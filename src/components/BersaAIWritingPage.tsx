import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  createDraftCheckpoint, draftRemainingHostedDocument, generateHostedPlan,
  getWritingProgress, type WritingRequest,
} from "../../bersa-ai/src/writing/workflow";
import { MAX_DOCUMENT_WORDS, estimateDocumentPages } from "../../bersa-ai/src/writing/long-document";
import type { DraftCheckpoint } from "../../bersa-ai/src/writing/checkpoint";
import type { PlanSection } from "../../bersa-ai/src/writing/plan";
import type { BersaDocumentKind } from "../../bersa-ai/src/writing/document-blueprints";
import { ArrowLeft, BookOpen, CheckCircle2, Copy, Download, LoaderCircle, Pause, Play, RotateCcw } from "lucide-react";

type SavedWriting = { request: WritingRequest; plan: PlanSection[]; checkpoint: DraftCheckpoint | null };
const STORAGE_PREFIX = "bersa-ai-writing-v1";
const DOCUMENT_TYPES: Array<{ value: BersaDocumentKind; label: string }> = [
  { value: "dissertation", label: "Dissertation" }, { value: "memoire", label: "Mémoire" },
  { value: "these", label: "Thèse" }, { value: "article", label: "Article scientifique" },
  { value: "rapport", label: "Rapport" }, { value: "ebook", label: "Ebook / Livre" },
  { value: "protocol", label: "Protocole de recherche" }, { value: "case-study", label: "Étude de cas" },
  { value: "professional-study", label: "Étude professionnelle" },
];

export function BersaAIWritingPage({ onBack }: { onBack: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const backupInputRef = useRef<HTMLInputElement>(null);
  const storageKey = `${STORAGE_PREFIX}-${user?.id ?? "guest"}`;
  const [loaded, setLoaded] = useState(false);
  const [request, setRequest] = useState<WritingRequest>({
    subject: "", kind: "memoire", targetWords: 5000, userRequirements: [], sourceNotes: [],
  });
  const [plan, setPlan] = useState<PlanSection[]>([]);
  const [checkpoint, setCheckpoint] = useState<DraftCheckpoint | null>(null);
  const [engineStatus, setEngineStatus] = useState<"checking" | "ready" | "unavailable">("checking");
  const [healthRefresh, setHealthRefresh] = useState(0);
  const engineReady = engineStatus === "ready";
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
          setRequest({ ...data.request, targetWords: Math.min(MAX_DOCUMENT_WORDS, Math.max(300, data.request.targetWords || 5000)) });
          setPlan(data.plan); setCheckpoint(data.checkpoint ?? null);
        }
      }
    } catch { localStorage.removeItem(storageKey); }
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!loaded) return;
    const data: SavedWriting = { request, plan, checkpoint };
    try { localStorage.setItem(storageKey, JSON.stringify(data)); }
    catch { setError("Le stockage local est saturé. Téléchargez une copie du document avant de poursuivre."); }
  }, [loaded, storageKey, request, plan, checkpoint]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const check = async () => {
      if (active) setEngineStatus("checking");
      try {
        const response = await fetch("/api/bersa-ai/health", {
          method: "GET",
          headers: { accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json() as { status?: string; inference?: string };
        if (active) setEngineStatus(response.ok && payload.status === "ready" && payload.inference === "self-hosted" ? "ready" : "unavailable");
      } catch {
        if (active && !controller.signal.aborted) setEngineStatus("unavailable");
      }
    };
    void check();
    const interval = window.setInterval(() => { void check(); }, 30_000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [healthRefresh]);

  useEffect(() => () => abortRef.current?.abort(), []);
  const progress = checkpoint ? getWritingProgress(checkpoint) : null;
  const estimatedPages = estimateDocumentPages(request.targetWords);

  async function createPlan() {
    if (!engineReady || !request.subject.trim() || busy) return;
    const controller = new AbortController(); abortRef.current = controller;
    setBusy(true); setStage("plan"); setError(""); setPlan([]); setCheckpoint(null);
    try { setPlan(await generateHostedPlan(request, controller.signal)); }
    catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError"))
        setError(cause instanceof Error ? cause.message : "Impossible de générer le plan.");
    } finally { setBusy(false); setStage("idle"); abortRef.current = null; }
  }

  function approvePlan() {
    if (!plan.length || checkpoint) return;
    try { setCheckpoint(createDraftCheckpoint(`bersa-${Date.now()}`, plan, request.targetWords)); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Le plan ne peut pas être validé."); }
  }

  async function startDrafting() {
    if (!checkpoint || !engineReady || busy) return;
    const controller = new AbortController(); abortRef.current = controller;
    setBusy(true); setStage("draft"); setError(""); setLiveDraft("");
    try {
      const finalCheckpoint = await draftRemainingHostedDocument(checkpoint, request, {
        signal: controller.signal,
        onSectionStart: (section) => { setCurrentSection(section.title); setLiveDraft(""); },
        onChunk: (_section, text) => setLiveDraft(text),
        onPartialCheckpoint: setCheckpoint,
        onCheckpoint: (next) => { setCheckpoint(next); setLiveDraft(""); },
      });
      setCheckpoint(finalCheckpoint); setCurrentSection("");
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError"))
        setError(cause instanceof Error ? cause.message : "La rédaction a été interrompue.");
    } finally { setBusy(false); setStage("idle"); abortRef.current = null; }
  }

  async function copyDocument() {
    if (!progress?.text) return;
    try { await navigator.clipboard.writeText(progress.text); }
    catch { setError("La copie n'est pas autorisée par ce navigateur."); }
  }
  function downloadDocument() {
    if (!progress?.text) return;
    const blob = new Blob([progress.text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "document-bersa-ai.txt"; anchor.click(); URL.revokeObjectURL(url);
  }
  function resetDocument() {
    if (busy) return;
    setPlan([]); setCheckpoint(null); setCurrentSection(""); setLiveDraft(""); setError("");
  }

  function transferToWordEditor() {
    if (!progress?.text?.trim()) return;
    const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const html = progress.text.split(/\r?\n/).map((line) => {
      const value = line.trim();
      if (!value) return "<p></p>";
      const heading = value.match(/^#{1,3}\s+(.+)$/);
      if (heading) {
        const level = Math.min(3, value.match(/^#+/)?.[0].length ?? 2);
        return "<h" + level + ">" + escapeHtml(heading[1] ?? "") + "</h" + level + ">";
      }
      return "<p>" + escapeHtml(value) + "</p>";
    }).join("");
    try {
      sessionStorage.setItem("bersa-document-title", request.subject.trim().slice(0, 120) || "Document BERSA AI");
      sessionStorage.setItem("bersa-document-html", html);
      sessionStorage.setItem("bersa-document-origin", "bersa_ai_long_writing");
      navigate({ to: "/redaction" });
    } catch {
      setError("Impossible de transmettre le document à l’atelier. Téléchargez d’abord une sauvegarde JSON.");
    }
  }

  function downloadBackup() {
    const data: SavedWriting = { request, plan, checkpoint };
    const blob = new Blob([JSON.stringify(data)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "sauvegarde-document-bersa.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function restoreBackup(file?: File) {
    if (!file || busy) return;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error("La sauvegarde dépasse la limite de 20 Mo.");
      const data = JSON.parse(await file.text()) as SavedWriting;
      if (!data || typeof data.request?.subject !== "string" || !Array.isArray(data.plan)
        || (data.checkpoint !== null && typeof data.checkpoint !== "object")) {
        throw new Error("Ce fichier n’est pas une sauvegarde BERSA valide.");
      }
      setRequest({ ...data.request, targetWords: Math.min(MAX_DOCUMENT_WORDS, Math.max(300, Number(data.request.targetWords) || 5000)) });
      setPlan(data.plan);
      setCheckpoint(data.checkpoint);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Restauration impossible.");
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = "";
    }
  }

  return (
    <AppShell minimal>
      <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-5xl flex-col gap-4 px-3 py-4 sm:px-6 sm:py-6">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={onBack} className="grid size-9 shrink-0 place-items-center rounded-xl border hover:bg-muted" aria-label="Retour à BERSA AI"><ArrowLeft className="size-4" /></button>
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#102c68] text-amber-300"><BookOpen className="size-5" /></div>
            <div className="min-w-0"><h1 className="truncate text-lg font-bold">Atelier de rédaction</h1><p className="text-xs text-muted-foreground">Rédaction longue et progressive · BERSA AI</p></div>
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm" role="status" aria-live="polite">
          <p className={engineReady ? "text-green-700" : "text-muted-foreground"}>
            {engineStatus === "checking" ? "Vérification du moteur privé BERSA…" : engineReady ? "Moteur privé BERSA opérationnel." : "Le moteur privé de génération BERSA n’est pas encore raccordé ou disponible."}
          </p>
          {!engineReady && <Button type="button" size="sm" variant="outline" onClick={() => setHealthRefresh((value) => value + 1)} disabled={engineStatus === "checking"}>Vérifier à nouveau</Button>}
        </div>
        <input ref={backupInputRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void restoreBackup(event.target.files?.[0])} />
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="mb-4"><h2 className="font-semibold">1. Définir le document</h2><p className="text-xs text-muted-foreground">Définissez le sujet, le type et le volume total, même pour un ouvrage de plusieurs centaines de pages.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm sm:col-span-2">Sujet du document
              <Textarea value={request.subject} onChange={(event) => setRequest((old) => ({ ...old, subject: event.target.value }))} placeholder="Décrivez précisément le sujet à traiter…" rows={3} disabled={busy || plan.length > 0 || !!checkpoint} />
            </label>
            <label className="grid gap-1 text-sm">Type de document
              <select value={request.kind} onChange={(event) => setRequest((old) => ({ ...old, kind: event.target.value as BersaDocumentKind }))} disabled={busy || !!checkpoint} className="h-10 rounded-md border bg-background px-3">
                {DOCUMENT_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Volume total souhaité (mots)
              <input type="number" min={300} max={MAX_DOCUMENT_WORDS} step={500} value={request.targetWords}
                onChange={(event) => setRequest((old) => ({ ...old, targetWords: Math.max(300, Math.min(MAX_DOCUMENT_WORDS, Number(event.target.value) || 300)) }))}
                disabled={busy || !!checkpoint} className="h-10 rounded-md border bg-background px-3" />
              <span className="text-xs text-muted-foreground">Environ {estimatedPages.toLocaleString("fr-FR")} pages A4 à raison de 500 mots par page. Maximum actuel : {MAX_DOCUMENT_WORDS.toLocaleString("fr-FR")} mots.</span>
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

        {plan.length > 0 && <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-semibold">2. Plan proposé</h2><p className="text-xs text-muted-foreground">Vérifiez le plan avant de le valider.</p></div>{checkpoint && <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700"><CheckCircle2 className="size-4" /> Plan validé</span>}</div>
          <p className="mb-3 text-xs text-muted-foreground">{plan.length} rubriques prévues pour environ {estimatedPages.toLocaleString("fr-FR")} pages.</p>
          <ol className="space-y-2">{plan.map((section) => <li key={section.id} style={{ paddingLeft: `${Math.max(0, section.level - 1) * 16}px` }} className="flex gap-2 text-sm"><span className="text-muted-foreground">{section.order + 1}.</span><span>{section.title}</span></li>)}</ol>
          {!checkpoint && <Button className="mt-4" onClick={approvePlan}>Valider ce plan</Button>}
        </section>}

        {checkpoint && progress && <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">3. Rédaction séquentielle</h2><p className="text-xs text-muted-foreground">Chaque rubrique est générée séparément et sauvegardée pour permettre la reprise.</p></div>
            <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => void copyDocument()} disabled={!progress.text}><Copy className="mr-1 size-4" /> Copier</Button><Button variant="outline" size="sm" onClick={downloadDocument} disabled={!progress.text}><Download className="mr-1 size-4" /> TXT</Button><Button variant="outline" size="sm" onClick={downloadBackup}><Download className="mr-1 size-4" /> Sauvegarde</Button><Button variant="outline" size="sm" onClick={() => backupInputRef.current?.click()} disabled={busy}>Restaurer</Button></div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.completedSections}/{progress.totalSections}</p><p className="text-[11px] text-muted-foreground">Rubriques</p></div>
            <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.totalWords.toLocaleString("fr-FR")}</p><p className="text-[11px] text-muted-foreground">Mots rédigés</p></div>
            <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.estimatedPages.toLocaleString("fr-FR")}</p><p className="text-[11px] text-muted-foreground">Pages estimées</p></div>
            <div className="rounded-lg bg-muted/50 p-2"><p className="text-lg font-bold tabular-nums">{progress.completion}%</p><p className="text-[11px] text-muted-foreground">Avancement</p></div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress.completion}%` }} /></div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => void startDrafting()} disabled={!engineReady || busy || progress.remainingSections === 0} className="gap-2">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}{busy ? "Rédaction en cours…" : progress.remainingSections ? "Continuer la rédaction" : "Document terminé"}</Button>
            <Button variant="outline" onClick={resetDocument} disabled={busy} className="gap-2"><RotateCcw className="size-4" /> Nouveau document</Button>
            <Button variant="outline" onClick={transferToWordEditor} disabled={!progress.text || busy}>Ouvrir dans Mon atelier Word A4</Button>
          </div>
          {currentSection && <p className="mt-3 text-sm font-medium">Rubrique en cours : {currentSection}</p>}
          {liveDraft && <div className="mt-3 max-h-72 overflow-auto rounded-lg border bg-background p-3 text-sm leading-7 whitespace-pre-wrap">{liveDraft}</div>}
          {progress.text && <div className="mt-4 border-t pt-4"><h3 className="mb-2 text-sm font-semibold">Document sauvegardé</h3><div className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg bg-background p-3 text-sm leading-7">{progress.text}</div></div>}
        </section>}
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <p className="pb-3 text-center text-[11px] text-muted-foreground">Les ouvrages volumineux sont rédigés en plusieurs appels successifs au moteur IA. Le plan approuvé reste la référence et les rubriques terminées sont conservées par compte.</p>
      </div>
    </AppShell>
  );
}
