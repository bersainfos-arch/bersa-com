import { useEffect, useRef, useState } from "react";
import { createBersaWebPageDocx } from "@/lib/bersa-web-page-docx";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkLocalEngineCapability, streamLocalBersaResponse } from "../../bersa-ai/src/browser-engine";
import { searchPublicWeb, type ResearchSource } from "../../bersa-ai/src/public-web-research";
import { deleteKnowledge, listKnowledge, rankKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import { Activity, BookOpen, CheckCircle2, CircleAlert, Copy, Database, Download, ExternalLink, FileText, Globe2, Library, LoaderCircle, Play, RefreshCw, Search, Share2, ShieldCheck, Wrench, X } from "lucide-react";
import { runBersaDocumentOcr } from "../../bersa-ai/model/document-ocr";

type TestResult = { id: string; label: string; status: "success" | "warning" | "error" | "running"; detail: string };

type RightsCandidate = { dossierId: string; candidateId: string; canonicalUrl: string; title: string; provider: string; excerpt: string; status: string; latestReview: null | { reviewId: string; decision: string; authorization: string; evidenceUrl: string; evidenceDescription: string; humanReviewed: boolean; commercialUseConfirmed?: boolean; derivativeUseConfirmed?: boolean } };
type DetectedRightsEvidence = { kind: string; label: string; matchedText: string; scope: string; source: string };
type QuarantineDocument = { document_id: string; dossier_id: string; candidate_id: string; requested_url: string; final_url: string; media_type: string; sha256: string; source_byte_length: number; extracted_characters: number; extraction_status: string; training_eligible: boolean; retrieved_at: string; created_at: string; original_storage_path?: string | null; extraction_method?: string; ocr_pages_scanned?: number; ocr_partial?: boolean; extraction_pending?: boolean; acquisition_method?: string };
type QuarantinePreview = { document: { documentId: string; sha256: string; extractionStatus: string; trainingEligible: boolean }; content: string };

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
  const [documentSearchQuery, setDocumentSearchQuery] = useState("");
  const [documentSearchSources, setDocumentSearchSources] = useState<ResearchSource[]>([]);
  const [selectedSource, setSelectedSource] = useState<ResearchSource | null>(null);
  const [documentSearchWarnings, setDocumentSearchWarnings] = useState<string[]>([]);
  const [documentSearchGoogleUrl, setDocumentSearchGoogleUrl] = useState("");
  const [documentSearchBusy, setDocumentSearchBusy] = useState(false);
  const [modelPrompt, setModelPrompt] = useState("Réponds simplement : quel est le rôle d'un moteur informatique ?");
  const [modelAnswer, setModelAnswer] = useState("");
  const [corpusOperator, setCorpusOperator] = useState<"checking" | "allowed" | "signed-out" | "not-allowlisted" | "unavailable">("checking");
  const [corpusOperatorUserId, setCorpusOperatorUserId] = useState("");
  const [corpusOperatorEmail, setCorpusOperatorEmail] = useState("");
  const [operatorAccessReason, setOperatorAccessReason] = useState<"operator_list_missing" | "identity_not_listed" | "unknown">("unknown");
  const [operatorSetupMessage, setOperatorSetupMessage] = useState("");
  const [corpusFile, setCorpusFile] = useState<File | null>(null);
  const [corpusDossier, setCorpusDossier] = useState("general");
  const [corpusId, setCorpusId] = useState("bersa-general-20261216");
  const [corpusBusy, setCorpusBusy] = useState(false);
  const [workflowStep, setWorkflowStep] = useState(1);
  const [workflowDocumentReady, setWorkflowDocumentReady] = useState(false);
  const [selectedQuarantineDocumentIds, setSelectedQuarantineDocumentIds] = useState<string[]>([]);
  const [qualityReport, setQualityReport] = useState<Array<{ documentId: string; title: string; valid: boolean; detail: string }>>([]);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [humanIndexApproval, setHumanIndexApproval] = useState(false);
  const [corpusIntegrationBusy, setCorpusIntegrationBusy] = useState(false);
  const [corpusIntegrationResult, setCorpusIntegrationResult] = useState<{ accepted: number; alreadyIndexed: number; groups: number; corpusId: string; trainingPrepared: number; trainingTotal: number; rightsPending: number; trainingImportErrors: Array<{ dossierId: string; error: string }>; documents: Array<{ documentId: string; title: string; dossierId: string; sourceUrl?: string; finalUrl?: string }> } | null>(null);
  const [corpusMessage, setCorpusMessage] = useState("");
  const [firstCorpusDocumentAccepted, setFirstCorpusDocumentAccepted] = useState(false);
  const [rightsCandidates, setRightsCandidates] = useState<RightsCandidate[]>([]);
  const [rightsSelectedId, setRightsSelectedId] = useState("");
  const autoInspectedRightsCandidates = useRef(new Set<string>());
  const [rightsEvidenceUrl, setRightsEvidenceUrl] = useState("");
  const [rightsEvidenceDescription, setRightsEvidenceDescription] = useState("");
  const [rightsEvidenceMode, setRightsEvidenceMode] = useState<"automatic" | "manual">("automatic");
  const rightsEvidenceManuallyEdited = useRef(false);
  const [rightsHumanAttestation, setRightsHumanAttestation] = useState(false);
  const [rightsAuthorization, setRightsAuthorization] = useState("");
  const [rightsDecision, setRightsDecision] = useState<"" | "approved" | "rejected" | "revoked">("");
  const [rightsCommercial, setRightsCommercial] = useState(false);
  const [rightsDerivative, setRightsDerivative] = useState(false);
  const [rightsLoading, setRightsLoading] = useState(false);
  const [rightsBusy, setRightsBusy] = useState(false);
  const [rightsSaveStatus, setRightsSaveStatus] = useState<"pending" | "success" | "error" | null>(null);
  const [rightsInspectBusy, setRightsInspectBusy] = useState(false);
  const [rightsInspectionMessage, setRightsInspectionMessage] = useState("");
  const [rightsOcrFile, setRightsOcrFile] = useState<File | null>(null);
  const [rightsOcrBusy, setRightsOcrBusy] = useState(false);
  const [rightsOcrRestriction, setRightsOcrRestriction] = useState(false);
  const [rightsOcrMessage, setRightsOcrMessage] = useState("");
  const [rightsDetectedEvidence, setRightsDetectedEvidence] = useState<DetectedRightsEvidence[]>([]);
  const [rightsDetectedRestriction, setRightsDetectedRestriction] = useState(false);
  const [rightsMessage, setRightsMessage] = useState("");
  const [quarantineContent, setQuarantineContent] = useState("");
  const [quarantineContentType, setQuarantineContentType] = useState("text/html");
  const [quarantineSourceUrl, setQuarantineSourceUrl] = useState("");
  const [quarantinePdfFile, setQuarantinePdfFile] = useState<File | null>(null);
  const [quarantineBusy, setQuarantineBusy] = useState(false);
  const [sourceDownloadBusy, setSourceDownloadBusy] = useState(false);
  const [downloadReady, setDownloadReady] = useState<{ url: string; name: string } | null>(null);
  const [downloadFallbackUrl, setDownloadFallbackUrl] = useState("");
  const [quarantineMessage, setQuarantineMessage] = useState("");
  const [quarantineDocuments, setQuarantineDocuments] = useState<QuarantineDocument[]>([]);
  const [quarantineListBusy, setQuarantineListBusy] = useState(false);
  const [quarantinePreview, setQuarantinePreview] = useState<QuarantinePreview | null>(null);
  const [quarantinePreviewBusy, setQuarantinePreviewBusy] = useState(false);
  const [quarantineOcrRetryBusy, setQuarantineOcrRetryBusy] = useState(false);
  const quarantineOcrQueueRef = useRef<Promise<void>>(Promise.resolve());
  const quarantineOcrQueuedIdsRef = useRef(new Set<string>());
  const [sourceReader, setSourceReader] = useState<{ candidateId: string; contentType: string; text: string; url: string } | null>(null);
  const [sourceReaderBusy, setSourceReaderBusy] = useState(false);
  const [sourceContentVisible, setSourceContentVisible] = useState(false);
  const [sourceDownloadLinks, setSourceDownloadLinks] = useState<Array<{ url: string; label: string; format: string }>>([]);
  const sourceReaderSectionRef = useRef<HTMLElement | null>(null);
  const sourceReaderRequestRef = useRef(0);
  const manualQuarantineFileInputRef = useRef<HTMLInputElement | null>(null);
  const workflowStorageKey = "bersa-document-workflow:" + (owner || "anonymous");
  const [workflowRestoredFor, setWorkflowRestoredFor] = useState("");

  useEffect(() => {
    setHumanIndexApproval(false);
    setQualityReport([]);
  }, [selectedQuarantineDocumentIds.join("|")]);

  // Restore the operator's active research and workflow after app/browser
  // suspension or navigation. Binary files and expiring blob URLs are never stored.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(workflowStorageKey);
      if (raw) {
        const saved = JSON.parse(raw) as {
          workflowStep?: number; workflowDocumentReady?: boolean; documentSearchQuery?: string;
          documentSearchSources?: ResearchSource[]; documentSearchWarnings?: string[];
          documentSearchGoogleUrl?: string; selectedSource?: ResearchSource | null;
          selectedQuarantineDocumentIds?: string[]; qualityReport?: Array<{ documentId: string; title: string; valid: boolean; detail: string }>;
          corpusIntegrationResult?: typeof corpusIntegrationResult; corpusDossier?: string; corpusId?: string;
          rightsCandidates?: RightsCandidate[]; rightsSelectedId?: string; quarantineMessage?: string;
        };
        if (Number.isInteger(saved.workflowStep) && saved.workflowStep! >= 1 && saved.workflowStep! <= 5) setWorkflowStep(saved.workflowStep!);
        if (typeof saved.workflowDocumentReady === "boolean") setWorkflowDocumentReady(saved.workflowDocumentReady);
        if (typeof saved.documentSearchQuery === "string") setDocumentSearchQuery(saved.documentSearchQuery);
        if (Array.isArray(saved.documentSearchSources)) setDocumentSearchSources(saved.documentSearchSources);
        if (Array.isArray(saved.documentSearchWarnings)) setDocumentSearchWarnings(saved.documentSearchWarnings);
        if (typeof saved.documentSearchGoogleUrl === "string") setDocumentSearchGoogleUrl(saved.documentSearchGoogleUrl);
        if (saved.selectedSource) setSelectedSource(saved.selectedSource);
        if (Array.isArray(saved.selectedQuarantineDocumentIds)) setSelectedQuarantineDocumentIds(saved.selectedQuarantineDocumentIds);
        if (Array.isArray(saved.qualityReport)) setQualityReport(saved.qualityReport);
        if (saved.corpusIntegrationResult) setCorpusIntegrationResult(saved.corpusIntegrationResult);
        if (typeof saved.corpusDossier === "string") setCorpusDossier(saved.corpusDossier);
        if (typeof saved.corpusId === "string") setCorpusId(saved.corpusId);
        if (Array.isArray(saved.rightsCandidates)) setRightsCandidates(saved.rightsCandidates);
        if (typeof saved.rightsSelectedId === "string") setRightsSelectedId(saved.rightsSelectedId);
        if (typeof saved.quarantineMessage === "string") setQuarantineMessage(saved.quarantineMessage);
      }
    } catch {
      try { localStorage.removeItem(workflowStorageKey); } catch { /* storage may be disabled */ }
    } finally {
      setWorkflowRestoredFor(workflowStorageKey);
    }
  }, [workflowStorageKey]);

  useEffect(() => {
    if (workflowRestoredFor !== workflowStorageKey) return;
    try {
      localStorage.setItem(workflowStorageKey, JSON.stringify({
        workflowStep, workflowDocumentReady, documentSearchQuery, documentSearchSources,
        documentSearchWarnings, documentSearchGoogleUrl, selectedSource,
        selectedQuarantineDocumentIds, qualityReport, corpusIntegrationResult,
        corpusDossier, corpusId, rightsCandidates, rightsSelectedId, quarantineMessage,
        savedAt: new Date().toISOString(),
      }));
    } catch {
      // Quota/private browsing must not break the document workflow.
    }
  }, [workflowRestoredFor, workflowStorageKey, workflowStep, workflowDocumentReady,
    documentSearchQuery, documentSearchSources, documentSearchWarnings, documentSearchGoogleUrl,
    selectedSource, selectedQuarantineDocumentIds, qualityReport, corpusIntegrationResult,
    corpusDossier, corpusId, rightsCandidates, rightsSelectedId, quarantineMessage]);

  useEffect(() => {
    if (workflowRestoredFor === workflowStorageKey && workflowStep >= 2) void loadQuarantinedDocuments(true);
  }, [workflowRestoredFor, workflowStorageKey, workflowStep >= 2 ? "resume" : "search"]);

  useEffect(() => {
    if (!sourceReader?.url) return;
    const url = sourceReader.url;
    return () => URL.revokeObjectURL(url);
  }, [sourceReader?.url]);

  useEffect(() => {
    if (!selectedSource?.url) return;
    // Aller immédiatement au lecteur dès le clic, puis réaligner après le chargement.
    sourceReaderSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedSource?.url, sourceReaderBusy]);

  useEffect(() => {
    if (!downloadReady?.url) return;
    const url = downloadReady.url;
    return () => URL.revokeObjectURL(url);
  }, [downloadReady?.url]);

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
        if (active) {
          setCorpusOperatorUserId(userData.user?.id ?? "");
          setCorpusOperatorEmail(userData.user?.email ?? "");
        }
        const response = await fetch("/api/bersa-corpus-import", {
          method: "GET",
          headers: { authorization: "Bearer " + token },
          cache: "no-store",
        });
        const accessResult = await response.json().catch(() => ({})) as {
          reason?: "authorized" | "operator_list_missing" | "identity_not_listed";
        };
        if (active) {
          if (response.status === 403) {
            setOperatorAccessReason(accessResult.reason === "operator_list_missing" ? "operator_list_missing" : accessResult.reason === "identity_not_listed" ? "identity_not_listed" : "unknown");
          }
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
    if (corpusFile.size > 20 * 1024 * 1024) {
      setCorpusMessage("Fichier trop volumineux : maximum 20 Mio.");
      return;
    }
    setCorpusBusy(true);
    setCorpusMessage("Préparation de l’import vers Supabase…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const jsonl = await corpusFile.text();
      if (new TextEncoder().encode(jsonl).byteLength > 20 * 1024 * 1024) throw new Error("Le fichier dépasse la limite de transport de 20 Mio.");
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
      if ((result.newlyAcceptedRecords ?? 0) > 0 || (result.totalAcceptedRecords ?? 0) > 0) setFirstCorpusDocumentAccepted(true);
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


  async function loadRightsCandidates(query = ""): Promise<boolean> {
    setRightsLoading(true);
    setRightsMessage("Recherche en cours…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const discoveryResponse = await fetch("/api/bersa-corpus-discover", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ query: query.trim().slice(0, 300) }),
        signal: AbortSignal.timeout(30_000),
        cache: "no-store",
      });
      const discovery = await discoveryResponse.json().catch(() => ({})) as {
        error?: string; found?: number; total?: number; warnings?: string[];
        sourceUrlsByDossier?: Record<string, string[]>;
      };
      if (!discoveryResponse.ok) throw new Error(discovery.error || "Recherche Internet impossible.");
      const dossierIds = ["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"];
      const lists = await Promise.all(dossierIds.map(async (dossierId): Promise<{ candidates: RightsCandidate[]; warning?: string }> => {
        const urls = new Set(discovery.sourceUrlsByDossier?.[dossierId] ?? []);
        if (!urls.size) return { candidates: [] };
        try {
          const response = await fetch("/api/bersa-corpus-review?dossierId=" + encodeURIComponent(dossierId) + "&limit=5000", {
            headers: { authorization: "Bearer " + token }, cache: "no-store",
            signal: AbortSignal.timeout(800),
          });
          const result = await response.json().catch(() => ({})) as { error?: string; candidates?: RightsCandidate[] };
          if (!response.ok) return {
            candidates: [],
            warning: "Registre " + dossierId + " momentanément indisponible : " + (result.error || "HTTP " + response.status),
          };
          return { candidates: (result.candidates ?? []).filter((candidate) => urls.has(candidate.canonicalUrl)) };
        } catch (error) {
          return {
            candidates: [],
            warning: "Registre " + dossierId + " non chargé : " + (error instanceof Error ? error.message : "erreur réseau"),
          };
        }
      }));
      const candidates = lists.flatMap((item) => item.candidates);
      const registryWarnings = lists.flatMap((item) => item.warning ? [item.warning] : []);
      const candidateUrls = new Set(candidates.map((candidate) => candidate.canonicalUrl));
      const registeredSources: ResearchSource[] = candidates.flatMap((candidate) => {
        try {
          const parsed = new URL(candidate.canonicalUrl);
          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return [];
          return [{
            title: candidate.title, url: parsed.toString(), excerpt: candidate.excerpt,
            provider: candidate.provider as ResearchSource["provider"], contentFetched: false,
          }];
        } catch {
          return [];
        }
      });
      // Ne pas perdre les URLs découvertes simplement parce que leur notice n’est
      // pas encore présente dans le registre de téléchargement/quarantaine.
      const discoveredUrls = [...new Set(Object.values(discovery.sourceUrlsByDossier ?? {}).flat())];
      const unregisteredSources: ResearchSource[] = discoveredUrls.flatMap((rawUrl) => {
        if (candidateUrls.has(rawUrl)) return [];
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return [];
          return [{
            title: parsed.hostname, url: parsed.toString(),
            excerpt: "Source web découverte. Ouvrez le lien pour consulter le contenu original.",
            provider: "URL directe" as const, contentFetched: false,
          }];
        } catch { return []; }
      });
      setRightsCandidates(candidates);
      setDocumentSearchSources([...registeredSources, ...unregisteredSources]);
      setDocumentSearchWarnings([...(discovery.warnings ?? []), ...registryWarnings].slice(0, 20));
      setRightsSelectedId("");
      setRightsMessage((discovery.found ?? candidates.length) + " résultat(s)." +
        (registryWarnings.length ? " Certains registres seront actualisés ultérieurement." : ""));
      return true;
    } catch (error) {
      setRightsMessage(error instanceof Error ? error.message : "Chargement des sources impossible.");
      return false;
    } finally { setRightsLoading(false); }
  }

  async function inspectSelectedLicense() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || rightsInspectBusy) return;
    setRightsInspectBusy(true);
    setRightsInspectionMessage("Analyse de la page source et recherche de sa licence…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-review", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ mode: "automatic", dossierId: selected.dossierId, candidateId: selected.candidateId }),
      });
      const result = await response.json() as {
        status?: string; error?: string; message?: string; authorization?: string;
        licenseLabel?: string; licenseUrl?: string; sourceUrl?: string;
        evidenceDescription?: string; commercialUseSuggested?: boolean; derivativeUseSuggested?: boolean;
        review?: { reviewId?: string; authorization?: string; decision?: string; evidenceUrl?: string; evidenceDescription?: string; commercialUseConfirmed?: boolean; derivativeUseConfirmed?: boolean };
        rightsEvidence?: DetectedRightsEvidence[]; imageAnalysis?: { imageElementsFound?: number; embeddedMediaElementsFound?: number; imageMetadataAndCaptionsScanned?: boolean; pixelTextOcr?: string };
      };
      if (!response.ok) throw new Error(result.error || "Analyse de la licence impossible.");
      const detectedEvidence = result.rightsEvidence ?? [];
      setRightsDetectedEvidence((current) => [...detectedEvidence, ...current.filter((item) => item.scope === "ocr")]);
      // Préremplir avec la page source si aucune URL de licence distincte n’a été détectée.
      // Cette URL est une référence de provenance, pas une preuve de licence en soi.
      if (!rightsEvidenceManuallyEdited.current) setRightsEvidenceUrl(result.licenseUrl || result.review?.evidenceUrl || result.sourceUrl || selected.canonicalUrl || "");
      // Brouillon factuel prérempli : il ne vaut jamais décision juridique.
      // L’opérateur doit le relire et attester personnellement avant l’enregistrement.
      const evidenceReference = result.licenseUrl || result.review?.evidenceUrl || result.sourceUrl || selected.canonicalUrl;
      const detectedSummary = detectedEvidence.slice(0, 5)
        .map((item) => item.label + " : " + item.matchedText)
        .join(" ; ");
      const draftDescription = (result.licenseLabel
        ? "Brouillon à vérifier : la source présente la licence « " + result.licenseLabel + " ». Référence : " + evidenceReference + ". Vérifier que cette licence couvre le document intégral, les images et les éléments tiers, ainsi que les usages envisagés."
        : "Brouillon à vérifier : aucune licence suffisamment précise n’a été confirmée. Examiner la page source, le document intégral, les mentions de droits et les éventuelles permissions écrites avant toute décision.")
        + (detectedSummary ? " Mentions relevées à contrôler : " + detectedSummary : "")
        + " La décision finale dépend de la vérification du document exact et d’une preuve juridique applicable.";
      if (!rightsEvidenceManuallyEdited.current) setRightsEvidenceDescription(draftDescription.slice(0, 2000));
      setRightsHumanAttestation(false);
      if (["license-detected", "already-approved"].includes(result.status ?? "") && (result.evidenceDescription || result.review?.evidenceDescription || result.licenseLabel)) {
        const effectiveAuthorization = result.authorization || result.review?.authorization || "";
        const restricted = effectiveAuthorization === "unknown";
        setRightsDetectedRestriction(restricted);
        if (result.status === "already-approved") setRightsDecision("approved");
        const approved = result.status === "already-approved";
        setRightsAuthorization(["cc0", "cc-by", "cc-by-sa", "explicit-permission", "public-domain"].includes(effectiveAuthorization) ? effectiveAuthorization : "");
        // Reprendre exactement la portée enregistrée ; ne jamais élargir une licence
        // en supposant que les usages commerciaux et dérivés sont tous deux permis.
        setRightsCommercial(approved && result.review?.commercialUseConfirmed === true);
        setRightsDerivative(approved && result.review?.derivativeUseConfirmed === true);
        if (!approved) setRightsDecision("");
        setRightsInspectionMessage((result.licenseLabel || "Licence enregistrée") + " · " + (result.message || "Preuve disponible.") + " " + (result.licenseUrl || result.review?.evidenceUrl ? "Preuve : " + (result.licenseUrl || result.review?.evidenceUrl) : "") + (approved ? " · Décision humaine déjà enregistrée." : " · Aucune approbation humaine enregistrée."));
      } else {
        setRightsDetectedRestriction(true);
        setRightsInspectionMessage(result.message || "Aucune licence automatiquement vérifiable. Une recherche manuelle reste nécessaire.");
      }
      if (result.status === "already-approved") {
        await loadRightsCandidates();
        setRightsInspectionMessage("Une décision humaine est déjà enregistrée. Le document peut passer à l’étape suivante après actualisation du registre.");
      }
    } catch (error) {
      setRightsDetectedRestriction(true);
      setRightsHumanAttestation(false);
      const selectedSource = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
      if (selectedSource && !rightsEvidenceManuallyEdited.current) {
        setRightsEvidenceUrl(selectedSource.canonicalUrl);
        setRightsEvidenceDescription(("Après consultation du document « " + selectedSource.title + " », vérifier le titulaire des droits, les conditions de réutilisation, l’attribution, les usages commerciaux, les adaptations et les éléments tiers. L’accès automatique à la page de licence n’a pas abouti ; joindre une preuve officielle ou une permission écrite avant toute approbation.").slice(0, 2000));
      }
      setRightsInspectionMessage((error instanceof Error ? error.message : "Analyse de licence impossible.") + " · Le lien source et un brouillon de vérification ont été conservés ; aucune licence n’est présumée.");
    } finally { setRightsInspectBusy(false); }
  }

  async function inspectSelectedDocumentOcr() {
    if (!rightsOcrFile || rightsOcrBusy) return;
    setRightsOcrBusy(true);
    setRightsOcrMessage("OCR local en cours : aucune donnée du fichier n’est envoyée à un service externe…");
    try {
      const result = await runBersaDocumentOcr(rightsOcrFile, {
        maximumBytes: 47 * 1024 * 1024,
        maximumPdfPages: 300,
        maximumImageDimension: 1400,
        onProgress: (progress, status) => {
          setRightsOcrMessage(status + " · " + Math.round(progress * 100) + " %");
        },
      });
      setRightsDetectedEvidence((current) => [
        ...current.filter((item) => item.scope !== "ocr"),
        ...result.evidence.map((item) => ({
          kind: item.kind, label: item.label, matchedText: item.matchedText,
          scope: item.scope, source: item.source,
        })),
      ]);
      const blockingEvidence = result.evidence.some((item) =>
        item.authorization === "unknown" || item.commercialUse === false ||
        item.derivativeUse === false || item.kind !== "license"
      );
      setRightsOcrRestriction(blockingEvidence);
      // Une détection de restriction ne choisit pas la décision à la place de l’opérateur.
      const details = [
        result.pagesScanned + " page(s)/image(s) analysée(s)",
        result.evidence.length + " mention(s) de droits détectée(s)",
        result.warnings.join(" "),
      ].filter(Boolean).join(" · ");
      setRightsOcrMessage(details + (blockingEvidence
        ? " · Restriction ou mention non permissive détectée : approbation conditionnée à une permission écrite explicite."
        : result.evidence.length
          ? " · Licence permissive détectée : vérifiez la preuve et les éléments tiers du document exact."
          : " · Aucune mention détectée ; cela ne constitue pas une preuve d’autorisation."));
    } catch (error) {
      setRightsOcrMessage(error instanceof Error ? error.message : "Échec de l’OCR du document.");
    } finally {
      setRightsOcrBusy(false);
    }
  }

  async function submitRightsReview() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || rightsBusy) return;
    const reject = (message: string) => {
      setRightsSaveStatus("error");
      setRightsMessage(message);
    };
    if (!rightsDecision) {
      reject("Choisissez une décision : approuver après vérification, refuser ou révoquer.");
      return;
    }
    if (!rightsAuthorization) {
      reject("Sélectionnez le fondement juridique réellement vérifié dans la preuve.");
      return;
    }
    if ((rightsDetectedRestriction || rightsOcrRestriction) && rightsDecision === "approved" && rightsAuthorization !== "explicit-permission") {
      reject("Échec : une restriction a été détectée. Sélectionnez « Permission écrite explicite » et joignez la preuve du titulaire des droits.");
      return;
    }
    // En mode manuel, la page du document sélectionné sert de référence de dossier
    // si l'opérateur n'a pas de lien séparé vers la permission écrite.
    const evidenceUrl = rightsEvidenceUrl.trim() || (rightsEvidenceMode === "manual" ? selected.canonicalUrl : "");
    if (!evidenceUrl || rightsEvidenceDescription.trim().length < 10) {
      reject("Ajoutez une référence de preuve (ou utilisez la référence du document en mode manuel) et une description d’au moins 10 caractères.");
      return;
    }
    if (!rightsHumanAttestation) {
      setRightsMessage("Le brouillon doit être relu dans le champ « Justification préremplie », puis la case de confirmation humaine doit être cochée. Le texte est conservé ci-dessous.");
      setRightsSaveStatus("error");
      document.getElementById("bersa-rights-draft")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("bersa-rights-draft")?.focus();
      return;
    }
    if (rightsDecision === "approved" && (!rightsCommercial || !rightsDerivative)) {
      reject("Échec : confirmez explicitement les droits d’usage commercial et d’adaptation.");
      return;
    }
    setRightsBusy(true);
    setRightsSaveStatus("pending");
    setRightsMessage("Enregistrement de la décision humaine…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-review", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          dossierId: selected.dossierId, candidateId: selected.candidateId,
          decision: rightsDecision, authorization: rightsAuthorization,
          evidenceUrl, evidenceDescription: rightsEvidenceDescription.trim(),
          humanAttestationConfirmed: rightsHumanAttestation,
          commercialUseConfirmed: rightsCommercial, derivativeUseConfirmed: rightsDerivative,
          ...(selected.latestReview?.reviewId ? { supersedesReviewId: selected.latestReview.reviewId } : {}),
        }),
      });
      const result = await response.json() as { error?: string; review?: { decision: string } };
      if (!response.ok) throw new Error(result.error || "Décision non enregistrée.");
      const refreshed = await loadRightsCandidates();
      setRightsSaveStatus("success");
      setRightsMessage(
        "Réussite : décision humaine « " + (result.review?.decision ?? rightsDecision) +
        " » enregistrée et confirmée par le serveur." +
        (refreshed ? " Le registre a été actualisé." : " La décision est enregistrée, mais le rafraîchissement du registre a échoué ; utilisez « Charger les sources » pour actualiser.") +
        " L’admission au corpus reste une étape distincte."
      );
    } catch (error) {
      setRightsSaveStatus("error");
      setRightsMessage("Échec de l’enregistrement : " + (error instanceof Error ? error.message : "erreur inconnue."));
    } finally { setRightsBusy(false); }
  }

  async function saveRetrievedPageToQuarantine(candidate: RightsCandidate, contentType: string, content: string) {
    try {
      if (!content.trim() || new TextEncoder().encode(content).byteLength > 47 * 1024 * 1024) {
        setQuarantineMessage("Page affichée, mais contenu vide ou supérieur à 47 Mio : conservation automatique impossible.");
        return false;
      }
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée.");
      const response = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          dossierId: candidate.dossierId || corpusDossier,
          candidateId: candidate.candidateId || "",
          contentType,
          sourceEncoding: "text",
          acquisitionMethod: "automatic_page_capture",
          sourceUrl: candidate.canonicalUrl,
          sourceContent: content,
        }),
      });
      const result = await response.json() as {
        error?: string; characterCount?: number;
        document?: { sha256?: string; documentId?: string; candidateId?: string };
      };
      if (!response.ok) throw new Error(result.error || "Enregistrement en quarantaine refusé.");
      setWorkflowDocumentReady(true);
      if (result.document?.documentId) {
        setSelectedQuarantineDocumentIds((current) => current.includes(result.document!.documentId!)
          ? current : [...current, result.document!.documentId!]);
      }
      void loadQuarantinedDocuments(true, result.document?.candidateId || candidate.candidateId);
      setQuarantineMessage("Contenu récupéré et conservé automatiquement en quarantaine privée (" +
        (result.characterCount ?? content.length).toLocaleString() + " caractères). Exclu de l’entraînement jusqu’à validation.");
      return true;
    } catch (error) {
      setWorkflowDocumentReady(false);
      setQuarantineMessage("La page reste consultable, mais sa conservation automatique a échoué : " +
        (error instanceof Error ? error.message : "erreur inconnue") +
        ". Utilisez le téléchargement ou l’import manuel après avoir ouvert la page.");
      return false;
    }
  }

  async function saveRetrievedBinaryToQuarantine(candidate: RightsCandidate, contentType: string, blob: Blob) {
    try {
      if (!blob.size || blob.size > 47 * 1024 * 1024) throw new Error("Fichier vide ou supérieur à 47 Mio.");
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée.");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      const payload = {
        dossierId: candidate.dossierId || corpusDossier,
        candidateId: candidate.candidateId || "",
        contentType,
        sourceEncoding: "base64",
        acquisitionMethod: "automatic_download",
        sourceUrl: candidate.canonicalUrl,
        sourceContent: btoa(binary),
      };
      // Store the original first. If OCR is needed, the server creates a durable
      // pending record and the browser resumes recognition without blocking intake.
      const response = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ ...payload, mode: "store-original" }),
      });
      const result = await response.json() as {
        error?: string; characterCount?: number; extractionPending?: boolean;
        trainingEligible?: boolean;
        document?: { documentId?: string; candidateId?: string };
      };
      if (!response.ok || !result.document?.documentId) {
        throw new Error(result.error || "Conservation du document en quarantaine impossible.");
      }
      const documentId = result.document.documentId;
      setWorkflowDocumentReady(true);
      setSelectedQuarantineDocumentIds((current) =>
        current.includes(documentId) ? current : [...current, documentId]);
      void loadQuarantinedDocuments(true, result.document.candidateId || candidate.candidateId);
      if (result.extractionPending) {
        setQuarantineMessage("Original conservé immédiatement en quarantaine privée. L’OCR continue en arrière-plan ; vous pouvez passer au document suivant.");
        enqueueQuarantinedDocumentOcr(documentId, {
          document_id: documentId,
          dossier_id: payload.dossierId,
          candidate_id: payload.candidateId,
          requested_url: candidate.canonicalUrl,
          final_url: candidate.canonicalUrl,
          media_type: contentType,
          extracted_characters: 0,
          ocr_partial: false,
          extraction_pending: true,
        });
      } else {
        setQuarantineMessage("Original conservé et texte natif extrait (" +
          (result.characterCount ?? 0).toLocaleString() + " caractères). Vous pouvez poursuivre l’ajout des documents.");
      }
      return true;
    } catch (error) {
      setWorkflowDocumentReady(false);
      setQuarantineMessage("Document consultable, mais conservation automatique impossible : " +
        (error instanceof Error ? error.message : "erreur inconnue") +
        ". Le fichier original reste accessible pour un nouvel essai ou un import manuel.");
      return false;
    }
  }

  async function inspectSourceWithoutQuarantine(source: ResearchSource) {
    const requestId = ++sourceReaderRequestRef.current;
    setSelectedSource(source);
    setSourceReaderBusy(true);
    setSourceReader(null);
    setSourceContentVisible(false);
    setSourceDownloadLinks([]);
    setWorkflowDocumentReady(false);
    setQuarantineSourceUrl(source.url);
    setQuarantineMessage("Consultation du lien en lecture seule : aucune mise en quarantaine ne sera lancée…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(corpusDossier) +
        "&sourceUrl=" + encodeURIComponent(source.url) + "&quarantine=0&view=1", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (requestId !== sourceReaderRequestRef.current) return;
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Lecture du lien impossible.");
      }
      const contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
      const blob = await response.blob();
      if (!blob.size || blob.size > 47 * 1024 * 1024) throw new Error("Contenu vide ou supérieur à 47 Mio.");
      if (contentType === "application/pdf" || contentType.startsWith("image/")) {
        setSourceReader({ candidateId: "", contentType, text: "", url: URL.createObjectURL(blob) });
      } else if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth");
        const extracted = await mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() });
        setSourceReader({ candidateId: "", contentType: "text/plain", text: extracted.value, url: "" });
        setSourceContentVisible(true);
      } else if (contentType === "text/html" || contentType === "application/xhtml+xml") {
        const html = await blob.text();
        setSourceReader({ candidateId: "", contentType: "text/html", text: "", url: URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" })) });
      } else if (contentType.startsWith("text/") || contentType.includes("xml") || contentType.includes("json")) {
        setSourceReader({ candidateId: "", contentType, text: await blob.text(), url: "" });
        setSourceContentVisible(true);
      } else {
        throw new Error("Format non prévisualisable. Téléchargez le document puis utilisez l’import manuel.");
      }
      if (requestId === sourceReaderRequestRef.current) setQuarantineMessage("Lien consulté et contenu affiché en lecture seule. Rien n’a été ajouté à la quarantaine.");
    } catch (error) {
      if (requestId === sourceReaderRequestRef.current) setQuarantineMessage("Consultation sans quarantaine impossible : " + (error instanceof Error ? error.message : "erreur inconnue") + ". Vous pouvez ouvrir le site original ou télécharger le document manuellement.");
    } finally {
      if (requestId === sourceReaderRequestRef.current) setSourceReaderBusy(false);
    }
  }

  async function openSourceInReader(candidate: RightsCandidate) {
    const requestId = ++sourceReaderRequestRef.current;
    setSourceReaderBusy(true);
    setSourceReader(null);
    setSourceContentVisible(false);
    setWorkflowDocumentReady(false);
    setSourceDownloadLinks([]);
    // Ne jamais transporter la décision ou la portée juridique du document
    // précédent vers la nouvelle source sélectionnée.
    setRightsHumanAttestation(false);
    setRightsAuthorization("");
    setRightsDecision("");
    setRightsCommercial(false);
    setRightsDerivative(false);
    setRightsEvidenceUrl("");
    setRightsEvidenceDescription("");
    setRightsDetectedEvidence([]);
    setRightsDetectedRestriction(false);
    setRightsInspectionMessage("");
    setRightsSaveStatus(null);
    rightsEvidenceManuallyEdited.current = false;
    setRightsSelectedId(candidate.candidateId);
    setQuarantineMessage("");
    try {
      const { data, error } = await supabase.auth.getSession();
      if (requestId !== sourceReaderRequestRef.current) return;
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const dossierId = candidate.dossierId || corpusDossier;
      const readerUrl = "/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(dossierId) +
        (candidate.candidateId ? "&candidateId=" + encodeURIComponent(candidate.candidateId) : "&sourceUrl=" + encodeURIComponent(candidate.canonicalUrl)) +
        "&quarantine=0&view=1";
      const response = await fetch(readerUrl, {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (requestId !== sourceReaderRequestRef.current) return;
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Le contenu de cette source ne peut pas être récupéré par BERSA.");
      }
      const contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
      const encodedLinks = response.headers.get("x-bersa-download-links") || "";
      if (encodedLinks) {
        try {
          const decoded = decodeURIComponent(escape(atob(encodedLinks)));
          setSourceDownloadLinks(JSON.parse(decoded) as Array<{ url: string; label: string; format: string }>);
        } catch { setSourceDownloadLinks([]); }
      }
      const blob = await response.blob();
      if (requestId !== sourceReaderRequestRef.current) return;
      if (!blob.size || blob.size > 47 * 1024 * 1024) throw new Error("Contenu vide ou supérieur à 47 Mio.");
      if (contentType === "application/pdf" || contentType.startsWith("image/")) {
        const url = URL.createObjectURL(blob);
        setSourceReader({ candidateId: candidate.candidateId, contentType, text: "", url });
        setQuarantineSourceUrl(candidate.canonicalUrl);
        await saveRetrievedBinaryToQuarantine(candidate, contentType, blob);
      } else if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth");
        if (requestId !== sourceReaderRequestRef.current) return;
        const extracted = await mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() });
        if (requestId !== sourceReaderRequestRef.current) return;
        setSourceReader({ candidateId: candidate.candidateId, contentType: "text/plain", text: extracted.value.slice(0, 1_000_000), url: "" });
        setSourceContentVisible(true);
        setQuarantineSourceUrl(candidate.canonicalUrl);
        await saveRetrievedBinaryToQuarantine(candidate, contentType, blob);
      } else if (contentType === "text/html" || contentType === "application/xhtml+xml") {
        const html = await blob.text();
        if (requestId !== sourceReaderRequestRef.current) return;
        const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
        setSourceReader({ candidateId: candidate.candidateId, contentType: "text/html", text: "", url });
        setQuarantineSourceUrl(candidate.canonicalUrl);
        setQuarantineContentType("text/html");
        setQuarantineContent(html);
        setQuarantinePdfFile(null);
        setQuarantineMessage("Page complète récupérée. Conservation automatique en quarantaine…");
        await saveRetrievedPageToQuarantine(candidate, "text/html", html);
      } else if (contentType.startsWith("text/") || contentType.includes("xml") || contentType.includes("json")) {
        const text = await blob.text();
        if (requestId !== sourceReaderRequestRef.current) return;
        setSourceReader({ candidateId: candidate.candidateId, contentType, text: text.slice(0, 1_000_000), url: "" });
        setSourceContentVisible(true);
        setQuarantineSourceUrl(candidate.canonicalUrl);
        setQuarantineContentType(contentType);
        setQuarantineContent(text);
        setQuarantinePdfFile(null);
        setQuarantineMessage("Contenu complet récupéré. Conservation automatique en quarantaine…");
        await saveRetrievedPageToQuarantine(candidate, contentType, text);
      } else {
        throw new Error("Le site a fourni un format qui ne peut pas être prévisualisé ici. Utilisez « Site d’origine » ou téléchargez le fichier.");
      }
    } catch (error) {
      if (requestId !== sourceReaderRequestRef.current) return;
      const detail = error instanceof Error ? error.message : "Ouverture du document impossible.";
      // Même si le proxy BERSA ne peut pas récupérer cette source, tenter son affichage
      // direct dans le lecteur isolé et conserver l'extrait fourni par le moteur.
      // Ne pas remplacer le site original par un faux aperçu composé d'un simple
      // extrait. Laisser le lecteur afficher l'URL réelle et proposer son ouverture
      // externe lorsque le serveur distant interdit l'intégration en iframe.
      setSourceReader(null);
      setSourceContentVisible(false);
      setWorkflowDocumentReady(false);
      setQuarantineMessage("Le chargement intégré a échoué : " + detail + " Ouvrez le lien original. Les actions d’acquisition apparaîtront lorsque le contenu sera affiché.");
    } finally {
      if (requestId === sourceReaderRequestRef.current) setSourceReaderBusy(false);
    }
  }

  async function downloadSelectedSourceDocument(candidateIdOverride = rightsSelectedId, saveToSpace = true, downloadToDevice = true, sourceUrlOverride = "") {
    const selectedCandidate = sourceUrlOverride ? undefined : rightsCandidates.find((item) => item.candidateId === candidateIdOverride);
    const selected = selectedCandidate || (sourceUrlOverride ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: sourceUrlOverride,
      title: sourceUrlOverride.split("/").pop() || "document", provider: "Lien de téléchargement détecté", excerpt: "",
      status: "discovered", latestReview: null,
    } as RightsCandidate : selectedSource ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: selectedSource.url,
      title: selectedSource.title, provider: "URL directe", excerpt: selectedSource.excerpt,
      status: "discovered", latestReview: null,
    } as RightsCandidate : undefined);
    if (!selected || sourceDownloadBusy) return;
    let downloadedSuccessfully = false;
    let quarantinedSuccessfully = false;
    let humanActionRequired = false;
    let quarantinedDocumentId = "";
    let quarantinedOcrPending = false;
    let downloadedName = "document";
    let pageCapturedAsDocx = false;
    let pageQuarantineDocumentId = "";
    setSourceDownloadBusy(true);
    setWorkflowDocumentReady(false);
    setDownloadReady(null);
    setDownloadFallbackUrl("");
    setQuarantineMessage("Récupération du document…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const downloadUrl = "/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(selected.dossierId || corpusDossier) +
        (selected.candidateId ? "&candidateId=" + encodeURIComponent(selected.candidateId) : "&sourceUrl=" + encodeURIComponent(selected.canonicalUrl)) +
        "&quarantine=" + (saveToSpace ? "1" : "0") + "&view=1" + (saveToSpace ? "&capture=docx" : "");
      const response = await fetch(downloadUrl, {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Téléchargement direct impossible (HTTP " + response.status + ").");
      }
      if (response.headers.get("x-bersa-human-action-required") === "1") {
        humanActionRequired = true;
        setWorkflowDocumentReady(false);
        throw new Error("Ce site exige un clic ou une vérification humaine. Ouvrez « Site original », effectuez le contrôle, téléchargez le vrai document, puis importez-le dans la zone prévue.");
      }
      let contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
      let blob = await response.blob();
      const resolvedSourceUrl = response.headers.get("x-bersa-source-url") || selected.canonicalUrl;
      if (saveToSpace && (contentType.startsWith("text/") || contentType.includes("xml") || contentType === "application/json" || contentType.endsWith("+json"))) {
        setQuarantineMessage("Conversion de la page Web en document Word puis enregistrement en quarantaine…");
        const wordBlob = await createBersaWebPageDocx(await blob.text(), selected.title, resolvedSourceUrl, contentType);
        const wordBytes = new Uint8Array(await wordBlob.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < wordBytes.length; offset += 0x8000) binary += String.fromCharCode(...wordBytes.subarray(offset, offset + 0x8000));
        const { data: authData, error: authError } = await supabase.auth.getSession();
        const authToken = authData.session?.access_token;
        if (authError || !authToken) throw new Error("Session expirée avant l'enregistrement du document Word.");
        const quarantineResponse = await fetch("/api/bersa-corpus-document-quarantine", {
          method: "POST", headers: { authorization: "Bearer " + authToken, "content-type": "application/json" },
          body: JSON.stringify({
            dossierId: selected.dossierId || corpusDossier, candidateId: selected.candidateId || "",
            sourceUrl: resolvedSourceUrl, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            sourceEncoding: "base64", sourceContent: btoa(binary), acquisitionMethod: "automatic_page_capture",
          }),
        });
        const quarantineResult = await quarantineResponse.json().catch(() => ({})) as {
          error?: string;
          status?: string;
          document?: { documentId?: string; document_id?: string; sha256?: string };
          characterCount?: number;
          trainingEligible?: boolean;
        };
        if (!quarantineResponse.ok) throw new Error(quarantineResult.error || "La conversion Word a réussi, mais la mise en quarantaine a échoué.");
        const savedDocumentId = quarantineResult.document?.documentId || quarantineResult.document?.document_id || "";
        const savedSha256 = quarantineResult.document?.sha256 || "";
        if (!savedDocumentId || !/^[a-f0-9]{64}$/i.test(savedSha256)
          || !Number.isFinite(quarantineResult.characterCount) || Number(quarantineResult.characterCount) < 200
          || !["quarantined", "validated"].includes(quarantineResult.status || "")) {
          throw new Error("Le serveur n’a pas confirmé l’identifiant, l’empreinte SHA-256 et l’extraction complète du document Word. La quarantaine n’est pas déclarée réussie.");
        }
        pageCapturedAsDocx = true;
        pageQuarantineDocumentId = savedDocumentId;
        blob = wordBlob;
        contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      }
      const quarantineSupportedTypes = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "text/csv", "text/markdown", "text/tab-separated-values", "image/png", "image/jpeg"];
      const canQuarantine = quarantineSupportedTypes.includes(contentType);
      if (!blob.size || blob.size > 47 * 1024 * 1024) throw new Error("Document vide ou supérieur à 47 Mio.");
      setQuarantineSourceUrl(resolvedSourceUrl);
      const disposition = response.headers.get("content-disposition") || "";
      const declaredName = pageCapturedAsDocx ? "" : disposition.match(/filename="([^"]+)"/i)?.[1];
      const extension = contentType === "application/pdf" ? ".pdf"
        : contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx"
        : contentType === "text/html" || contentType === "application/xhtml+xml" ? ".html"
        : contentType.includes("xml") ? ".xml" : contentType === "text/csv" ? ".csv" : contentType === "text/markdown" ? ".md" : contentType === "text/tab-separated-values" ? ".tsv" : contentType === "text/plain" ? ".txt" : contentType === "image/png" ? ".png" : contentType === "image/jpeg" ? ".jpg" : ".bin";
      const fileName = declaredName || ((selected.title || "document-bersa").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 70) || "document-bersa") + extension;
      downloadedName = fileName;
      if (contentType === "application/pdf" || contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        setQuarantineContentType(contentType);
        setQuarantinePdfFile(new File([blob], fileName, { type: contentType }));
        setQuarantineContent("");
      } else if (contentType === "image/png" || contentType === "image/jpeg") {
        setQuarantineContentType(contentType);
        setQuarantineContent("");
        setQuarantinePdfFile(new File([blob], fileName, { type: contentType }));
      } else if (canQuarantine) {
        const normalizedType = contentType === "application/xhtml+xml" ? "text/html" : contentType === "text/xml" ? "application/xml" : contentType;
        setQuarantineContentType(normalizedType);
        setQuarantineContent(await blob.text());
        setQuarantinePdfFile(null);
      } else {
        setQuarantineContentType(contentType);
        setQuarantineContent("");
        setQuarantinePdfFile(null);
      }
      const objectUrl = downloadToDevice ? URL.createObjectURL(blob) : "";
      if (downloadToDevice) {
        const downloadAnchor = document.createElement("a");
        downloadAnchor.href = objectUrl;
        downloadAnchor.download = fileName;
        downloadAnchor.rel = "noopener";
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        downloadedSuccessfully = true;
        setDownloadReady({ url: objectUrl, name: fileName });
      }
      setDownloadFallbackUrl("");

      // Le serveur conserve l'original et son extraction dans la même requête
      // que le téléchargement. Seuls les documents scannés nécessitent un OCR navigateur.
      const serverQuarantineStatus = pageCapturedAsDocx ? "quarantined" : response.headers.get("x-bersa-quarantine-status") || "failed";
      const serverQuarantineError = pageCapturedAsDocx ? "" : response.headers.get("x-bersa-quarantine-error") || "";
      if (serverQuarantineStatus === "quarantined") {
        quarantinedSuccessfully = true;
        quarantinedDocumentId = pageCapturedAsDocx ? pageQuarantineDocumentId : response.headers.get("x-bersa-quarantine-document-id") || "";
        quarantinedOcrPending = response.headers.get("x-bersa-quarantine-ocr-pending") === "1";
      } else if (saveToSpace && !canQuarantine) {
        throw new Error("Ce fichier a été téléchargé dans son format original. Son type (" + contentType + ") n'est pas encore extractible pour l'archivage documentaire BERSA.");
      } else if (saveToSpace && serverQuarantineStatus === "ocr-required"
        && (contentType === "application/pdf" || contentType === "image/png" || contentType === "image/jpeg")) {
        throw new Error(serverQuarantineError || "Conservation de l’original en quarantaine impossible.");
      } else if (saveToSpace) {
        throw new Error(serverQuarantineError || "Le fichier a été téléchargé, mais sa conservation privée n’a pas abouti.");
      }
      if (saveToSpace) {
        quarantinedSuccessfully = true;
        setWorkflowDocumentReady(true);
        if (quarantinedDocumentId) setSelectedQuarantineDocumentIds((current) => current.includes(quarantinedDocumentId) ? current : [...current, quarantinedDocumentId]);
        // Ne pas reproposer le même fichier comme import manuel après une
        // quarantaine automatique réussie.
        setQuarantinePdfFile(null);
        setQuarantineContent("");
        const quarantineListLoaded = await loadQuarantinedDocuments(true, selected.candidateId);
        setQuarantineMessage(quarantinedOcrPending
          ? "Original conservé. OCR en arrière-plan ; vous pouvez continuer."
          : quarantineListLoaded
            ? "Document conservé en quarantaine."
            : "Document conservé. Actualisez la liste si nécessaire.");

      } else {
        setWorkflowDocumentReady(downloadedSuccessfully || quarantinedSuccessfully);
        setQuarantineMessage("Téléchargé : OUI · " + fileName + ". Quarantaine à terminer à l’étape 2.");
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "erreur inconnue.";
      if (humanActionRequired) {
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        // Le téléchargement doit être effectué par l’utilisateur sur le site
        // source ; il pourra ensuite sélectionner ce fichier à l’étape 2.
        setWorkflowDocumentReady(false);
        setQuarantineMessage("Téléchargement BERSA : non effectué (intervention du site requise). Après téléchargement manuel, ajoutez le fichier à l’étape 2.");
      } else if (downloadedSuccessfully) {
        setDownloadFallbackUrl("");
        if (quarantinedSuccessfully) {
          setQuarantineMessage("Document téléchargé et conservé en quarantaine privée. Le registre n’a pas pu être actualisé automatiquement : utilisez « Charger les sources ». " + detail + " Le fichier téléchargé reste disponible : " + downloadedName + ".");
        } else {
          // Le téléchargement est réel : autoriser l’étape 2 pour reprendre
          // exactement ce fichier et terminer manuellement sa quarantaine.
          setWorkflowDocumentReady(true);
          setQuarantineMessage("Téléchargé : " + downloadedName + ". Quarantaine automatique non terminée. Reprise manuelle à l’étape 2. " + detail);
        }
      } else if (!downloadToDevice) {
        setWorkflowDocumentReady(false);
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        setQuarantineMessage("Téléchargement réel : NON. " + detail);
      } else {
        setWorkflowDocumentReady(false);
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        const requiresManualAccess = /HTTP (?:401|403)|captcha|vérification humaine|login|access denied/i.test(detail);
        setQuarantineMessage(requiresManualAccess
          ? "Téléchargement réel : NON · accès manuel requis. Ajoutez le fichier à l’étape 2 après l’avoir téléchargé depuis le site."
          : "Téléchargement réel : NON. Vous pouvez ajouter un fichier à l’étape 2. " + detail);
      }
    } finally { setSourceDownloadBusy(false); }
  }

  async function quarantineSelectedDocument() {
    const registered = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    const manualSourceUrl = quarantineSourceUrl.trim();
    const selected = ((quarantinePdfFile || quarantineContent.trim()) && /^https:\/\//i.test(manualSourceUrl) ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: manualSourceUrl,
      title: quarantinePdfFile?.name || "Document ajouté manuellement",
      provider: "Import manuel utilisateur", excerpt: "Document fourni manuellement avec sa provenance déclarée.",
      status: "discovered", latestReview: null,
    } as RightsCandidate : registered) || (selectedSource ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: selectedSource.url,
      title: selectedSource.title, provider: "URL ouverte manuellement", excerpt: selectedSource.excerpt,
      status: "discovered", latestReview: null,
    } as RightsCandidate : undefined);
    if (!selected || quarantineBusy) return;
    const isPdf = quarantineContentType === "application/pdf";
    const isImage = quarantineContentType === "image/png" || quarantineContentType === "image/jpeg";
    const isDocx = quarantineContentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const isBinaryFile = Boolean(quarantinePdfFile);
    if (isBinaryFile ? !quarantinePdfFile : !quarantineContent.trim()) {
      setQuarantineMessage(isBinaryFile ? "Sélectionnez le fichier original PDF, Word ou image." : "Collez le texte intégral ou le contenu HTML/XML du document vérifié.");
      return;
    }
    if (isBinaryFile ? (quarantinePdfFile?.size ?? 0) > 47 * 1024 * 1024 : new TextEncoder().encode(quarantineContent).byteLength > 47 * 1024 * 1024) {
      setQuarantineMessage("Document trop volumineux : maximum 47 Mio.");
      return;
    }
    setQuarantineBusy(true);
    setQuarantineMessage("Extraction et conservation privée en cours…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      let sourceContent = quarantineContent;
      if (isBinaryFile && quarantinePdfFile) {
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
          dossierId: selected.dossierId,
          candidateId: selected.candidateId,
          contentType: quarantineContentType,
          sourceEncoding: isBinaryFile ? "base64" : "text",
          acquisitionMethod: isBinaryFile ? "manual_file_upload" : "manual_text",
          sourceUrl: quarantineSourceUrl || selected.canonicalUrl,
          sourceContent,
        }),
      });
      let result = await response.json() as {
        error?: string; characterCount?: number; extractionPending?: boolean;
        document?: { sha256?: string; documentId?: string; candidateId?: string }; ocrRequired?: boolean;
      };
      if (!response.ok && result.ocrRequired && (isPdf || isImage) && quarantinePdfFile) {
        const retry = await fetch("/api/bersa-corpus-document-quarantine", {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({
            dossierId: selected.dossierId, candidateId: selected.candidateId,
            contentType: quarantineContentType, sourceEncoding: "base64",
            acquisitionMethod: "manual_file_upload",
            sourceUrl: quarantineSourceUrl || selected.canonicalUrl, sourceContent,
            mode: "store-original",
          }),
        });
        result = await retry.json() as typeof result;
        if (!retry.ok) throw new Error(result.error || "Conservation de l’original impossible.");
      } else if (!response.ok) throw new Error(result.error || "Mise en quarantaine impossible.");
      setWorkflowDocumentReady(true);
      if (result.document?.documentId) {
        setSelectedQuarantineDocumentIds((current) => current.includes(result.document!.documentId!) ? current : [...current, result.document!.documentId!]);
      }
      void loadQuarantinedDocuments(true, result.document?.candidateId || selected.candidateId);
      if (result.extractionPending && result.document?.documentId) {
        enqueueQuarantinedDocumentOcr(result.document.documentId, {
          document_id: result.document.documentId,
          dossier_id: selected.dossierId,
          candidate_id: result.document.candidateId || selected.candidateId,
          requested_url: selected.canonicalUrl,
          final_url: selected.canonicalUrl,
          media_type: quarantineContentType,
          extracted_characters: 0,
          ocr_partial: false,
          extraction_pending: true,
        });
        setQuarantineMessage("Original conservé. OCR en arrière-plan ; vous pouvez continuer.");
      } else {
        setQuarantineMessage("Document conservé en quarantaine.");
      }
      setQuarantineContent("");
      setQuarantinePdfFile(null);
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Mise en quarantaine impossible.");
    } finally {
      setQuarantineBusy(false);
    }
  }

  async function loadQuarantinedDocuments(quiet = false, candidateIdToSelect = ""): Promise<boolean> {
    setQuarantineListBusy(true);
    if (!quiet) setQuarantineMessage("Lecture de tous les dossiers de quarantaine…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const dossierIds = ["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"];
      // Une panne réseau sur un seul dossier ne doit pas faire disparaître
      // les documents déjà récupérés dans les neuf autres dossiers.
      const responses = await Promise.all(dossierIds.map(async (dossierId) => {
        try {
          const response = await fetch("/api/bersa-corpus-document-quarantine?dossierId=" + encodeURIComponent(dossierId) + "&limit=100", {
            headers: { authorization: "Bearer " + token }, cache: "no-store",
            signal: AbortSignal.timeout(20_000),
          });
          const result = await response.json().catch(() => ({})) as { error?: string; documents?: QuarantineDocument[] };
          if (!response.ok) throw new Error(result.error || "HTTP " + response.status);
          return { dossierId, documents: result.documents ?? [], error: "" };
        } catch (cause) {
          return { dossierId, documents: [] as QuarantineDocument[], error: cause instanceof Error ? cause.message : "Erreur réseau" };
        }
      }));
      const successfulResponses = responses.filter((item) => !item.error);
      const failedDossiers = responses.filter((item) => item.error);
      if (!successfulResponses.length) {
        throw new Error("Aucun dossier de quarantaine n’a pu être actualisé. Vos documents déjà enregistrés restent conservés ; réessayez l’actualisation.");
      }
      const sortedDocuments = responses.flatMap((item) => item.documents).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      // A completed OCR version supersedes the pending placeholder for the same
      // original file. Keep one visible row while retaining both audit records.
      const latestByOriginal = new Map<string, QuarantineDocument>();
      for (const item of sortedDocuments) {
        const key = item.original_storage_path || item.document_id;
        if (!latestByOriginal.has(key)) latestByOriginal.set(key, item);
      }
      const documents = [...latestByOriginal.values()];
      setQuarantineDocuments(documents);
      if (failedDossiers.length) {
        setQuarantineMessage("Liste partiellement actualisée : " + documents.length + " document(s) affiché(s). Dossiers temporairement indisponibles : " +
          failedDossiers.map((item) => item.dossierId).join(", ") + ". Vos fichiers restent conservés ; utilisez Actualiser pour réessayer.");
      }
      // Resume every durable pending/partial OCR item in a single-file queue.
      // If the app was closed, the original is still stored and this list rebuilds the queue.
      for (const item of documents) {
        if (item.extraction_pending === true || (item.ocr_partial === true && item.extraction_pending !== false)) {
          enqueueQuarantinedDocumentOcr(item.document_id, item);
        }
      }
      if (candidateIdToSelect) {
        const matchingDocument = documents.find((document) => document.candidate_id === candidateIdToSelect);
        if (matchingDocument) setSelectedQuarantineDocumentIds((current) => current.includes(matchingDocument.document_id) ? current : [...current, matchingDocument.document_id]);
      }
      setQuarantinePreview(null);
      if (!quiet) setQuarantineMessage(documents.length + " document(s) conservé(s) · " + documents.filter((document) => document.extracted_characters >= 200 && document.ocr_partial !== true && document.extraction_pending !== true).length + " extraction(s) techniquement complète(s).");
      return true;
    } catch (error) {
      if (!quiet) setQuarantineMessage(error instanceof Error ? error.message : "Lecture de la quarantaine impossible.");
      return false;
    } finally { setQuarantineListBusy(false); }
  }

  function downloadQuarantinedText() {
    if (!quarantinePreview?.content) return;
    const blob = new Blob([quarantinePreview.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const name = "bersa-texte-extrait-" + quarantinePreview.document.sha256.slice(0, 12) + ".txt";
    if (downloadReady?.url) URL.revokeObjectURL(downloadReady.url);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setDownloadReady({ url, name });
  }

  async function downloadQuarantinedOriginal(documentId: string) {
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-quarantine?documentId=" + encodeURIComponent(documentId) + "&original=1", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || "Fichier original indisponible.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const disposition = response.headers.get("content-disposition") || "";
      const originalName = disposition.match(/filename="([^"]+)"/i)?.[1] || "bersa-document-original";
      const link = document.createElement("a");
      link.href = url;
      link.download = originalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setQuarantineMessage("Fichier original récupéré depuis le stockage privé.");
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Téléchargement du fichier original impossible.");
    }
  }

  function enqueueQuarantinedDocumentOcr(
    documentId: string,
    sourceOverride?: Pick<QuarantineDocument, "document_id" | "dossier_id" | "candidate_id" | "requested_url" | "final_url" | "media_type" | "extracted_characters" | "ocr_partial" | "extraction_pending" | "acquisition_method">,
  ) {
    if (quarantineOcrQueuedIdsRef.current.has(documentId)) return;
    quarantineOcrQueuedIdsRef.current.add(documentId);
    const task = quarantineOcrQueueRef.current.then(() =>
      retryQuarantinedDocumentOcr(documentId, sourceOverride));
    quarantineOcrQueueRef.current = task.then(
      () => { quarantineOcrQueuedIdsRef.current.delete(documentId); },
      () => { quarantineOcrQueuedIdsRef.current.delete(documentId); },
    );
  }

  async function retryQuarantinedDocumentOcr(
    documentId: string,
    sourceOverride?: Pick<QuarantineDocument, "document_id" | "dossier_id" | "candidate_id" | "requested_url" | "final_url" | "media_type" | "extracted_characters" | "ocr_partial" | "extraction_pending" | "acquisition_method">,
  ) {
    const source = sourceOverride || quarantineDocuments.find((item) => item.document_id === documentId);
    if (!source || (source.ocr_partial !== true && source.extraction_pending !== true && Number(source.extracted_characters) >= 200)
      || (source.media_type !== "application/pdf" && !source.media_type.startsWith("image/"))) {
      setQuarantineMessage("La reprise OCR est réservée aux PDF et images signalés comme partiels.");
      return;
    }
    setQuarantineOcrRetryBusy(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const originalResponse = await fetch(
        "/api/bersa-corpus-document-quarantine?documentId=" + encodeURIComponent(documentId) + "&original=1",
        { headers: { authorization: "Bearer " + token }, cache: "no-store" },
      );
      if (!originalResponse.ok) {
        const failure = await originalResponse.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Original conservé introuvable.");
      }
      const originalBlob = await originalResponse.blob();
      if (!originalBlob.size || originalBlob.size > 47 * 1024 * 1024) {
        throw new Error("L’original dépasse la limite de 47 Mio ou est vide.");
      }
      const file = new File([originalBlob], "bersa-source-original", { type: source.media_type });
      const ocr = await runBersaDocumentOcr(file, {
        maximumBytes: 47 * 1024 * 1024,
        maximumPdfPages: 300,
        maximumImageDimension: 1400,
        onProgress: (progress, status) =>
          setQuarantineMessage("Reprise OCR · " + status + " · " + Math.round(progress * 100) + " %"),
      });
      if (ocr.text.trim().length < 200 || ocr.pagesScanned < 1) {
        throw new Error("OCR insuffisant : au moins 200 caractères et une page traitée sont nécessaires.");
      }
      const bytes = new Uint8Array(await originalBlob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      const retry = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          dossierId: source.dossier_id,
          candidateId: source.candidate_id,
          contentType: source.media_type,
          sourceEncoding: "base64",
          acquisitionMethod: source.acquisition_method || "unknown",
          sourceUrl: source.final_url,
          sourceContent: btoa(binary),
          completedPendingDocumentId: documentId,
          ocrText: ocr.text,
          ocrPagesScanned: ocr.pagesScanned,
          ocrTotalPages: ocr.totalPages,
          ocrPartial: ocr.warnings.some((warning) => /limité aux|limité au plafond|peut être incomplet|interrompu/i.test(warning)),
            ocrWarnings: ocr.warnings,
        }),
      });
      const result = await retry.json() as {
        error?: string;
        document?: { documentId?: string; candidateId?: string };
        trainingEligible?: boolean;
        ocrPartial?: boolean;
      };
      if (!retry.ok || !result.document?.documentId) {
        throw new Error(result.error || "Enregistrement du nouvel OCR impossible.");
      }
      setSelectedQuarantineDocumentIds((current) => [
        ...current.filter((id) => id !== documentId),
        ...(current.includes(result.document!.documentId!) ? [] : [result.document!.documentId!]),
      ]);
      await loadQuarantinedDocuments(true, source.candidate_id);
      setQuarantineMessage(result.trainingEligible
        ? "Nouvelle extraction complète conservée. Le document peut maintenant passer aux contrôles techniques et de droits."
        : "Nouvelle extraction conservée, mais elle reste partielle ou non admissible. L’original précédent a été préservé.");
      await openQuarantinedDocument(result.document.documentId);
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Reprise OCR impossible.");
    } finally {
      setQuarantineOcrRetryBusy(false);
    }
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

  async function runMainDocumentSearch() {
    const query = documentSearchQuery.trim();
    if (query.length < 3 || documentSearchBusy) return;
    setWorkflowStep(1);
    setWorkflowDocumentReady(false);
    setRightsSelectedId("");
    setSelectedSource(null);
    setSourceReader(null);
    setSourceContentVisible(false);
    setDownloadReady(null);
    setDownloadFallbackUrl("");
    setSelectedQuarantineDocumentIds([]);
    setQualityReport([]);
    setCorpusIntegrationResult(null);
    setQuarantineMessage("");
    setDocumentSearchBusy(true);
    setDocumentSearchSources([]);
    setDocumentSearchWarnings([]);
    setDocumentSearchGoogleUrl("");
    try {
      const ok = await loadRightsCandidates(query);
      if (!ok) setDocumentSearchWarnings(["La recherche n’a pas abouti. Vérifiez votre connexion et votre accès opérateur."]);
    } catch (error) {
      setDocumentSearchWarnings([error instanceof Error ? error.message : "La recherche documentaire est momentanément indisponible."]);
    } finally {
      setDocumentSearchBusy(false);
    }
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

  async function validateSelectedQuarantineDocuments() {
    if (!selectedQuarantineDocumentIds.length || qualityBusy) return;
    setQualityBusy(true);
    setQualityReport([]);
    setHumanIndexApproval(false);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const report = await Promise.all(selectedQuarantineDocumentIds.map(async (documentId) => {
        try {
          const response = await fetch("/api/bersa-corpus-document-quarantine?documentId=" + encodeURIComponent(documentId), {
            headers: { authorization: "Bearer " + token }, cache: "no-store",
          });
          const result = await response.json() as { error?: string; integrityVerified?: boolean; originalIntegrityVerified?: boolean; document?: {
            documentId?: string; dossierId?: string; candidateId?: string; requestedUrl?: string; finalUrl?: string;
            mediaType?: string; sha256?: string; extractionStatus?: string; trainingEligible?: boolean;
            ocrPartial?: boolean; extractionPending?: boolean; extractedCharacters?: number; ocrPagesScanned?: number;
          }; content?: string };
          if (!response.ok || !result.document || typeof result.content !== "string") throw new Error(result.error || "Document illisible.");
          const content = result.content.trim();
          const metadata = result.document;
          const metadataProblems: string[] = [];
          if (content.length < 200) metadataProblems.push(
            metadata.mediaType === "text/html" || metadata.mediaType === "application/xhtml+xml"
              ? "page HTML trop courte : notice ou redirection, récupérer le texte intégral"
              : "texte inférieur à 200 caractères exploitables",
          );
          if (metadata.ocrPartial === true) metadataProblems.push("OCR partiel : reprendre la reconnaissance du document original");
          if (metadata.extractionPending === true) metadataProblems.push("OCR encore en attente : attendre la fin de l’extraction");
          if (content.length > 500_000) metadataProblems.push("texte supérieur à 500 000 caractères");
          if (result.integrityVerified !== true) metadataProblems.push("empreinte du texte non confirmée par le serveur");
          if (result.originalIntegrityVerified !== true) metadataProblems.push("empreinte du fichier original non confirmée");
          if (metadata.documentId !== documentId) metadataProblems.push("identifiant documentaire incohérent");
          if (metadata.extractionStatus !== "quarantined") metadataProblems.push("état de quarantaine inattendu");
          if (typeof metadata.dossierId !== "string" || !metadata.dossierId.trim()) metadataProblems.push("dossier absent");
          // L’identifiant candidat est une clé de provenance, pas une empreinte.
          // Le serveur contrôle déjà son format et son chemin de stockage privé.
          if (typeof metadata.candidateId !== "string" || !metadata.candidateId.trim()) metadataProblems.push("référence de provenance absente");
          if (typeof metadata.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(metadata.sha256)) metadataProblems.push("empreinte SHA-256 mal formée");
          if (typeof metadata.requestedUrl !== "string" || !metadata.requestedUrl.trim()) metadataProblems.push("source d’origine absente");
          if (typeof metadata.finalUrl !== "string" || !metadata.finalUrl.trim()) metadataProblems.push("adresse finale absente");
          if (typeof metadata.mediaType !== "string" || !metadata.mediaType.trim()) metadataProblems.push("type de fichier absent");
          if (metadataProblems.length) return { documentId, title: documentId, valid: false,
            detail: metadataProblems.join(" · ") };
          const markResponse = await fetch("/api/bersa-corpus-document-quarantine?action=validate", {
            method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
            body: JSON.stringify({ documentId }), cache: "no-store",
          });
          const marked = await markResponse.json() as { error?: string; integrityVerified?: boolean; humanAuthorizationRequired?: boolean };
          if (!markResponse.ok || marked.integrityVerified !== true) throw new Error(marked.error || "Validation technique impossible.");
          return { documentId, title: documentId, valid: true,
            detail: content.length.toLocaleString() + " caractères · original conservé · empreintes SHA-256 vérifiées · extraction complète" };
        } catch (cause) {
          return { documentId, title: documentId, valid: false,
            detail: cause instanceof Error ? cause.message : "Vérification impossible" };
        }
      }));
      setQualityReport(report);
      // La vérification technique ne vaut jamais consentement humain à l’indexation.
      // Une action distincte et explicite est exigée dans l’étape suivante.
      setHumanIndexApproval(false);
      setWorkflowStep(3);
    } catch (cause) {
      setQuarantineMessage(cause instanceof Error ? cause.message : "Vérification documentaire impossible.");
    } finally { setQualityBusy(false); }
  }

  async function integrateSelectedQuarantineDocuments() {
    if (corpusIntegrationBusy || !selectedQuarantineDocumentIds.length || !humanIndexApproval || qualityReport.some((item) => !item.valid)) return;
    setCorpusIntegrationBusy(true);
    setCorpusMessage("");
    setCorpusIntegrationResult(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({
          mode: "archive",
          collectionId: corpusId.trim() || "bersa-general-20261216",
          documentIds: selectedQuarantineDocumentIds,
          humanConfirmed: true,
        }),
      });
      const result = await response.json() as {
        error?: string; humanAuthorizationRecorded?: boolean; archivedCount?: number; alreadyIndexedCount?: number;
        dossierCount?: number; collectionId?: string; trainingEligible?: boolean; indexed?: boolean; trainingPreparedCount?: number;
        trainingPendingRightsCount?: number; trainingCorpusTotalRecords?: number;
        trainingImportErrors?: Array<{ dossierId: string; error: string }>;
        documents?: Array<{ documentId: string; title: string; dossierId: string; sourceUrl?: string; finalUrl?: string }>;
      };
      if (!response.ok || result.indexed !== true || result.humanAuthorizationRecorded !== true) {
        throw new Error(result.error || "Indexation dans le corpus BERSA-LM impossible.");
      }
      setCorpusIntegrationResult({
        accepted: result.archivedCount || 0,
        alreadyIndexed: result.alreadyIndexedCount || 0,
        groups: result.dossierCount || 0,
        corpusId: result.collectionId || corpusId.trim() || "bersa-general-20261216",
        trainingPrepared: result.trainingPreparedCount || 0,
        trainingTotal: result.trainingCorpusTotalRecords || 0,
        rightsPending: result.trainingPendingRightsCount || 0,
        trainingImportErrors: Array.isArray(result.trainingImportErrors) ? result.trainingImportErrors : [],
        documents: result.documents || [],
      });
      setWorkflowStep(5);
      setCorpusMessage("");
    } catch (cause) {
      setCorpusMessage(cause instanceof Error ? cause.message : "Indexation dans le corpus BERSA-LM impossible.");
    } finally {
      setCorpusIntegrationBusy(false);
    }
  }

  const selectedWorkflowCandidate = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
  const dossierLabel = (id: string) => ({
    general: "Général / à préciser", education: "Éducation", science: "Sciences",
    mathematics: "Mathématiques", "law-governance": "Droit et gouvernance",
    "history-culture": "Histoire et culture", technology: "Technologie",
    "economy-development": "Économie et développement", health: "Santé",
    environment: "Environnement",
  } as Record<string, string>)[id] || "À classer";
  function returnToSearchStep() {
    if (!sourceDownloadBusy) setWorkflowStep(1);
  }

  async function shareSelectedSource(source: ResearchSource) {
    const shareData = { title: source.title, text: source.excerpt || source.title, url: source.url };
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share(shareData);
      } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(source.url);
        setQuarantineMessage("Lien de la source copié.");
      } else {
        window.open(source.url, "_blank", "noopener,noreferrer");
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        setQuarantineMessage("Le partage n’a pas abouti. Utilisez le lien de la source.");
      }
    }
  }

  function openSearchResult(source: ResearchSource) {
    const candidate = rightsCandidates.find((item) => item.canonicalUrl === source.url);
    setSelectedSource(source);
    setSourceContentVisible(false);
    setQuarantineSourceUrl(source.url);
    setQuarantinePdfFile(null);
    setQuarantineContent("");
    setQuarantineContentType("text/html");
    setWorkflowDocumentReady(false);
    setSourceReader(null);
    setQuarantineMessage("");
    setRightsSelectedId(candidate?.candidateId || "");
    setWorkflowStep(1);
    const sourceToOpen = candidate || {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: source.url,
      title: source.title, provider: "URL directe", excerpt: source.excerpt,
      status: "discovered", latestReview: null,
    } as RightsCandidate;
    void openSourceInReader(sourceToOpen);
  }

  function showQuarantineStep() {
    if (sourceDownloadBusy || !workflowDocumentReady) return;
    setWorkflowStep(2);
    void loadQuarantinedDocuments(true);
  }

  const workflowLabels = ["Recherche", "Quarantaine", "Vérification", "Intégration", "Résultat"];

  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 px-3 py-4 sm:px-5">
      <nav aria-label="Progression documentaire" className="rounded-2xl border bg-white p-3 shadow-sm">
        <ol className="grid grid-cols-5 gap-1.5">
          {workflowLabels.map((label, index) => {
            const number = index + 1;
            const active = workflowStep === number;
            const complete = workflowStep > number;
            return <li key={label}>
              <button type="button" aria-current={active ? "step" : undefined}
                onClick={() => { if (number < workflowStep) setWorkflowStep(number); }}
                disabled={number >= workflowStep}
                className={"flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-semibold sm:text-xs " + (active ? "bg-blue-700 text-white" : complete ? "bg-blue-50 text-blue-800" : "bg-slate-50 text-slate-400")}>
                <span className={"flex size-6 items-center justify-center rounded-full bg-white text-[11px] " + (active ? "text-blue-700" : "text-slate-600")}>{complete ? "✓" : number}</span>
                <span>{label}</span>
              </button>
            </li>;
          })}
        </ol>
      </nav>

      {workflowStep === 1 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex justify-center pb-1" aria-label="Recherche Google">
          <img src="https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_92x30dp.png" alt="Google" width="92" height="30" className="h-[30px] w-[92px] object-contain" />
        </div>
        <form role="search" className="relative w-full" onSubmit={(event) => { event.preventDefault(); void runMainDocumentSearch(); }}>
          <input type="search" inputMode="search" enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
            aria-label="Rechercher un document" value={documentSearchQuery}
            onChange={(event) => setDocumentSearchQuery(event.target.value)}
            placeholder="Rechercher un document ou saisir une URL" maxLength={300}
            className="h-14 w-full min-w-0 rounded-full border border-slate-300 bg-white py-3 pl-5 pr-16 text-base text-slate-900 shadow-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100" />
          <Button type="submit" disabled={documentSearchBusy || documentSearchQuery.trim().length < 3}
            aria-label="Rechercher" title="Rechercher"
            className="absolute right-1.5 top-1/2 size-11 -translate-y-1/2 rounded-full bg-blue-700 p-0 text-white shadow-sm hover:bg-blue-800 disabled:opacity-50">
            {documentSearchBusy ? <LoaderCircle className="size-5 animate-spin" /> : <Search className="size-5" />}
          </Button>
        </form>
        {rightsMessage && <p role="status" aria-live="polite" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900">{rightsMessage}</p>}
        {documentSearchSources.length > 0 && <div className="space-y-2" aria-live="polite">
          {documentSearchSources.map((source, index) => {
            return <a key={source.url + index} href={source.url} target="_blank"
              rel="noopener noreferrer" referrerPolicy="no-referrer"
              onClick={() => {
                setSelectedSource(source);
                setSourceContentVisible(false);
                setWorkflowDocumentReady(false);
                setQuarantineSourceUrl(source.url);
              }}
              aria-label={"Ouvrir le résultat original : " + (source.title || source.url)}
              className="block rounded-lg border border-slate-200 px-3 py-3 outline-none transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:ring-2 focus-visible:ring-blue-600">
              <span className="block break-words text-sm font-semibold leading-5 text-blue-800 underline underline-offset-2">{source.title || source.url}</span>
              <span className="mt-1 block break-all text-[11px] text-blue-700 underline">{source.url}</span>
              {source.excerpt && <span className="mt-2 block line-clamp-3 text-xs leading-5 text-slate-600">{source.excerpt}</span>}
            </a>;
          })}
        </div>}
        {selectedSource && <section ref={sourceReaderSectionRef} role="dialog" aria-modal="true" aria-label="Lecteur du site original" className="fixed inset-0 z-[100] flex h-[100dvh] w-screen max-w-none flex-col overflow-hidden rounded-none border-0 bg-white shadow-none">
          <div className="sticky top-0 z-30 shrink-0 border-b bg-white p-2 shadow-md">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold text-slate-900">{selectedSource.title}</h2>
                <a href={selectedSource.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="mt-1 inline-flex min-h-9 max-w-full items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800"><ExternalLink className="size-3.5 shrink-0" />Ouvrir le site original</a><p className="mt-1 truncate text-[10px] text-slate-500">{selectedSource.url}</p>
              </div>
              <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0" aria-label="Fermer le lecteur" title="Fermer" onClick={() => { sourceReaderRequestRef.current += 1; setSourceReaderBusy(false); setSelectedSource(null); setSourceReader(null); setSourceContentVisible(false); setWorkflowDocumentReady(false); setSourceDownloadLinks([]); }}>
                <X className="size-4" />
              </Button>
              {sourceContentVisible && !sourceReaderBusy && <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4">
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs" disabled={!selectedSource || sourceDownloadBusy}
                  onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate?.candidateId || "", true, true, selectedSource?.url || "")}>
                  {sourceDownloadBusy ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />}Télécharger
                </Button>
                <Button type="button" size="sm" className="min-h-11 w-full px-1 text-[11px] sm:text-xs" disabled={!selectedSource || sourceDownloadBusy}
                  onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate?.candidateId || "", true, false, selectedSource?.url || "")}>
                  <Database className="mr-1 size-3.5" />Enregistrer
                </Button>
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs"
                  onClick={() => void shareSelectedSource(selectedSource)}>
                  <Share2 className="mr-1 size-3.5" />Partager
                </Button>
                {workflowDocumentReady && <Button type="button" size="sm" className="min-h-11 w-full px-1 text-[11px] sm:text-xs"
                  onClick={showQuarantineStep}>
                  Suivant <span aria-hidden="true">→</span>
                </Button>}
              </div>}
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto bg-slate-100 p-2">
            {sourceDownloadLinks.length > 0 && <details className="shrink-0 rounded-lg border bg-white px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800"><Download className="mr-1 inline size-4" />{sourceDownloadLinks.length} fichier(s) téléchargeable(s) détecté(s)</summary>
              <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto">
                {sourceDownloadLinks.map((link) => <li key={link.url} className="flex items-center justify-between gap-2 border-t py-2">
                  <div className="min-w-0 flex-1"><p className="break-words text-xs font-medium text-slate-800">{link.label}</p><p className="text-[10px] text-slate-500">{link.format} · {new URL(link.url).hostname}</p></div>
                  <Button type="button" size="sm" variant="outline" disabled={sourceDownloadBusy} onClick={() => void downloadSelectedSourceDocument("", true, true, link.url)}><Download className="mr-1 size-3.5" />Télécharger</Button>
                </li>)}
              </ul>
            </details>}
            {sourceReader?.url ? (
              <div className="relative overflow-hidden rounded-lg border bg-white">
                <iframe
                  src={sourceReader.url}
                  onLoad={() => setSourceContentVisible(true)}
                  title={"Contenu original récupéré : " + selectedSource.title}
                  referrerPolicy="no-referrer"
                  sandbox="allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads"
                  loading="eager"
                  className="h-full min-h-[65vh] w-full flex-1 bg-white"
                />
              </div>
            ) : sourceReader?.text ? (
              <article className="min-h-[65vh] flex-1 overflow-auto rounded-lg border bg-white p-4 text-sm leading-7 text-slate-800">
                <p className="mb-3 border-b pb-2 text-xs font-semibold text-slate-500">CONTENU RÉCUPÉRÉ PAR BERSA · {sourceReader.contentType}</p>
                <pre className="whitespace-pre-wrap break-words font-sans">{sourceReader.text}</pre>
              </article>
            ) : (
              <iframe
                src={selectedSource.url}
                onLoad={() => setSourceContentVisible(true)}
                title={"Site externe : " + selectedSource.title}
                referrerPolicy="no-referrer"
                loading="eager"
                className="h-full min-h-[65vh] w-full flex-1 rounded-lg border bg-white"
              />
            )}
            {sourceReaderBusy && <div className="flex items-center justify-center gap-2 rounded-lg border bg-white p-3 text-xs text-slate-600"><LoaderCircle className="size-4 animate-spin" />Récupération du contenu original…</div>}
          </div>
          {(sourceDownloadBusy || quarantineMessage) && <p role="status" aria-live="polite" className="shrink-0 border-t bg-white px-3 py-2 text-xs text-slate-700">{sourceDownloadBusy ? "Téléchargement en cours…" : quarantineMessage}</p>}
        </section>}
      </section>}

      {workflowStep === 2 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Quarantaine documentaire</h2>
          <Button type="button" size="sm" variant="outline" disabled={quarantineListBusy} onClick={() => void loadQuarantinedDocuments()}>
            {quarantineListBusy ? <LoaderCircle className="mr-1 size-4 animate-spin" /> : <Database className="mr-1 size-4" />}Actualiser
          </Button>
        </div>
        <div className="space-y-3 rounded-xl border border-dashed border-blue-300 bg-blue-50/70 p-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Ajouter un document</h3>
          </div>
          <label htmlFor="bersa-step2-manual-source-url" className="block text-xs font-semibold text-slate-800">Source (HTTPS)</label>
          <input id="bersa-step2-manual-source-url" type="url" inputMode="url" placeholder="https://site-source.org/document" value={quarantineSourceUrl} onChange={(event) => setQuarantineSourceUrl(event.currentTarget.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900" />
          <label className="block text-xs font-semibold text-slate-800">Fichier</label>
          <Button type="button" variant="outline" className="w-full justify-center" disabled={quarantineBusy || sourceDownloadBusy} onClick={() => manualQuarantineFileInputRef.current?.click()}>
            <FileText className="mr-2 size-4" />Ajouter un document
          </Button>
          <input ref={manualQuarantineFileInputRef} id="bersa-step2-manual-file" type="file" accept=".pdf,.docx,.txt,.html,.htm,.xhtml,.xml,.json,.csv,.md,.markdown,.tsv,.png,.jpg,.jpeg" className="hidden" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (!file) return;
            const extension = file.name.split(".").pop()?.toLowerCase() || "";
            const inferredType = extension === "pdf" ? "application/pdf" : extension === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : extension === "html" || extension === "htm" ? "text/html" : extension === "xhtml" ? "application/xhtml+xml" : extension === "xml" ? "application/xml" : extension === "json" ? "application/json" : extension === "csv" ? "text/csv" : extension === "md" || extension === "markdown" ? "text/markdown" : extension === "tsv" ? "text/tab-separated-values" : extension === "png" ? "image/png" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : "text/plain";
            setQuarantinePdfFile(file);
            setQuarantineContentType(file.type && file.type !== "application/octet-stream" ? file.type : inferredType);
            setQuarantineContent("");
            setQuarantineMessage("Fichier prêt : " + file.name + ".");
          }} />
          {quarantinePdfFile && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2">
            <span className="min-w-0 break-all text-xs text-slate-700">{quarantinePdfFile.name} · {(quarantinePdfFile.size / (1024 * 1024)).toFixed(2)} Mio</span>
            <Button type="button" size="sm" disabled={quarantineBusy || sourceDownloadBusy || !/^https:\/\//i.test(quarantineSourceUrl.trim()) || quarantinePdfFile.size === 0 || quarantinePdfFile.size > 47 * 1024 * 1024} onClick={() => void quarantineSelectedDocument()}>
              {quarantineBusy ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Database className="mr-1 size-3.5" />}Ajouter à la quarantaine
            </Button>
          </div>}
          {quarantineContent.trim().length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2">
            <span className="text-xs text-slate-700">Contenu : {quarantineContent.length.toLocaleString()} caractères</span>
            <Button type="button" size="sm" disabled={quarantineBusy || sourceDownloadBusy || !/^https:\/\//i.test(quarantineSourceUrl.trim()) || quarantineContent.trim().length === 0} onClick={() => void quarantineSelectedDocument()}>
              {quarantineBusy ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Database className="mr-1 size-3.5" />}Ajouter le contenu à la quarantaine
            </Button>
          </div>}
          {quarantineMessage && <p role="status" aria-live="polite" className="text-xs leading-5 text-slate-700">{quarantineMessage}</p>}
        </div>
        {quarantineDocuments.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Aucun document enregistré.</p>
          : <div className="space-y-2">
            {quarantineDocuments.map((document) => <div key={document.document_id} className="flex items-start gap-3 rounded-xl border p-3 hover:bg-slate-50">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input type="checkbox" checked={selectedQuarantineDocumentIds.includes(document.document_id)}
                  onChange={(event) => setSelectedQuarantineDocumentIds((current) => event.target.checked ? [...current, document.document_id] : current.filter((id) => id !== document.document_id))}
                  className="mt-1 size-4 accent-blue-700" />
                <span className="min-w-0 flex-1">
                  <span className="block break-all text-xs font-semibold text-slate-800">{document.document_id}</span>
                  <span className="mt-1 block text-[11px] text-slate-500">{dossierLabel(document.dossier_id)} · {document.media_type} · {document.extracted_characters.toLocaleString()} caractères</span>
                  <span className={"mt-1 inline-flex rounded-md px-2 py-1 text-[10px] font-semibold " + (document.acquisition_method === "automatic_download" ? "bg-emerald-50 text-emerald-800" : document.acquisition_method === "manual_file_upload" ? "bg-blue-50 text-blue-800" : document.acquisition_method === "manual_text" || document.acquisition_method === "automatic_page_capture" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600")}>
                    {document.acquisition_method === "automatic_download" ? "Fichier source téléchargé par BERSA" : document.acquisition_method === "manual_file_upload" ? "Fichier importé · origine du téléchargement non vérifiée" : document.acquisition_method === "manual_text" ? "Texte seul · aucun fichier source téléchargé" : document.acquisition_method === "automatic_page_capture" ? "Page web capturée et convertie en DOCX" : "Mode d’acquisition non tracé"}
                  </span>
                  <span className={"mt-1 inline-flex rounded-md px-2 py-1 text-[10px] font-semibold " + (
                    document.extraction_pending === true ? "bg-amber-50 text-amber-800"
                    : document.ocr_partial === true || document.extracted_characters < 200 ? "bg-red-50 text-red-800"
                    : document.training_eligible === true ? "bg-emerald-50 text-emerald-800"
                    : "bg-amber-50 text-amber-800"
                  )}>
                    {document.extraction_pending === true && document.ocr_partial === true ? "Reprise OCR requise · non admissible"
                      : document.extraction_pending === true ? "OCR en attente · non admissible"
                      : document.ocr_partial === true ? "OCR partiel · non admissible"
                      : document.extracted_characters < 200 && document.media_type !== "application/pdf" && !document.media_type.startsWith("image/") ? "Notice ou extrait trop court · texte intégral requis"
                      : document.extracted_characters < 200 ? "Extraction insuffisante · non admissible"
                      : document.training_eligible === true ? "Admissible au précontrôle d’entraînement"
                      : "Non admissible à l’entraînement · validation finale non acquise"}
                  </span>
                  <span className="mt-1 block text-[10px] text-slate-400">SHA-256 : {document.sha256.slice(0, 18)}…</span>
                </span>
              </label>
              <div className="flex shrink-0 flex-col gap-1">
                {(document.ocr_partial === true || document.extraction_pending === true || document.extracted_characters < 200)
                  && (document.media_type === "application/pdf" || document.media_type.startsWith("image/"))
                  && <Button type="button" size="sm" variant="outline" className="min-h-9 px-2 text-[10px]"
                    disabled={quarantineOcrRetryBusy}
                    onClick={() => enqueueQuarantinedDocumentOcr(document.document_id, document)}>
                    {quarantineOcrRetryBusy ? <LoaderCircle className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}OCR
                  </Button>}
                <Button type="button" size="sm" variant="outline" disabled={quarantinePreviewBusy}
                  onClick={() => void openQuarantinedDocument(document.document_id)}><BookOpen className="size-4" /></Button>
              </div>
            </div>)}
          </div>}
        {quarantinePreview && <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
          <p className="text-xs font-semibold">Aperçu du document</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-700">{quarantinePreview.content}</pre>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={downloadQuarantinedText}><Download className="mr-1 size-3" />Texte extrait</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void downloadQuarantinedOriginal(quarantinePreview.document.documentId)}><FileText className="mr-1 size-3" />Original</Button>
            {(quarantineDocuments.find((item) => item.document_id === quarantinePreview.document.documentId)?.ocr_partial === true
              || quarantineDocuments.find((item) => item.document_id === quarantinePreview.document.documentId)?.extraction_pending === true
              || (quarantineDocuments.find((item) => item.document_id === quarantinePreview.document.documentId)?.extracted_characters ?? 0) < 200)
              && (quarantineDocuments.find((item) => item.document_id === quarantinePreview.document.documentId)?.media_type === "application/pdf"
                || quarantineDocuments.find((item) => item.document_id === quarantinePreview.document.documentId)?.media_type.startsWith("image/")) && <Button type="button" size="sm" variant="outline" disabled={quarantineOcrRetryBusy} onClick={() => enqueueQuarantinedDocumentOcr(quarantinePreview.document.documentId)}>
              {quarantineOcrRetryBusy ? <LoaderCircle className="mr-1 size-3 animate-spin" /> : <RefreshCw className="mr-1 size-3" />}Reprendre OCR
            </Button>}
          </div>
        </div>}
        <div className="grid grid-cols-2 gap-3 border-t pt-3">
          <Button type="button" size="lg" variant="outline" className="min-h-12 w-full justify-center" onClick={() => setWorkflowStep(1)}>← Précédent</Button>
          <Button type="button" size="lg" className="min-h-12 w-full justify-center" disabled={!selectedQuarantineDocumentIds.length || quarantineListBusy || qualityBusy}
            onClick={() => void validateSelectedQuarantineDocuments()}>
            {qualityBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <ShieldCheck className="mr-2 size-4" />}Vérifier →
          </Button>
        </div>
      </section>}

      {workflowStep === 3 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Vérification des documents</h2>
        
        {qualityReport.length > 0 && <div className="space-y-2">
          {qualityReport.map((item) => {
            return <div key={item.documentId} className="w-full min-w-0 space-y-2 overflow-hidden rounded-xl border p-3">
              <div className="flex w-full min-w-0 flex-col items-start gap-2">
                <span className="block w-full min-w-0 break-all font-mono text-[11px] font-semibold leading-5 text-slate-800">{item.title}</span>
                <span className={"block w-full min-w-0 whitespace-normal break-words text-xs font-semibold leading-5 " + (item.valid ? "text-green-700" : "text-red-700")}>{item.valid ? "Intégrité vérifiée" : item.detail}</span>
                {!item.valid && <Button type="button" size="sm" variant="outline" className="min-h-10 w-full"
                  onClick={() => {
                    setSelectedQuarantineDocumentIds((current) => current.filter((id) => id !== item.documentId));
                    setHumanIndexApproval(false);
                    setWorkflowStep(2);
                  }}>Retirer ce document de la sélection pour le corriger</Button>}
              </div>
              {item.valid && <p className="text-xs leading-5 text-slate-600">Contrôle technique réussi. La licence et une preuve de droits ne sont pas demandées pour conserver le document dans la quarantaine ni pour l’indexer dans le corpus documentaire. Une confirmation humaine distincte sert uniquement à valider son classement dans votre corpus BERSA.</p>}
            </div>;
          })}
        </div>}
        {qualityReport.length > 0 && qualityReport.every((item) => item.valid) && <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-slate-900">Confirmation du classement documentaire</p>
          <p className="text-xs leading-5 text-slate-700">Aucune licence ni preuve de droits n’est exigée pour cette étape d’indexation documentaire. Cette confirmation indique simplement que vous souhaitez classer les documents sélectionnés dans votre corpus BERSA. Elle ne lance pas l’entraînement du modèle.</p>
          <Button type="button" size="lg" variant={humanIndexApproval ? "outline" : "default"} className="min-h-12 w-full whitespace-normal"
            onClick={() => setHumanIndexApproval((current) => !current)}>
            <ShieldCheck className="mr-2 size-4" />{humanIndexApproval ? "Annuler ma confirmation" : "Confirmer le classement documentaire"}
          </Button>
          <p className="text-xs font-medium text-amber-950" role="status">{humanIndexApproval ? "Classement confirmé pour cette sélection." : "Confirmation de classement en attente."}</p>
        </div>}
        <div className="grid grid-cols-1 gap-2 border-t pt-3 sm:grid-cols-2">
          <Button type="button" size="lg" variant="outline" className="min-h-11 w-full" onClick={() => setWorkflowStep(2)}>← Précédent</Button>
          <Button type="button" size="lg" className="min-h-12 w-full whitespace-normal" disabled={qualityBusy || !qualityReport.length}
            onClick={() => setWorkflowStep(4)}>
            <Database className="mr-2 size-4" />Suivant →
          </Button>
        </div>
      </section>}

      {workflowStep === 4 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Intégration au corpus BERSA-LM</h2>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Identifiant du corpus</span>
          <input value={corpusId} onChange={(event) => setCorpusId(event.target.value)} maxLength={65} className="h-11 w-full rounded-lg border px-3 text-sm" />
        </label>
        <p className="text-xs text-slate-500">{qualityReport.filter((item) => item.valid).length} document(s) vérifié(s) · {qualityReport.filter((item) => !item.valid).length} document(s) à corriger · {new Set(quarantineDocuments.filter((item) => selectedQuarantineDocumentIds.includes(item.document_id)).map((item) => item.dossier_id)).size} dossier(s)</p>
        {qualityReport.some((item) => !item.valid) && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Vous pouvez poursuivre la navigation. Les documents incomplets restent exclus de l’intégration tant que leur extraction n’est pas corrigée et vérifiée.</p>}
        {corpusMessage && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{corpusMessage}</p>}
        <div className="flex items-center justify-between border-t pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => setWorkflowStep(3)}>Précédent</Button>
          <Button type="button" size="sm" disabled={corpusIntegrationBusy || !humanIndexApproval || qualityReport.length === 0 || qualityReport.some((item) => !item.valid)}
            onClick={() => void integrateSelectedQuarantineDocuments()}>
            {corpusIntegrationBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Database className="mr-2 size-4" />}Intégrer au corpus
          </Button>
        </div>
      </section>}

      {workflowStep === 5 && <section className="space-y-4 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2"><CheckCircle2 className="size-6 text-green-600" /><h2 className="text-base font-bold text-slate-900">Intégration terminée</h2></div>
        {corpusIntegrationResult && <><p className="rounded-lg border border-green-200 bg-green-50 p-3 text-xs leading-5 text-green-900">Classement documentaire confirmé. Les documents sont indexés dans votre corpus BERSA. Aucun justificatif de licence n’a été demandé pour cette indexation ; aucun entraînement n’a été lancé.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Nouveaux documents indexés</p><p className="mt-1 text-2xl font-bold tabular-nums">{corpusIntegrationResult.accepted}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Documents déjà présents dans le corpus</p><p className="mt-1 text-2xl font-bold tabular-nums">{corpusIntegrationResult.alreadyIndexed}</p></div>
          <div className="col-span-2 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Nouveaux documents préparés</p><p className="mt-1 text-2xl font-bold tabular-nums">{corpusIntegrationResult.trainingPrepared}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Total dans le corpus</p><p className="mt-1 text-2xl font-bold tabular-nums">{corpusIntegrationResult.trainingTotal}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">Non préparés pour l’entraînement</p><p className="mt-1 text-2xl font-bold tabular-nums">{corpusIntegrationResult.rightsPending}</p></div>
          </div>
          {corpusIntegrationResult.trainingImportErrors.length > 0 && <div className="col-span-2 space-y-2 rounded-xl border border-red-200 bg-red-50 p-3" role="alert">
            <p className="text-xs font-semibold text-red-900">Préparation du corpus d’entraînement incomplète</p>
            {corpusIntegrationResult.trainingImportErrors.map((item, index) => <p key={item.dossierId + "-" + index} className="text-xs leading-5 text-red-800">{dossierLabel(item.dossierId)} : {item.error}</p>)}
            <p className="text-xs text-red-800">L’indexation documentaire peut avoir réussi, mais les lots d’entraînement signalés ici ne sont pas confirmés. Corrigez la cause puis relancez l’intégration.</p>
          </div>}
          {corpusIntegrationResult.trainingTotal > 0 && <div className="col-span-2 space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs leading-5 text-blue-900">Le corpus contient des documents admis. Le précontrôle vérifiera à nouveau l’intégralité des extractions, les droits et les exemples train/validation/test avant toute allocation de poids.</p>
            <a href="https://github.com/bersainfos-arch/bersa-com/actions/workflows/bersa-supabase-micro-training.yml" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white">
              <Play className="size-4" />Ouvrir le lancement BERSA-MICRO
            </a>
          </div>}
          <div className="col-span-2 space-y-2 rounded-xl border p-3"><p className="text-xs text-slate-600">Corpus : <strong>{corpusIntegrationResult.corpusId}</strong></p><p className="text-xs text-slate-600">Dossiers indexés : {corpusIntegrationResult.groups}</p><div className="max-h-64 space-y-2 overflow-auto">{corpusIntegrationResult.documents.map((document) => <div key={document.documentId} className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-800">{document.title}</p>
              <p className="mt-1 break-all text-[10px] text-slate-500">{dossierLabel(document.dossierId)} · {document.documentId}</p>
              {document.sourceUrl && <a href={document.sourceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 text-xs font-semibold text-blue-800 underline"><ExternalLink className="size-3.5" />Ouvrir le site d’origine</a>}
            </div>)}</div></div>
        </div></>}
        <div className="flex justify-between border-t pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => { setSelectedQuarantineDocumentIds(corpusIntegrationResult?.documents.map((document) => document.documentId) || []); setQualityReport([]); setWorkflowStep(2); void loadQuarantinedDocuments(true); }}>Revalider ces documents</Button>
          <Button type="button" size="sm" onClick={() => { setWorkflowStep(1); setWorkflowDocumentReady(false); setSelectedQuarantineDocumentIds([]); setQualityReport([]); setCorpusIntegrationResult(null); setDocumentSearchSources([]); setRightsSelectedId(""); }}>Nouvelle recherche</Button>
        </div>
      </section>}

      {(sourceDownloadBusy || quarantineMessage || corpusMessage) && workflowStep !== 4 && !(workflowStep === 1 && selectedWorkflowCandidate) && <p role="status" aria-live="polite" className="rounded-xl border bg-white p-3 text-xs leading-5 text-slate-700">{sourceDownloadBusy ? "Traitement du document…" : quarantineMessage || corpusMessage}</p>}
    </main>
  );
}