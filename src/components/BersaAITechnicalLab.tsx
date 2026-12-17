import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkLocalEngineCapability, streamLocalBersaResponse } from "../../bersa-ai/src/browser-engine";
import { searchPublicWeb } from "../../bersa-ai/src/public-web-research";
import { deleteKnowledge, listKnowledge, rankKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import { Activity, CheckCircle2, CircleAlert, Copy, LoaderCircle, Play, Wrench } from "lucide-react";

type TestResult = { id: string; label: string; status: "success" | "warning" | "error" | "running"; detail: string };

type RightsCandidate = { dossierId: string; candidateId: string; canonicalUrl: string; title: string; provider: string; excerpt: string; status: string; latestReview: null | { reviewId: string; decision: string; authorization: string; evidenceUrl: string; evidenceDescription: string } };
type QuarantineDocument = { document_id: string; dossier_id: string; candidate_id: string; requested_url: string; final_url: string; media_type: string; sha256: string; source_byte_length: number; extracted_characters: number; extraction_status: string; training_eligible: false; retrieved_at: string; created_at: string };
type QuarantinePreview = { document: { documentId: string; sha256: string; extractionStatus: string; trainingEligible: false }; content: string };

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
  const [corpusOperator, setCorpusOperator] = useState<"checking" | "allowed" | "signed-out" | "not-allowlisted" | "unavailable">("checking");
  const [corpusOperatorUserId, setCorpusOperatorUserId] = useState("");
  const [operatorSetupMessage, setOperatorSetupMessage] = useState("");
  const [corpusFile, setCorpusFile] = useState<File | null>(null);
  const [corpusDossier, setCorpusDossier] = useState("general");
  const [corpusId, setCorpusId] = useState("bersa-general-20261216");
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [corpusMessage, setCorpusMessage] = useState("");
  const [rightsCandidates, setRightsCandidates] = useState<RightsCandidate[]>([]);
  const [rightsSelectedId, setRightsSelectedId] = useState("");
  const [rightsEvidenceUrl, setRightsEvidenceUrl] = useState("");
  const [rightsEvidenceDescription, setRightsEvidenceDescription] = useState("");
  const [rightsAuthorization, setRightsAuthorization] = useState("cc-by");
  const [rightsDecision, setRightsDecision] = useState<"approved" | "rejected" | "revoked">("approved");
  const [rightsCommercial, setRightsCommercial] = useState(false);
  const [rightsDerivative, setRightsDerivative] = useState(false);
  const [rightsLoading, setRightsLoading] = useState(false);
  const [rightsBusy, setRightsBusy] = useState(false);
  const [rightsMessage, setRightsMessage] = useState("");
  const [quarantineContent, setQuarantineContent] = useState("");
  const [quarantineContentType, setQuarantineContentType] = useState("text/html");
  const [quarantinePdfFile, setQuarantinePdfFile] = useState<File | null>(null);
  const [quarantineBusy, setQuarantineBusy] = useState(false);
  const [quarantineMessage, setQuarantineMessage] = useState("");
  const [quarantineDocuments, setQuarantineDocuments] = useState<QuarantineDocument[]>([]);
  const [quarantineListBusy, setQuarantineListBusy] = useState(false);
  const [quarantinePreview, setQuarantinePreview] = useState<QuarantinePreview | null>(null);
  const [quarantinePreviewBusy, setQuarantinePreviewBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (error || !token) {
          if (active) setCorpusOperator("signed-out");
          return;
        }
        const { data: userData } = await supabase.auth.getUser();
        if (active) setCorpusOperatorUserId(userData.user?.id ?? "");
        const response = await fetch("/api/bersa-corpus-import", {
          method: "GET",
          headers: { authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (active) {
          setCorpusOperator(response.ok ? "allowed" : response.status === 401 ? "signed-out" : response.status === 403 ? "not-allowlisted" : "unavailable");
        }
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


  async function loadRightsCandidates() {
    setRightsLoading(true);
    setRightsMessage("Lecture des sources et des dernières décisions…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-review?dossierId=" + encodeURIComponent(corpusDossier) + "&limit=100", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      const result = await response.json() as { error?: string; candidates?: RightsCandidate[] };
      if (!response.ok) throw new Error(result.error || "Lecture du registre impossible.");
      const candidates = result.candidates ?? [];
      setRightsCandidates(candidates);
      setRightsSelectedId((current) => candidates.some((item) => item.candidateId === current) ? current : candidates[0]?.candidateId ?? "");
      setRightsMessage(candidates.length + " source(s) chargée(s). Une décision humaine est requise pour chaque source.");
    } catch (error) {
      setRightsMessage(error instanceof Error ? error.message : "Chargement des sources impossible.");
    } finally { setRightsLoading(false); }
  }

  async function submitRightsReview() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || rightsBusy) return;
    if (!rightsEvidenceUrl.trim() || rightsEvidenceDescription.trim().length < 10) {
      setRightsMessage("Ajoutez l’URL de preuve et une description précise d’au moins 10 caractères.");
      return;
    }
    if (rightsDecision === "approved" && (!rightsCommercial || !rightsDerivative)) {
      setRightsMessage("Pour approuver, confirmez explicitement les droits d’usage commercial et d’adaptation.");
      return;
    }
    setRightsBusy(true);
    setRightsMessage("Enregistrement de la décision humaine…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-review", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          dossierId: corpusDossier, candidateId: selected.candidateId,
          decision: rightsDecision, authorization: rightsAuthorization,
          evidenceUrl: rightsEvidenceUrl.trim(), evidenceDescription: rightsEvidenceDescription.trim(),
          commercialUseConfirmed: rightsCommercial, derivativeUseConfirmed: rightsDerivative,
          ...(selected.latestReview?.reviewId ? { supersedesReviewId: selected.latestReview.reviewId } : {}),
        }),
      });
      const result = await response.json() as { error?: string; review?: { decision: string } };
      if (!response.ok) throw new Error(result.error || "Décision non enregistrée.");
      setRightsMessage("Décision « " + (result.review?.decision ?? rightsDecision) + " » enregistrée. L’admission au corpus reste distincte.");
      await loadRightsCandidates();
    } catch (error) {
      setRightsMessage(error instanceof Error ? error.message : "Décision non enregistrée.");
    } finally { setRightsBusy(false); }
  }

  async function quarantineSelectedDocument() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || quarantineBusy) return;
    if (selected.latestReview?.decision !== "approved") {
      setQuarantineMessage("Une décision humaine approuvant les droits doit être enregistrée avant la conservation du document.");
      return;
    }
    const isPdf = quarantineContentType === "application/pdf";
    if (isPdf ? !quarantinePdfFile : !quarantineContent.trim()) {
      setQuarantineMessage(isPdf ? "Sélectionnez le fichier PDF original." : "Collez le texte intégral ou le contenu HTML/XML du document vérifié.");
      return;
    }
    if (isPdf ? (quarantinePdfFile?.size ?? 0) > 2 * 1024 * 1024 : new TextEncoder().encode(quarantineContent).byteLength > 2 * 1024 * 1024) {
      setQuarantineMessage("Document trop volumineux : maximum 2 Mio.");
      return;
    }
    setQuarantineBusy(true);
    setQuarantineMessage("Extraction et conservation privée en cours…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      let sourceContent = quarantineContent;
      if (isPdf && quarantinePdfFile) {
        const bytes = new Uint8Array(await quarantinePdfFile.arrayBuffer());
        let binary = "";
        const chunkSize = 0x8000;
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
        }
        sourceContent = btoa(binary);
      }
      const response = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          dossierId: corpusDossier,
          candidateId: selected.candidateId,
          contentType: quarantineContentType,
          sourceEncoding: isPdf ? "base64" : "text",
          sourceContent,
        }),
      });
      const result = await response.json() as {
        error?: string;
        characterCount?: number;
        document?: { sha256?: string };
      };
      if (!response.ok) throw new Error(result.error || "Mise en quarantaine impossible.");
      setQuarantineMessage(
        "Document conservé en quarantaine privée (" + (result.characterCount ?? 0).toLocaleString() +
        " caractères). Il reste exclu de l’entraînement. Empreinte : " + (result.document?.sha256 ?? "indisponible")
      );
      setQuarantineContent("");
      setQuarantinePdfFile(null);
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Mise en quarantaine impossible.");
    } finally {
      setQuarantineBusy(false);
    }
  }

  async function loadQuarantinedDocuments() {
    setQuarantineListBusy(true);
    setQuarantineMessage("Lecture du registre privé de quarantaine…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-quarantine?dossierId=" + encodeURIComponent(corpusDossier) + "&limit=100", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      const result = await response.json() as { error?: string; documents?: QuarantineDocument[] };
      if (!response.ok) throw new Error(result.error || "Lecture de la quarantaine impossible.");
      setQuarantineDocuments(result.documents ?? []);
      setQuarantinePreview(null);
      setQuarantineMessage((result.documents ?? []).length + " document(s) conservé(s) dans ce dossier. Aucun n'est admis à l'entraînement.");
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Lecture de la quarantaine impossible.");
    } finally { setQuarantineListBusy(false); }
  }

  async function openQuarantinedDocument(documentId: string) {
    if (quarantinePreviewBusy) return;
    setQuarantinePreviewBusy(true);
    setQuarantinePreview(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-quarantine?documentId=" + encodeURIComponent(documentId), {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      const result = await response.json() as { error?: string; document?: QuarantinePreview["document"]; content?: string };
      if (!response.ok || !result.document || typeof result.content !== "string") {
        throw new Error(result.error || "Consultation du document impossible.");
      }
      setQuarantinePreview({ document: result.document, content: result.content });
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Consultation du document impossible.");
    } finally { setQuarantinePreviewBusy(false); }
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
              <p className="text-xs font-semibold">Examen humain des droits des sources</p>
              <p className="text-[11px] text-muted-foreground">Chargez les notices du dossier, vérifiez la preuve de licence ou d’autorisation, puis enregistrez une décision. Une URL ou une mention de licence seule ne vaut pas approbation. L’approbation exige de confirmer les droits d’usage commercial et d’adaptation.</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadRightsCandidates()} disabled={rightsLoading}>
              {rightsLoading ? "Chargement…" : "Charger les sources du dossier"}
            </Button>
            {rightsCandidates.length > 0 && (
              <>
                <label className="block space-y-1 text-xs">Source à examiner
                  <select value={rightsSelectedId} onChange={(event) => setRightsSelectedId(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
                    {rightsCandidates.map((candidate) => <option key={candidate.candidateId} value={candidate.candidateId}>{candidate.title.slice(0, 100)} — {candidate.latestReview?.decision ?? "sans décision"}</option>)}
                  </select>
                </label>
                {rightsCandidates.find((item) => item.candidateId === rightsSelectedId) && (
                  <div className="rounded-md bg-muted/40 p-2 text-[11px]">
                    <p className="font-medium">{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.provider}</p>
                    <a
                      className="block break-all text-primary underline underline-offset-2"
                      href={rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.canonicalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Ouvrir la source originale dans un nouvel onglet
                    </a>
                    <p>{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.excerpt}</p>
                    <p className="mt-1 text-muted-foreground">
                      L’extrait affiché est une notice de recherche, pas le texte intégral. Vérifiez le document original et les droits exacts avant toute approbation.
                    </p>
                    <p className="mt-1 break-all">Candidate ID : {rightsSelectedId}</p>
                  </div>
                )}
                <div className="space-y-2 rounded-md border p-3">
                  <p className="text-xs font-medium">Document intégral — quarantaine privée</p>
                  <p className="text-[11px] text-muted-foreground">Après approbation humaine des droits, ajoutez le document obtenu depuis la source originale. PDF, HTML, XML scientifique (JATS/TEI) et texte brut sont acceptés. Taille maximale : 2 Mio. Le document reste exclu de l’entraînement.</p>
                  <label className="block space-y-1 text-xs">Format du contenu
                    <select value={quarantineContentType} onChange={(event) => { setQuarantineContentType(event.target.value); setQuarantinePdfFile(null); }} className="h-9 w-full rounded-md border bg-background px-2">
                      <option value="application/pdf">Document PDF</option><option value="text/html">HTML</option><option value="application/xml">XML scientifique (JATS/TEI)</option><option value="text/plain">Texte brut</option>
                    </select>
                  </label>
                  {quarantineContentType === "application/pdf" ? (
                    <label className="block space-y-1 text-xs">Fichier PDF original
                      <input type="file" accept="application/pdf,.pdf" onChange={(event) => setQuarantinePdfFile(event.target.files?.[0] ?? null)} className="block w-full text-xs" />
                      {quarantinePdfFile && <span className="text-muted-foreground">{quarantinePdfFile.name} · {(quarantinePdfFile.size / 1024 / 1024).toFixed(2)} Mio</span>}
                    </label>
                  ) : (
                    <textarea value={quarantineContent} onChange={(event) => setQuarantineContent(event.target.value)} placeholder="Collez ici le contenu intégral de la source autorisée…" className="min-h-32 w-full rounded-md border bg-background p-2 text-xs" maxLength={2 * 1024 * 1024} />
                  )}
                  <Button size="sm" variant="outline" onClick={() => void quarantineSelectedDocument()} disabled={quarantineBusy || !rightsSelectedId || (quarantineContentType === "application/pdf" ? !quarantinePdfFile : !quarantineContent.trim())}>
                    {quarantineBusy ? "Traitement…" : "Extraire et conserver en quarantaine"}
                  </Button>
                  {quarantineMessage && <p className="text-[11px] text-muted-foreground">{quarantineMessage}</p>}
                </div>
                <div className="space-y-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium">Documents conservés — contrôle qualité</p>
                    <Button size="sm" variant="outline" onClick={() => void loadQuarantinedDocuments()} disabled={quarantineListBusy}>
                      {quarantineListBusy ? "Lecture…" : "Actualiser la quarantaine"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">Consultez les textes privés déjà extraits. L’accès au texte exige une décision de droits toujours approuvée. La consultation ne rend jamais un document admissible à l’entraînement.</p>
                  {quarantineDocuments.map((document) => (
                    <div key={document.document_id} className="rounded-md bg-muted/40 p-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{document.extracted_characters.toLocaleString()} caractères · {document.extraction_status}</span>
                        <Button size="sm" variant="ghost" onClick={() => void openQuarantinedDocument(document.document_id)} disabled={quarantinePreviewBusy}>
                          {quarantinePreviewBusy ? "Ouverture…" : "Consulter le texte"}
                        </Button>
                      </div>
                      <p className="break-all text-muted-foreground">SHA-256 : {document.sha256}</p>
                      <p className="break-all text-muted-foreground">ID de quarantaine à reporter dans le JSONL : {document.document_id}</p>
                      <p>Enregistré : {new Date(document.created_at).toLocaleString()}</p>
                      <p className="text-muted-foreground">Éligible à l’entraînement : non</p>
                    </div>
                  ))}
                  {quarantinePreview && (
                    <div className="space-y-1 rounded-md border bg-background p-2">
                      <p className="text-xs font-semibold">Aperçu du document privé</p>
                      <p className="break-all text-[10px] text-muted-foreground">SHA-256 : {quarantinePreview.document.sha256}</p>
                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-4">{quarantinePreview.content.slice(0, 20000)}</pre>
                      <p className="text-[10px] text-muted-foreground">Aperçu limité à 20 000 caractères dans l’interface. Le document complet reste privé et exclu de l’entraînement.</p>
                    </div>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">Décision
                    <select value={rightsDecision} onChange={(event) => setRightsDecision(event.target.value as "approved" | "rejected" | "revoked")} className="h-9 w-full rounded-md border bg-background px-2">
                      <option value="approved">Approuver pour admission</option><option value="rejected">Refuser</option><option value="revoked">Révoquer une décision antérieure</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-xs">Fondement juridique
                    <select value={rightsAuthorization} onChange={(event) => setRightsAuthorization(event.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
                      <option value="public-domain">Domaine public</option><option value="cc0">CC0</option><option value="cc-by">Creative Commons BY</option><option value="cc-by-sa">Creative Commons BY-SA</option><option value="explicit-permission">Permission écrite explicite</option>
                    </select>
                  </label>
                </div>
                <label className="block space-y-1 text-xs">URL de la preuve juridique
                  <input value={rightsEvidenceUrl} onChange={(event) => setRightsEvidenceUrl(event.target.value)} placeholder="https://…" className="h-9 w-full rounded-md border bg-background px-2" maxLength={2048} />
                </label>
                <label className="block space-y-1 text-xs">Description de la preuve et des conditions vérifiées
                  <textarea value={rightsEvidenceDescription} onChange={(event) => setRightsEvidenceDescription(event.target.value)} placeholder="Licence, titulaire, portée et conditions vérifiées…" className="min-h-20 w-full rounded-md border bg-background p-2" maxLength={2000} />
                </label>
                <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={rightsCommercial} onChange={(event) => setRightsCommercial(event.target.checked)} /><span>J’ai vérifié que l’utilisation commerciale est autorisée.</span></label>
                <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={rightsDerivative} onChange={(event) => setRightsDerivative(event.target.checked)} /><span>J’ai vérifié que les adaptations et transformations nécessaires sont autorisées.</span></label>
                <Button size="sm" onClick={() => void submitRightsReview()} disabled={rightsBusy || !rightsSelectedId}>
                  {rightsBusy ? "Enregistrement…" : "Enregistrer la décision humaine"}
                </Button>
              </>
            )}
            {rightsMessage && <p className="text-xs text-muted-foreground" role="status">{rightsMessage}</p>}
          </div>
        )}
        {corpusOperator === "allowed" && (
          <div className="space-y-2 rounded-lg border bg-background p-3">
            <div>
              <p className="text-xs font-semibold">Importer un corpus scientifique vers Supabase</p>
              <p className="text-[11px] text-muted-foreground">Réservé aux opérateurs autorisés. Format JSONL, maximum 5 Mio. Utilisez le même identifiant pour réunir les dix dossiers d’un même corpus ; créez un nouvel identifiant pour une nouvelle version du corpus. Chaque ligne doit fournir le texte intégral exact du document en quarantaine, son sourceUrl, candidateId, quarantineDocumentId, attribution, authorization et includeInTraining=true. Le serveur compare le texte, l’URL et l’empreinte au fichier privé avant toute admission. Les autorisations « CC », domaine public et permission explicite sont admises seulement si le registre contient une validation humaine actuelle ; l’import ne lance aucun entraînement.</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs">Dossier
                <select value={corpusDossier} onChange={(event) => { setCorpusDossier(event.target.value); setRightsCandidates([]); setRightsSelectedId(""); setRightsMessage(""); }} className="h-9 w-full rounded-md border bg-background px-2">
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
        {corpusOperator === "signed-out" && (
          <div className="rounded-lg border bg-background p-3 text-xs">
            <p className="font-semibold">Connexion requise</p>
            <p className="mt-1 text-muted-foreground">Connectez-vous à BERSA avec le compte qui administrera le corpus, puis rouvrez « Tests techniques ».</p>
          </div>
        )}
        {corpusOperator === "not-allowlisted" && (
          <div className="space-y-2 rounded-lg border bg-background p-3 text-xs">
            <p className="font-semibold">Compte connecté, autorisation opérateur à activer</p>
            <p className="text-muted-foreground">La session Supabase est valide, mais ce compte n’est pas encore inscrit dans la liste des opérateurs. Dans Cloudflare, ouvrez le Worker de BERSA, puis Settings → Variables and Secrets. Ajoutez la variable texte <code>BERSA_TRAINING_OPERATOR_USER_IDS</code> avec l’identifiant ci-dessous comme valeur. Pour plusieurs opérateurs, séparez les identifiants par des virgules, puis redéployez le Worker.</p>
            <p className="break-all rounded bg-muted p-2 font-mono">{corpusOperatorUserId || "Identifiant utilisateur indisponible"}</p>
            <Button size="sm" variant="outline" disabled={!corpusOperatorUserId} onClick={() => {
              void navigator.clipboard.writeText(corpusOperatorUserId).then(
                () => setOperatorSetupMessage("Identifiant copié. Collez-le uniquement dans les paramètres Cloudflare de votre Worker."),
                () => setOperatorSetupMessage("Copie impossible sur cet appareil. Sélectionnez l’identifiant ci-dessus.")
              );
            }}><Copy className="mr-1 size-3" />Copier mon identifiant</Button>
            {operatorSetupMessage && <p className="text-muted-foreground" role="status">{operatorSetupMessage}</p>}
            <p className="text-muted-foreground">Cet identifiant n’est pas une clé secrète. Ne collez jamais ici une clé service_role, un mot de passe ou un jeton d’accès.</p>
          </div>
        )}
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
