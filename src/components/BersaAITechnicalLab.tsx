import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkLocalEngineCapability, streamLocalBersaResponse } from "../../bersa-ai/src/browser-engine";
import { searchPublicWeb } from "../../bersa-ai/src/public-web-research";
import { deleteKnowledge, listKnowledge, rankKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import { Activity, CheckCircle2, CircleAlert, LoaderCircle, Play, Wrench } from "lucide-react";

type TestResult = { id: string; label: string; status: "success" | "warning" | "error" | "running"; detail: string };

interface Props {
  owner: string;
  items: KnowledgeItem[];
  engineReady: boolean;
  onActivateEngine: () => void;
}

export function BersaAITechnicalLab({ owner, items, engineReady, onActivateEngine }: Props) {
  const [results, setResults] = useState<TestResult[]>([]);
  const [running, setRunning] = useState(false);
  const [researchQuery, setResearchQuery] = useState("intelligence artificielle et éducation");
  const [modelPrompt, setModelPrompt] = useState("Réponds simplement : quel est le rôle d'un moteur informatique ?");
  const [modelAnswer, setModelAnswer] = useState("");
  const [corpusOperator, setCorpusOperator] = useState<"checking" | "allowed" | "denied" | "unavailable">("checking");
  const [corpusFile, setCorpusFile] = useState<File | null>(null);
  const [corpusDossier, setCorpusDossier] = useState("general");
  const [corpusId, setCorpusId] = useState("bersa-general-20261216");
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [corpusMessage, setCorpusMessage] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (error || !token) {
          if (active) setCorpusOperator("denied");
          return;
        }
        const response = await fetch("/api/bersa-corpus-import", {
          method: "GET",
          headers: { authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (active) setCorpusOperator(response.ok ? "allowed" : response.status === 403 || response.status === 401 ? "denied" : "unavailable");
      } catch {
        if (active) setCorpusOperator("unavailable");
      }
    })();
    return () => { active = false; };
  }, []);

  async function importReviewedCorpus() {
    if (!corpusFile || !corpusId.trim() || corpusBusy) return;
    if (corpusFile.size > 5 * 1024 * 1024) {
      setCorpusMessage("Fichier trop volumineux : maximum 5 Mio.");
      return;
    }
    setCorpusBusy(true);
    setCorpusMessage("Vérification des droits et import vers Supabase…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const jsonl = await corpusFile.text();
      if (jsonl.length > 4_500_000) throw new Error("Le fichier dépasse la limite de 4,5 millions de caractères.");
      const response = await fetch("/api/bersa-corpus-import", {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dossierId: corpusDossier, corpusId: corpusId.trim(), jsonl }),
      });
      const result = await response.json() as {
        error?: string; newlyAcceptedRecords?: number; newlyRejectedRecords?: number;
        totalAcceptedRecords?: number; trainingStarted?: boolean;
      };
      if (!response.ok) throw new Error(result.error || "Import refusé par le serveur.");
      setCorpusMessage(
        "Import terminé : " + (result.newlyAcceptedRecords ?? 0) + " document(s) accepté(s), " +
        (result.newlyRejectedRecords ?? 0) + " rejeté(s). Total accepté : " +
        (result.totalAcceptedRecords ?? 0) + ". Entraînement non démarré."
      );
      setCorpusFile(null);
    } catch (error) {
      setCorpusMessage(error instanceof Error ? error.message : "Import impossible.");
    } finally {
      setCorpusBusy(false);
    }
  }

  function update(result: TestResult) {
    setResults((previous) => [result, ...previous.filter((item) => item.id !== result.id)]);
  }

  async function runDeviceTests() {
    setRunning(true);
    const capability = checkLocalEngineCapability();
    let gpuStatus: TestResult["status"] = capability.supported ? "success" : "warning";
    let gpuDetail = capability.supported ? "WebGPU est exposé par ce navigateur." : capability.reason || "WebGPU non disponible.";
    if (capability.supported) {
      try {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ requestDevice?: () => Promise<{ destroy?: () => void }>; features?: Set<string>; limits?: { maxBufferSize?: number; maxStorageBufferBindingSize?: number } } | null> } }).gpu;
        const adapter = await gpu?.requestAdapter();
        if (!adapter) {
          gpuStatus = "warning";
          gpuDetail = "WebGPU existe, mais aucun adaptateur graphique n'est disponible pour cette page.";
        } else if (typeof adapter.requestDevice !== "function") {
          gpuStatus = "warning";
          gpuDetail = "Adaptateur détecté, mais l'API de création du périphérique graphique est indisponible.";
        } else {
          let device: { destroy?: () => void } | undefined;
          try {
            device = await adapter.requestDevice();
            gpuStatus = "success";
            const features = adapter.features ? Array.from(adapter.features).join(", ") : "non précisées";
            const maxBuffer = adapter.limits?.maxBufferSize;
            const maxStorage = adapter.limits?.maxStorageBufferBindingSize;
            gpuDetail = "Adaptateur et périphérique WebGPU créés. Fonctionnalités : " + features +
              (maxBuffer ? " · mémoire tampon maximale : " + Math.round(maxBuffer / 1048576) + " Mio" : "") +
              (maxStorage ? " · stockage maximal : " + Math.round(maxStorage / 1048576) + " Mio" : "") +
              ". Cela ne garantit pas que la mémoire disponible suffise au modèle IA.";
          } catch (error) {
            gpuStatus = "warning";
            gpuDetail = "Adaptateur détecté, mais création du périphérique impossible : " + (error instanceof Error ? error.message : "erreur WebGPU inconnue");
          } finally {
            device?.destroy?.();
          }
        }
      } catch (error) {
        gpuStatus = "warning";
        gpuDetail = error instanceof Error ? error.message : "Impossible d'obtenir l'adaptateur graphique.";
      }
    }
    update({ id: "webgpu", label: "Compatibilité WebGPU", status: gpuStatus, detail: gpuDetail });
    update({ id: "https", label: "Contexte sécurisé", status: window.isSecureContext ? "success" : "error", detail: window.isSecureContext ? "HTTPS / contexte sécurisé actif." : "Une origine HTTPS est nécessaire." });
    update({ id: "indexeddb", label: "Base locale IndexedDB", status: typeof indexedDB !== "undefined" ? "success" : "error", detail: typeof indexedDB !== "undefined" ? "IndexedDB est disponible." : "IndexedDB n'est pas disponible." });
    try {
      const key = "bersa-ai-technical-test";
      localStorage.setItem(key, "ok");
      const storageOk = localStorage.getItem(key) === "ok";
      localStorage.removeItem(key);
      update({ id: "localstorage", label: "Stockage navigateur", status: storageOk ? "success" : "error", detail: storageOk ? "Écriture, lecture et suppression réussies." : "Le test de stockage a échoué." });
    } catch (error) {
      update({ id: "localstorage", label: "Stockage navigateur", status: "error", detail: error instanceof Error ? error.message : "Stockage bloqué." });
    }
    try {
      const marker = "Test technique BERSA " + Date.now();
      const saved = await saveKnowledge(owner, { kind: "memory", title: marker, content: "Vérification temporaire du stockage local.", mimeType: "text/plain" });
      const found = (await listKnowledge(owner)).some((item) => item.id === saved.id);
      await deleteKnowledge(owner, saved.id);
      update({ id: "database", label: "Cycle IndexedDB complet", status: found ? "success" : "error", detail: found ? "Création, lecture et suppression d'une donnée temporaire réussies." : "La donnée temporaire n'a pas été retrouvée." });
    } catch (error) {
      update({ id: "database", label: "Cycle IndexedDB complet", status: "error", detail: error instanceof Error ? error.message : "Test de base locale échoué." });
    }
    update({ id: "library", label: "Bibliothèque documentaire", status: items.length ? "success" : "warning", detail: items.length ? items.length + " élément(s) disponible(s) pour les tests." : "Aucun document ou note importé. Ouvrez « Dossier » pour ajouter un fichier." });
    const tableItem = items.find((item) => /\.(csv|json|xlsx)$/i.test(item.title));
    if (tableItem) {
      const analysis = analyzeTabularDocument(tableItem);
      update({ id: "tabular", label: "Analyse CSV / JSON / Excel", status: analysis ? "success" : "error", detail: analysis ? analysis.rowCount + " ligne(s), " + analysis.columns.length + " colonne(s) analysées dans " + tableItem.title + "." : "Le fichier tabulaire n'a pas pu être analysé." });
    } else {
      update({ id: "tabular", label: "Analyse CSV / JSON / Excel", status: "warning", detail: "Importez un fichier CSV, JSON ou XLSX dans « Dossier » pour tester l'analyse statistique." });
    }
    setRunning(false);
  }

  async function runResearchTest() {
    if (!researchQuery.trim()) return;
    update({ id: "research", label: "Recherche publique", status: "running", detail: "Interrogation de Wikimedia et Crossref…" });
    try {
      const result = await searchPublicWeb(researchQuery.trim());
      update({ id: "research", label: "Recherche publique", status: result.sources.length ? "success" : "warning", detail: result.sources.length + " source(s) obtenue(s)." + (result.warnings.length ? " " + result.warnings.join(" ") : "") });
    } catch (error) {
      update({ id: "research", label: "Recherche publique", status: "error", detail: error instanceof Error ? error.message : "Recherche indisponible." });
    }
  }

  async function runLibraryTest() {
    const query = researchQuery.trim();
    const matches = rankKnowledge(items, query, 5);
    update({ id: "retrieval", label: "Recherche dans la bibliothèque", status: matches.length ? "success" : "warning", detail: matches.length ? matches.length + " élément(s) pertinent(s) : " + matches.map((item) => item.title).join(", ") : "Aucun élément ne correspond à cette requête. Essayez un mot présent dans le titre ou le contenu." });
  }

  async function runModelTest() {
    if (!engineReady || !modelPrompt.trim()) return;
    setModelAnswer("");
    update({ id: "model", label: "Inférence locale", status: "running", detail: "Le modèle génère une réponse de test…" });
    try {
      let answer = "";
      for await (const chunk of streamLocalBersaResponse([{ role: "user", content: modelPrompt.trim() }])) {
        answer += chunk;
        setModelAnswer(answer);
      }
      update({ id: "model", label: "Inférence locale", status: answer.trim() ? "success" : "error", detail: answer.trim() ? "Le modèle a produit une réponse localement." : "Le modèle n'a retourné aucun texte." });
    } catch (error) {
      update({ id: "model", label: "Inférence locale", status: "error", detail: error instanceof Error ? error.message : "Test du modèle échoué." });
    }
  }

  const StatusIcon = ({ status }: { status: TestResult["status"] }) => status === "success"
    ? <CheckCircle2 className="size-4 text-green-600" />
    : status === "running" ? <LoaderCircle className="size-4 animate-spin" />
    : <CircleAlert className="size-4 text-amber-600" />;

  return (
    <section className="shrink-0 border-b bg-muted/20 p-3">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex items-center gap-2"><Wrench className="size-4 text-primary" /><div><h2 className="text-sm font-semibold">Laboratoire de tests techniques</h2><p className="text-[11px] text-muted-foreground">Tests indépendants de l'atelier de rédaction. Aucun document n'est rédigé ni modifié.</p></div></div>
        {corpusOperator === "allowed" && (
          <div className="space-y-2 rounded-lg border bg-background p-3">
            <div>
              <p className="text-xs font-semibold">Importer un corpus scientifique vers Supabase</p>
              <p className="text-[11px] text-muted-foreground">Réservé aux opérateurs autorisés. Format JSONL, maximum 5 Mio. Utilisez le même identifiant pour réunir les dix dossiers d’un même corpus ; créez un nouvel identifiant pour une nouvelle version du corpus. Chaque ligne doit fournir le texte, l’URL source, le candidateId SHA-256, l’attribution, l’autorisation et includeInTraining=true. Les autorisations « CC », domaine public et permission explicite sont admises seulement si le registre contient une validation humaine actuelle ; l’import ne lance aucun entraînement.</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs">Dossier
                <select value={corpusDossier} onChange={(event) => setCorpusDossier(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
                  <option value="general">Général</option><option value="education">Éducation</option><option value="science">Sciences</option><option value="mathematics">Mathématiques</option><option value="law-governance">Droit et gouvernance</option><option value="history-culture">Histoire et culture</option><option value="technology">Technologie</option><option value="economy-development">Économie et développement</option><option value="health">Santé</option><option value="environment">Environnement</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">Identifiant commun du corpus
                <input value={corpusId} onChange={(event) => setCorpusId(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2" maxLength={80} />
              </label>
            </div>
            <input type="file" accept=".jsonl,application/x-ndjson,application/json" onChange={(event) => setCorpusFile(event.target.files?.[0] ?? null)} className="block w-full text-xs" />
            <Button size="sm" onClick={() => void importReviewedCorpus()} disabled={!corpusFile || corpusBusy || !corpusId.trim()}>
              {corpusBusy ? "Import en cours…" : "Importer dans Supabase"}
            </Button>
            {corpusMessage && <p className="text-xs text-muted-foreground" role="status">{corpusMessage}</p>}
          </div>
        )}
        {corpusOperator === "checking" && <p className="text-[11px] text-muted-foreground">Vérification de l’accès opérateur au corpus…</p>}
        {corpusOperator === "unavailable" && <p className="text-[11px] text-muted-foreground">Vérification du service d’import indisponible. Les fonctions de BERSA restent accessibles.</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void runDeviceTests()} disabled={running}><Activity className="mr-1 size-4" />{running ? "Vérification…" : "Tester l'appareil et le stockage"}</Button>
          {!engineReady && <Button size="sm" variant="outline" onClick={onActivateEngine}><Play className="mr-1 size-4" />Activer le moteur local</Button>}
          <span className="self-center text-[11px] text-muted-foreground">{engineReady ? "Moteur local actif" : "Moteur local non activé"}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border bg-background p-3">
            <p className="text-xs font-semibold">Tester la recherche publique</p>
            <input value={researchQuery} onChange={(event) => setResearchQuery(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs" placeholder="Sujet à rechercher" />
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void runResearchTest()} disabled={!researchQuery.trim()}>Tester Internet</Button><Button size="sm" variant="outline" onClick={() => void runLibraryTest()} disabled={!items.length}>Tester les documents</Button></div>
          </div>
          <div className="space-y-2 rounded-lg border bg-background p-3">
            <p className="text-xs font-semibold">Tester une réponse du modèle local</p>
            <input value={modelPrompt} onChange={(event) => setModelPrompt(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs" />
            <Button size="sm" variant="outline" onClick={() => void runModelTest()} disabled={!engineReady || !modelPrompt.trim()}>Lancer le test du modèle</Button>
          </div>
        </div>
        {modelAnswer && <div className="max-h-40 overflow-auto rounded-lg border bg-background p-3 text-xs leading-5"><strong>Réponse du test :</strong><p className="mt-1 whitespace-pre-wrap">{modelAnswer}</p></div>}
        {results.length > 0 && <div className="space-y-1 rounded-lg border bg-background p-2">{results.map((result) => <div key={result.id} className="flex items-start gap-2 py-1 text-xs"><StatusIcon status={result.status} /><div className="min-w-0"><p className="font-medium">{result.label}</p><p className="text-muted-foreground">{result.detail}</p></div></div>)}</div>}
        <p className="text-[10px] text-muted-foreground">Les tests de recherche nécessitent Internet. Le test du modèle utilise le moteur déjà activé. Les tests de stockage créent puis suppriment une donnée temporaire.</p>
      </div>
    </section>
  );
}
