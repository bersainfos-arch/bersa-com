import { useEffect, useRef, useState } from "react";
import { createBersaWebPageDocx } from "@/lib/bersa-web-page-docx";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { ResearchSource } from "../../bersa-ai/src/public-web-research";
import { CheckCircle2, Database, Download, ExternalLink, FileText, LoaderCircle, Play, Search, Share2, ShieldCheck, X, Trash2 } from "lucide-react";

type ResearchCandidate = { dossierId: string; candidateId: string; canonicalUrl: string; title: string; provider: string; excerpt: string; downloadable?: boolean; openAccess?: boolean; contentFetched?: boolean };
type QuarantineDocument = { document_id: string; dossier_id: string; candidate_id: string; requested_url: string; final_url: string; media_type: string; sha256: string; source_byte_length: number; extracted_characters: number; extraction_status: string; training_eligible: boolean; retrieved_at: string; created_at: string; original_storage_path?: string | null; extraction_method?: string; ocr_pages_scanned?: number; ocr_partial?: boolean; extraction_pending?: boolean; extraction_incomplete?: boolean; acquisition_method?: string };

function hasResolvableDoi(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    const decoded = decodeURIComponent(url.pathname + " " + url.search);
    return /10\.\d{4,9}\/[0-9A-Z._;()/:+-]+/i.test(decoded);
  } catch {
    return false;
  }
}

interface Props { owner: string }

export function BersaAITechnicalLab({ owner }: Props) {
  const [documentSearchQuery, setDocumentSearchQuery] = useState("");
  const [documentSearchSources, setDocumentSearchSources] = useState<ResearchSource[]>([]);
  const [selectedSource, setSelectedSource] = useState<ResearchSource | null>(null);
  const [documentSearchWarnings, setDocumentSearchWarnings] = useState<string[]>([]);
  const [documentSearchGoogleUrl, setDocumentSearchGoogleUrl] = useState("");
  const [documentSearchBusy, setDocumentSearchBusy] = useState(false);
  const [corpusOperator, setCorpusOperator] = useState<"checking" | "allowed" | "signed-out" | "not-allowlisted" | "unavailable">("checking");
  const [corpusOperatorUserId, setCorpusOperatorUserId] = useState("");
  const [corpusOperatorEmail, setCorpusOperatorEmail] = useState("");
  const [operatorAccessReason, setOperatorAccessReason] = useState<"operator_list_missing" | "identity_not_listed" | "unknown">("unknown");
  const [operatorSetupMessage, setOperatorSetupMessage] = useState("");
  const corpusDossier = "general";
  const corpusId = "bersa-general-20261216";
  const [workflowStep, setWorkflowStep] = useState(1);
  const [workflowDocumentReady, setWorkflowDocumentReady] = useState(false);
  const [selectedQuarantineDocumentIds, setSelectedQuarantineDocumentIds] = useState<string[]>([]);
  const [qualityReport, setQualityReport] = useState<Array<{ documentId: string; title: string; valid: boolean; detail: string }>>([]);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [corpusIntegrationBusy, setCorpusIntegrationBusy] = useState(false);
  const [corpusIntegrationResult, setCorpusIntegrationResult] = useState<{ accepted: number; alreadyIndexed: number; groups: number; corpusId: string; trainingPrepared: number; trainingTotal: number; trainingImportErrors: Array<{ dossierId: string; error: string }>; trainingImportDiagnostics: Array<{ dossierId: string; newlyRejectedRecords: number; preparationDuplicates: number; rejectionReasons?: Array<{ reason: string; count: number }> }>; documents: Array<{ documentId: string; title: string; dossierId: string; sourceUrl?: string; finalUrl?: string }> } | null>(null);
  const [corpusMessage, setCorpusMessage] = useState("");
  const [researchCandidates, setResearchCandidates] = useState<ResearchCandidate[]>([]);
  const [researchSelectedId, setResearchSelectedId] = useState("");
  const autoInspectedResearchCandidates = useRef(new Set<string>());
  const [researchMessage, setResearchMessage] = useState("");
  const [quarantineContent, setQuarantineContent] = useState("");
  const [quarantineContentType, setQuarantineContentType] = useState("text/html");
  const [quarantineSourceUrl, setQuarantineSourceUrl] = useState("");
  const [quarantineSourceTitle, setQuarantineSourceTitle] = useState("");
  const [quarantineSourceProvider, setQuarantineSourceProvider] = useState("");
  const [quarantineSourceExcerpt, setQuarantineSourceExcerpt] = useState("");
  const [quarantinePdfFile, setQuarantinePdfFile] = useState<File | null>(null);
  const [quarantineBusy, setQuarantineBusy] = useState(false);
  const [sourceDownloadBusy, setSourceDownloadBusy] = useState(false);
  const [downloadReady, setDownloadReady] = useState<{ url: string; name: string } | null>(null);
  const [downloadFallbackUrl, setDownloadFallbackUrl] = useState("");
  const [quarantineMessage, setQuarantineMessage] = useState("");
  const [quarantineDocuments, setQuarantineDocuments] = useState<QuarantineDocument[]>([]);
  const [quarantineListBusy, setQuarantineListBusy] = useState(false);
  const [quarantineResumeBusyIds, setQuarantineResumeBusyIds] = useState<string[]>([]);
  const [quarantineDeleteBusyIds, setQuarantineDeleteBusyIds] = useState<string[]>([]);
  const [quarantineDownloadBusyIds, setQuarantineDownloadBusyIds] = useState<string[]>([]);
  const [pendingOcrRecoveryBusy, setPendingOcrRecoveryBusy] = useState(false);
  const [visibleResearchResults, setVisibleResearchResults] = useState(20);
  const [sourceReader, setSourceReader] = useState<{ candidateId: string; contentType: string; text: string; url: string } | null>(null);
  const [sourceReaderBusy, setSourceReaderBusy] = useState(false);
  const [sourceReaderBlocked, setSourceReaderBlocked] = useState(false);
  const [sourceContentVisible, setSourceContentVisible] = useState(false);
  const [sourceDownloadLinks, setSourceDownloadLinks] = useState<Array<{ url: string; label: string; format: string }>>([]);
  const sourceReaderSectionRef = useRef<HTMLElement | null>(null);
  const sourceReaderRequestRef = useRef(0);
  const manualQuarantineFileInputRef = useRef<HTMLInputElement | null>(null);
  // The quarantine list already excludes documents whose durable corpus
  // import was confirmed. Keep eligible-but-rejected documents selectable so
  // they can be retried after their source identity or extraction is repaired.
  // This must work before the first import as well as after partial imports.
  const unintegratedEligibleDocumentIds = quarantineDocuments.filter((document) =>
    document.training_eligible === true
    && document.extracted_characters >= 200
    && document.extraction_pending !== true
    && document.extraction_incomplete !== true
    && document.ocr_partial !== true,
  ).map((document) => document.document_id);
  const allEligibleDocumentsSelected = unintegratedEligibleDocumentIds.length > 0
    && unintegratedEligibleDocumentIds.every((id) => selectedQuarantineDocumentIds.includes(id));
  const workflowStorageKey = "bersa-document-workflow:" + (owner || "anonymous");
  const [workflowRestoredFor, setWorkflowRestoredFor] = useState("");

  useEffect(() => {
    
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
          corpusIntegrationResult?: typeof corpusIntegrationResult;
          researchCandidates?: ResearchCandidate[]; researchSelectedId?: string; quarantineMessage?: string;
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
        if (saved.corpusIntegrationResult && typeof saved.corpusIntegrationResult === "object") {
          // Local workflow data may come from an older app version. Normalize
          // optional collections before rendering so stale phone storage cannot
          // crash the entire technical laboratory.
          const legacyResult = saved.corpusIntegrationResult as Partial<NonNullable<typeof corpusIntegrationResult>>;
          setCorpusIntegrationResult({
            accepted: Number.isFinite(Number(legacyResult.accepted)) ? Number(legacyResult.accepted) : 0,
            alreadyIndexed: Number.isFinite(Number(legacyResult.alreadyIndexed)) ? Number(legacyResult.alreadyIndexed) : 0,
            groups: Number.isFinite(Number(legacyResult.groups)) ? Number(legacyResult.groups) : 0,
            corpusId: typeof legacyResult.corpusId === "string" ? legacyResult.corpusId : corpusId,
            trainingPrepared: Number.isFinite(Number(legacyResult.trainingPrepared)) ? Number(legacyResult.trainingPrepared) : 0,
            trainingTotal: Number.isFinite(Number(legacyResult.trainingTotal)) ? Number(legacyResult.trainingTotal) : 0,
            trainingImportErrors: Array.isArray(legacyResult.trainingImportErrors)
              ? legacyResult.trainingImportErrors.filter((item): item is { dossierId: string; error: string } =>
                  Boolean(item && typeof item.dossierId === "string" && typeof item.error === "string"))
              : [],
            trainingImportDiagnostics: Array.isArray(legacyResult.trainingImportDiagnostics)
              ? legacyResult.trainingImportDiagnostics.filter((item): item is { dossierId: string; newlyRejectedRecords: number; preparationDuplicates: number; rejectionReasons?: Array<{ reason: string; count: number }> } =>
                  Boolean(item && typeof item.dossierId === "string"))
                  .map((item) => ({
                    dossierId: item.dossierId,
                    newlyRejectedRecords: Number(item.newlyRejectedRecords) || 0,
                    preparationDuplicates: Number(item.preparationDuplicates) || 0,
                    rejectionReasons: Array.isArray(item.rejectionReasons)
                      ? item.rejectionReasons.filter((reason) => reason && typeof reason.reason === "string")
                        .slice(0, 12).map((reason) => ({ reason: reason.reason.slice(0, 240), count: Number(reason.count) || 0 }))
                      : [],
                  }))
              : [],
            documents: Array.isArray(legacyResult.documents)
              ? legacyResult.documents.filter((item): item is { documentId: string; title: string; dossierId: string; sourceUrl?: string; finalUrl?: string } =>
                  Boolean(item && typeof item.documentId === "string" && typeof item.title === "string" && typeof item.dossierId === "string"))
              : [],
          });
        }
        if (Array.isArray(saved.researchCandidates)) setResearchCandidates(saved.researchCandidates);
        if (typeof saved.researchSelectedId === "string") setResearchSelectedId(saved.researchSelectedId);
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
        savedAt: new Date().toISOString(),
      }));
    } catch {
      // Quota/private browsing must not break the document workflow.
    }
  }, [workflowRestoredFor, workflowStorageKey, workflowStep, workflowDocumentReady,
    documentSearchQuery, documentSearchSources, documentSearchWarnings, documentSearchGoogleUrl,
    selectedSource, selectedQuarantineDocumentIds, qualityReport, corpusIntegrationResult]);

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
        if (response.ok) {
          const statusResponse = await fetch(
            "/api/bersa-corpus-document-quarantine?corpusStatus=1&corpusId=" + encodeURIComponent(corpusId),
            { headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(15_000) },
          );
          const status = await statusResponse.json().catch(() => ({})) as {
            corpusId?: string; trainingPreparedCount?: number; trainingCorpusTotalRecords?: number;
            documents?: Array<{ documentId: string; dossierId: string; title: string }>;
          };
          if (active && statusResponse.ok) {
            const documents = Array.isArray(status.documents) ? status.documents : [];
            setCorpusIntegrationResult({
              accepted: 0,
              alreadyIndexed: status.trainingPreparedCount || documents.length,
              groups: new Set(documents.map((document) => document.dossierId)).size,
              corpusId: status.corpusId || corpusId,
              trainingPrepared: status.trainingPreparedCount || documents.length,
              trainingTotal: status.trainingCorpusTotalRecords || 0,
              trainingImportErrors: [],
              trainingImportDiagnostics: [],
              documents,
            });
          }
        }
      } catch {
        if (active) setCorpusOperator("unavailable");
      }
    })();
    return () => { active = false; };
  }, []);

  async function loadResearchCandidates(query = ""): Promise<boolean> {
    setResearchMessage("Recherche élargie en cours : Web, Wikipédia, publications, médias et discussions publiques…");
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
        sources?: Array<{ dossierId: string; title: string; url: string; provider: string; excerpt: string; publishedAt?: string; downloadable?: boolean; openAccess?: boolean; contentFetched?: boolean }>;
      };
      if (!discoveryResponse.ok) throw new Error(discovery.error || "Recherche Internet impossible.");
      const sources = (discovery.sources ?? []).flatMap((source): ResearchCandidate[] => {
        try {
          const parsed = new URL(source.url);
          if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !source.title?.trim()) return [];
          return [{
            dossierId: source.dossierId || "general",
            candidateId: "",
            canonicalUrl: parsed.toString(),
            title: source.title.slice(0, 300),
            provider: source.provider || parsed.hostname,
            excerpt: (source.excerpt || "").slice(0, 2000),
            ...(source.downloadable ? { downloadable: true } : {}),
            ...(source.openAccess ? { openAccess: true } : {}),
            ...(source.contentFetched ? { contentFetched: true } : {}),
          }];
        } catch {
          return [];
        }
      });
      const unique = new Map<string, ResearchCandidate>();
      for (const source of sources) if (!unique.has(source.canonicalUrl)) unique.set(source.canonicalUrl, source);
      const candidates = [...unique.values()];
      const providers = new Set(candidates.map((candidate) => candidate.provider));
      const hosts = new Set(candidates.map((candidate) => {
        try { return new URL(candidate.canonicalUrl).hostname.replace(/^www\./i, ""); }
        catch { return candidate.canonicalUrl; }
      }));
      setResearchCandidates(candidates);
      setVisibleResearchResults(20);
      setDocumentSearchSources(candidates.map((candidate) => ({
        title: candidate.title,
        url: candidate.canonicalUrl,
        excerpt: candidate.excerpt,
        provider: candidate.provider as ResearchSource["provider"],
        ...(candidate.downloadable ? { downloadable: true } : {}),
        ...(candidate.openAccess ? { openAccess: true } : {}),
        ...(candidate.contentFetched ? { contentFetched: true } : {}),
      })));
      setDocumentSearchWarnings((discovery.warnings ?? []).slice(0, 20));
      setResearchSelectedId("");
      setResearchMessage(candidates.length + " résultats provenant de " + hosts.size + " sites et " + providers.size + " familles de sources.");
      return candidates.length > 0;
    } catch (error) {
      setResearchMessage(error instanceof Error ? error.message : "Chargement des sources impossible.");
      return false;
    }
  }

  async function saveRetrievedPageToQuarantine(candidate: ResearchCandidate, contentType: string, content: string) {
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

  async function saveRetrievedBinaryToQuarantine(candidate: ResearchCandidate, contentType: string, blob: Blob) {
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
      // Store the original first. The quarantine intake never runs image recognition.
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
        setQuarantineMessage("Original conservé en quarantaine. Aucun OCR n’est lancé ; les éléments textuels disponibles seront traités séparément.");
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
    setSourceReaderBlocked(false);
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

  async function openSourceInReader(candidate: ResearchCandidate) {
    const requestId = ++sourceReaderRequestRef.current;
    setSourceReaderBusy(true);
    setSourceReader(null);
    setSourceContentVisible(false);
    setWorkflowDocumentReady(false);
    setSourceDownloadLinks([]);
    setResearchSelectedId(candidate.candidateId);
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
      setSourceReaderBlocked(true);
      setSourceContentVisible(false);
      setWorkflowDocumentReady(false);
      setQuarantineMessage("Le chargement intégré a échoué : " + detail + " Ouvrez le lien original. Les actions d’acquisition apparaîtront lorsque le contenu sera affiché.");
    } finally {
      if (requestId === sourceReaderRequestRef.current) setSourceReaderBusy(false);
    }
  }

  async function downloadSelectedSourceDocument(candidateIdOverride = researchSelectedId, saveToSpace = true, downloadToDevice = true, sourceUrlOverride = "", resolveOpenAccessPdf = false) {
    const selectedCandidate = sourceUrlOverride ? undefined : researchCandidates.find((item) => item.candidateId === candidateIdOverride);
    const selected = selectedCandidate || (sourceUrlOverride ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: sourceUrlOverride,
      title: sourceUrlOverride.split("/").pop() || "document", provider: "Lien de téléchargement détecté", excerpt: "",
    } as ResearchCandidate : selectedSource ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: selectedSource.url,
      title: selectedSource.title, provider: "URL directe", excerpt: selectedSource.excerpt,
    } as ResearchCandidate : undefined);
    if (!selected || sourceDownloadBusy) return;
    let downloadedSuccessfully = false;
    let quarantinedSuccessfully = false;
    let humanActionRequired = false;
    let quarantinedDocumentId = "";
    let quarantinedTextPending = false;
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
        "&quarantine=" + (saveToSpace ? "1" : "0") + "&view=1" + (saveToSpace ? "&capture=docx" : "") + (resolveOpenAccessPdf ? "&resolvePdf=1" : "");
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
            sourceTitle: selected.title, sourceProvider: selected.provider, sourceExcerpt: selected.excerpt,
            sourceFileName: (selected.title || "document-bersa").slice(0, 180) + ".docx",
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
          || !["quarantined", "validated"].includes(quarantineResult.status || "")) {
          throw new Error("Le serveur n’a pas confirmé la conservation du document Word.");
        }
        pageCapturedAsDocx = true;
        pageQuarantineDocumentId = savedDocumentId;
        blob = wordBlob;
        contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      }
      const canQuarantine = true;
      if (!blob.size || blob.size > 47 * 1024 * 1024) throw new Error("Document vide ou supérieur à 47 Mio.");
      setQuarantineSourceUrl(resolvedSourceUrl);
      const disposition = response.headers.get("content-disposition") || "";
      const declaredName = pageCapturedAsDocx ? "" : disposition.match(/filename="([^"]+)"/i)?.[1];
      const extensionByType: Record<string, string> = {
        "application/pdf": ".pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
        "application/vnd.oasis.opendocument.text": ".odt",
        "application/vnd.oasis.opendocument.spreadsheet": ".ods",
        "application/vnd.oasis.opendocument.presentation": ".odp",
        "application/epub+zip": ".epub",
        "application/rtf": ".rtf", "text/rtf": ".rtf",
        "text/html": ".html", "application/xhtml+xml": ".html",
        "application/xml": ".xml", "text/xml": ".xml",
        "text/csv": ".csv", "text/markdown": ".md",
        "text/tab-separated-values": ".tsv", "text/plain": ".txt",
        "application/json": ".json",
        "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
        "image/gif": ".gif", "image/bmp": ".bmp", "image/tiff": ".tiff", "image/svg+xml": ".svg",
      };
      const extension = extensionByType[contentType] || ".bin";
      const fileName = declaredName || ((selected.title || "document-bersa").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 70) || "document-bersa") + extension;
      downloadedName = fileName;
      const binaryDocumentTypes = new Set([
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.oasis.opendocument.text",
        "application/vnd.oasis.opendocument.spreadsheet",
        "application/vnd.oasis.opendocument.presentation",
        "application/epub+zip", "application/rtf", "text/rtf",
      ]);
      const isRasterImage = contentType.startsWith("image/") && contentType !== "image/svg+xml";
      if (binaryDocumentTypes.has(contentType) || isRasterImage) {
        setQuarantineContentType(contentType);
        setQuarantinePdfFile(new File([blob], fileName, { type: contentType }));
        setQuarantineContent("");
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

      // Le serveur conserve l'original et extrait uniquement la couche textuelle native ; aucun OCR navigateur.
      const serverQuarantineStatus = pageCapturedAsDocx ? "quarantined" : response.headers.get("x-bersa-quarantine-status") || "failed";
      const serverQuarantineError = pageCapturedAsDocx ? "" : response.headers.get("x-bersa-quarantine-error") || "";
      if (serverQuarantineStatus === "quarantined") {
        quarantinedSuccessfully = true;
        quarantinedDocumentId = pageCapturedAsDocx ? pageQuarantineDocumentId : response.headers.get("x-bersa-quarantine-document-id") || "";
        quarantinedTextPending = response.headers.get("x-bersa-quarantine-ocr-pending") === "1";
      } else if (saveToSpace && !canQuarantine) {
        throw new Error("Ce fichier a été téléchargé dans son format original. Son type (" + contentType + ") n'est pas encore extractible pour l'archivage documentaire BERSA.");
      } else if (saveToSpace && serverQuarantineStatus === "ocr-required"
        && (contentType === "application/pdf" || (contentType.startsWith("image/") && contentType !== "image/svg+xml"))) {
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
        setQuarantineMessage(quarantinedTextPending
          ? "Original conservé en quarantaine ; les textes disponibles sont extraits sans OCR."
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
    const registered = researchCandidates.find((item) => item.candidateId === researchSelectedId);
    const manualSourceUrl = quarantineSourceUrl.trim();
    const selected = (quarantinePdfFile || quarantineContent.trim()) ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: manualSourceUrl,
      title: quarantineSourceTitle || quarantinePdfFile?.name || "Document ajouté manuellement",
      provider: quarantineSourceProvider || "Import manuel BERSA",
      excerpt: quarantineSourceExcerpt || "Document fourni manuellement.",
    } as ResearchCandidate : registered || (selectedSource ? {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: selectedSource.url,
      title: selectedSource.title, provider: "URL ouverte manuellement", excerpt: selectedSource.excerpt,
    } as ResearchCandidate : undefined);
    if (!selected || quarantineBusy) return;
    const isPdf = quarantineContentType === "application/pdf";
    const isImage = quarantineContentType.startsWith("image/") && quarantineContentType !== "image/svg+xml";
    const isDocx = quarantineContentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const isBinaryFile = Boolean(quarantinePdfFile);
    if (isBinaryFile ? !quarantinePdfFile : !quarantineContent.trim()) {
      setQuarantineMessage(isBinaryFile ? "Sélectionnez un fichier PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB ou une image." : "Collez le texte intégral ou le contenu HTML/XML du document vérifié.");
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
          sourceTitle: quarantineSourceTitle || selected.title,
          sourceProvider: quarantineSourceProvider || selected.provider,
          sourceExcerpt: quarantineSourceExcerpt || selected.excerpt,
          sourceFileName: quarantinePdfFile?.name || "",
          sourceContent,
        }),
      });
      let result = await response.json() as {
        error?: string; characterCount?: number; extractionPending?: boolean;
        document?: { sha256?: string; documentId?: string; candidateId?: string }; ocrRequired?: boolean;
      };
      if (result.ocrRequired && (isPdf || isImage) && quarantinePdfFile) {
        let ocrFailure = "";
        try {
          setQuarantineMessage("Reconnaissance du texte du document…");
          const { runBersaDocumentOcr } = await import("../../bersa-ai/model/document-ocr");
          const ocr = await runBersaDocumentOcr(quarantinePdfFile, {
            maximumPdfPages: 30_000,
            maximumImageDimension: 1600,
            onProgress: (progress, status) => {
              setQuarantineMessage(status + " · " + Math.round(progress * 100) + "%");
            },
          });
          if (!ocr.text.trim()) throw new Error("Aucun texte lisible n’a été reconnu ; l’original sera conservé.");
          const retry = await fetch("/api/bersa-corpus-document-quarantine", {
            method: "POST",
            headers: { authorization: "Bearer " + token, "content-type": "application/json" },
            body: JSON.stringify({
              dossierId: selected.dossierId, candidateId: selected.candidateId,
              contentType: quarantineContentType, sourceEncoding: "base64",
              acquisitionMethod: "manual_file_upload",
              sourceUrl: quarantineSourceUrl || selected.canonicalUrl,
              sourceTitle: quarantineSourceTitle || selected.title,
              sourceProvider: quarantineSourceProvider || selected.provider,
              sourceExcerpt: quarantineSourceExcerpt || selected.excerpt,
              sourceFileName: quarantinePdfFile?.name || "",
              sourceContent,
              ...(result.document?.documentId ? { completedPendingDocumentId: result.document.documentId } : {}),
              ocrText: ocr.text,
              ocrPagesScanned: ocr.pagesScanned, ocrTotalPages: ocr.totalPages,
              ocrPartial: ocr.pagesScanned < ocr.totalPages,
              ocrWarnings: ocr.warnings,
            }),
          });
          result = await retry.json() as typeof result;
          if (!retry.ok) throw new Error(result.error || "Enregistrement du texte reconnu impossible.");
        } catch (error) {
          ocrFailure = error instanceof Error ? error.message : "Reconnaissance OCR impossible.";
        }
        if (ocrFailure) {
          setQuarantineMessage(ocrFailure + " Conservation de l’original en cours…");
          const retry = await fetch("/api/bersa-corpus-document-quarantine", {
            method: "POST",
            headers: { authorization: "Bearer " + token, "content-type": "application/json" },
            body: JSON.stringify({
              dossierId: selected.dossierId, candidateId: selected.candidateId,
              contentType: quarantineContentType, sourceEncoding: "base64",
              acquisitionMethod: "manual_file_upload",
              sourceUrl: quarantineSourceUrl || selected.canonicalUrl,
              sourceTitle: quarantineSourceTitle || selected.title,
              sourceProvider: quarantineSourceProvider || selected.provider,
              sourceExcerpt: quarantineSourceExcerpt || selected.excerpt,
              sourceFileName: quarantinePdfFile?.name || "",
              sourceContent,
              ...(result.document?.documentId ? { completedPendingDocumentId: result.document.documentId } : {}),
              mode: "store-original",
            }),
          });
          result = await retry.json() as typeof result;
          if (!retry.ok) throw new Error(result.error || "Conservation de l’original impossible.");
        }
      } else if (!response.ok) throw new Error(result.error || "Mise en quarantaine impossible.");
      setWorkflowDocumentReady(true);
      if (result.document?.documentId) {
        setSelectedQuarantineDocumentIds((current) => current.includes(result.document!.documentId!) ? current : [...current, result.document!.documentId!]);
      }
      void loadQuarantinedDocuments(true, result.document?.candidateId || selected.candidateId);
      if (result.extractionPending) {
        setQuarantineMessage("Original conservé en quarantaine ; aucune reconnaissance OCR ne bloque la suite.");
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
          const dossierDocuments: QuarantineDocument[] = [];
          const pageSize = 100;
          for (let offset = 0; ; offset += pageSize) {
            const response = await fetch(
              "/api/bersa-corpus-document-quarantine?dossierId=" + encodeURIComponent(dossierId)
                + "&limit=" + pageSize + "&offset=" + offset,
              {
                headers: { authorization: "Bearer " + token }, cache: "no-store",
                signal: AbortSignal.timeout(30_000),
              },
            );
            const result = await response.json().catch(() => ({})) as { error?: string; documents?: QuarantineDocument[] };
            if (!response.ok) throw new Error(result.error || "HTTP " + response.status);
            const page = result.documents ?? [];
            dossierDocuments.push(...page);
            if (page.length < pageSize) break;
            if (offset + pageSize > Number.MAX_SAFE_INTEGER - pageSize) {
              throw new Error("Pagination documentaire interrompue : limite technique de parcours atteinte.");
            }
          }
          return { dossierId, documents: dossierDocuments, error: "" };
        } catch (cause) {
          return { dossierId, documents: [] as QuarantineDocument[], error: cause instanceof Error ? cause.message : "Erreur réseau" };
        }
      }));
      const successfulResponses = responses.filter((item) => !item.error);
      const failedDossiers = responses.filter((item) => item.error);
      if (!successfulResponses.length) {
        throw new Error("Aucun dossier de quarantaine n’a pu être actualisé. Vos documents déjà enregistrés restent conservés ; réessayez l’actualisation.");
      }
      const fetchedDocuments = responses.flatMap((item) => item.documents)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      // Keep one visible row per original. A newly extracted text version
      // supersedes its original-only placeholder without deleting the audit row.
      const latestByOriginal = new Map<string, QuarantineDocument>();
      for (const item of fetchedDocuments) {
        const key = item.original_storage_path || item.document_id;
        if (!latestByOriginal.has(key)) latestByOriginal.set(key, item);
      }
      const fetchedById = new Map([...latestByOriginal.values()].map((item) => [item.document_id, item]));
      // Hide documents already committed to the durable training corpus.
      // The corpus status endpoint is the source of truth after a page reload;
      // relying only on completedDocumentIds made imported files reappear.
      let committedDocumentIds = new Set<string>();
      try {
        const corpusStatusResponse = await fetch(
          "/api/bersa-corpus-document-quarantine?corpusStatus=1&corpusId=" + encodeURIComponent(corpusId),
          { headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(15_000) },
        );
        if (corpusStatusResponse.ok) {
          const corpusStatus = await corpusStatusResponse.json() as {
            documents?: Array<{ documentId?: string }>;
          };
          committedDocumentIds = new Set((corpusStatus.documents || [])
            .map((item) => String(item.documentId || ""))
            .filter(Boolean));
        }
      } catch {
        // A temporary corpus-status outage must not hide documents that may
        // still need operator review.
      }
      // A failed dossier is not an empty dossier. Preserve its last known rows
      // so a transient network/API failure cannot make saved documents vanish
      // from the operator's working list.
      const failedDossierIds = new Set(failedDossiers.map((item) => item.dossierId));
      const documentsById = new Map([...fetchedById].filter(([id]) => !committedDocumentIds.has(id)));
      if (failedDossierIds.size) {
        for (const previous of quarantineDocuments) {
          if (failedDossierIds.has(previous.dossier_id)
            && !committedDocumentIds.has(previous.document_id)
            && !documentsById.has(previous.document_id)) {
            documentsById.set(previous.document_id, previous);
          }
        }
      }
      const documents = [...documentsById.values()]
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      setQuarantineDocuments(documents);
      if (!failedDossiers.length) {
        const visibleIds = new Set(documents.map((document) => document.document_id));
        setSelectedQuarantineDocumentIds((current) => current.filter((id) => visibleIds.has(id)));
      }
      if (candidateIdToSelect) {
        const matchingDocument = documents.find((document) => document.candidate_id === candidateIdToSelect);
        if (matchingDocument) setSelectedQuarantineDocumentIds((current) => current.includes(matchingDocument.document_id) ? current : [...current, matchingDocument.document_id]);
      }
      if (failedDossiers.length) {
        setQuarantineMessage("Liste partiellement actualisée : " + documents.length + " document(s) affiché(s). Dossiers temporairement indisponibles : " +
          failedDossiers.map((item) => item.dossierId).join(", ") + ". Vos fichiers restent conservés ; utilisez Actualiser pour réessayer.");
      } else if (!quiet) {
        setQuarantineMessage(documents.length + " document(s) en quarantaine.");
      }
      return true;
    } catch (error) {
      if (!quiet) setQuarantineMessage(error instanceof Error ? error.message : "Lecture de la quarantaine impossible.");
      return false;
    } finally { setQuarantineListBusy(false); }
  }

  async function deleteQuarantinedDocument(document: QuarantineDocument) {
    if (quarantineDeleteBusyIds.includes(document.document_id)) return;
    const confirmed = window.confirm("Supprimer définitivement ce document de BERSA ? Son original, son texte extrait et ses index seront supprimés ; les fichiers réellement partagés avec un autre document seront préservés.");
    if (!confirmed) return;
    setQuarantineDeleteBusyIds((current) => [...current, document.document_id]);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-quarantine", {
        method: "DELETE",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ documentId: document.document_id }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; warning?: string; removedFromTrainingCorpus?: boolean; candidateMetadataDeleted?: boolean };
      if (!response.ok) throw new Error(result.error || "Suppression impossible.");
      setQuarantineDocuments((current) => current.filter((item) => item.document_id !== document.document_id));
      setSelectedQuarantineDocumentIds((current) => current.filter((id) => id !== document.document_id));
      setQualityReport((current) => current.filter((item) => item.documentId !== document.document_id));
      try {
        const statusResponse = await fetch(
          "/api/bersa-corpus-document-quarantine?corpusStatus=1&corpusId=" + encodeURIComponent(corpusId),
          { headers: { authorization: "Bearer " + token }, cache: "no-store", signal: AbortSignal.timeout(10_000) },
        );
        if (statusResponse.ok) {
          const status = await statusResponse.json() as {
            corpusId?: string; trainingPreparedCount?: number; trainingCorpusTotalRecords?: number;
            documents?: Array<{ documentId: string; dossierId: string; title: string }>;
          };
          const documents = Array.isArray(status.documents) ? status.documents : [];
          setCorpusIntegrationResult({
            accepted: 0,
            alreadyIndexed: status.trainingPreparedCount || documents.length,
            groups: new Set(documents.map((item) => item.dossierId)).size,
            corpusId: status.corpusId || corpusId,
            trainingPrepared: status.trainingPreparedCount || documents.length,
            trainingTotal: status.trainingCorpusTotalRecords || 0,
            trainingImportErrors: [],
            trainingImportDiagnostics: [],
            documents,
          });
        }
      } catch {
        // A status refresh must never undo a successful document deletion.
      }
      setQuarantineMessage(result.removedFromTrainingCorpus
        ? "Document supprimé de la quarantaine, des index et exclu du prochain entraînement."
        : result.warning || "Document supprimé de la quarantaine et de ses index.");
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Suppression du document impossible.");
    } finally {
      setQuarantineDeleteBusyIds((current) => current.filter((id) => id !== document.document_id));
    }
  }

  async function resumeQuarantinedDocument(document: QuarantineDocument): Promise<boolean> {
    if (quarantineResumeBusyIds.includes(document.document_id)) return false;
    setQuarantineResumeBusyIds((current) => [...current, document.document_id]);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");

      const endpoint = "/api/bersa-corpus-document-quarantine?documentId="
        + encodeURIComponent(document.document_id);
      let downloaded = false;
      let downloadLabel = "";
      const ocrFailureMessage = "";

      // Reprendre récupère d'abord l'original vérifié, sans modifier ni supprimer
      // la fiche. Si l'original historique n'existe pas, le texte extrait reste
      // téléchargeable indépendamment.
      const originalResponse = await fetch(endpoint + "&original=1", {
        headers: { authorization: "Bearer " + token },
        cache: "no-store",
        signal: AbortSignal.timeout(60_000),
      });
      if (originalResponse.ok) {
        const blob = await originalResponse.blob();
        const disposition = originalResponse.headers.get("content-disposition") || "";
        const fileName = disposition.match(/filename="([^"]+)"/i)?.[1]
          || ("bersa-original-" + document.document_id.slice(0, 8));
        const needsOcrRecovery = true; // Explicit operator action always performs a fresh OCR pass.
        const ocrCapableOriginal = document.media_type === "application/pdf"
          || document.media_type.startsWith("image/");
        if (needsOcrRecovery && ocrCapableOriginal) {
          try {
            setQuarantineMessage("Reprise de l’extraction du document conservé…");
            const file = new File([blob], fileName, { type: document.media_type });
            const { runBersaDocumentOcr } = await import("../../bersa-ai/model/document-ocr");
            const ocr = await runBersaDocumentOcr(file, {
              maximumPdfPages: 30_000,
              maximumImageDimension: 2000,
              maximumOutputCharacters: 10_000_000,
              onProgress: (progress, status) => {
                setQuarantineMessage(status + " · " + Math.round(progress * 100) + "%");
              },
            });
            if (!ocr.text.trim()) throw new Error("Aucun texte lisible reconnu ; l’original reste conservé.");
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let offset = 0; offset < bytes.length; offset += 0x8000) {
              binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
            }
            const retry = await fetch("/api/bersa-corpus-document-quarantine", {
              method: "POST",
              headers: { authorization: "Bearer " + token, "content-type": "application/json" },
              body: JSON.stringify({
                dossierId: document.dossier_id, candidateId: document.candidate_id,
                sourceUrl: document.requested_url, sourceTitle: fileName,
                sourceProvider: "BERSA-LM · reprise OCR",
                sourceExcerpt: "Texte extrait de l’original conservé en quarantaine.",
                sourceFileName: fileName, contentType: document.media_type,
                sourceEncoding: "base64", acquisitionMethod: document.acquisition_method || "manual_file_upload",
                sourceContent: btoa(binary), ocrText: ocr.text,
                ocrPagesScanned: ocr.pagesScanned, ocrTotalPages: ocr.totalPages,
                ocrPartial: ocr.pagesScanned < ocr.totalPages, ocrWarnings: ocr.warnings,
                completedPendingDocumentId: document.document_id,
              }),
            });
            const recovered = await retry.json() as {
              error?: string; extractionPending?: boolean; characterCount?: number;
              document?: { extractionPending?: boolean; extractionIncomplete?: boolean; ocrPartial?: boolean };
            };
            if (!retry.ok) throw new Error(recovered.error || "Enregistrement du texte reconnu impossible.");
            const stillIncomplete = recovered.extractionPending === true
              || recovered.document?.extractionPending === true
              || recovered.document?.extractionIncomplete === true
              || recovered.document?.ocrPartial === true;
            const refreshed = await loadQuarantinedDocuments(true);
            if (stillIncomplete) {
              setQuarantineMessage("OCR enregistré (" + (recovered.characterCount || ocr.text.length).toLocaleString()
                + " caractères), mais le document reste incomplet : vérifiez les pages et relancez l’OCR. "
                + (refreshed ? "Liste actualisée." : "Actualisez la liste."));
              return false;
            }
            setQuarantineMessage("Extraction terminée : " + (recovered.characterCount || ocr.text.length).toLocaleString()
              + " caractères reconnus et conservés. " + (refreshed ? "Liste actualisée." : "Actualisez la liste pour vérifier le nouvel état."));
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : "Reprise OCR impossible.";
            setQuarantineMessage("OCR non terminé : " + message
              + " L’original reste en quarantaine. Utilisez le bouton « Original » pour le télécharger.");
            return false;
          }
        }
        // Non-image documents (TXT, DOCX, RTF, EPUB, ODT, etc.) do not need OCR.
        // Re-submit their preserved original through the server's native extractor
        // and transactionally replace the incomplete quarantine text in place.
        if (!ocrCapableOriginal) {
          setQuarantineMessage("Nouvelle extraction du fichier original avec le moteur natif BERSA…");
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let offset = 0; offset < bytes.length; offset += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
          }
          const retry = await fetch("/api/bersa-corpus-document-quarantine", {
            method: "POST",
            headers: { authorization: "Bearer " + token, "content-type": "application/json" },
            body: JSON.stringify({
              dossierId: document.dossier_id,
              candidateId: document.candidate_id,
              sourceUrl: document.requested_url,
              sourceTitle: fileName,
              sourceProvider: "BERSA-LM · reprise extraction native",
              sourceExcerpt: "Nouvelle extraction native depuis l’original conservé.",
              sourceFileName: fileName,
              contentType: document.media_type,
              sourceEncoding: "base64",
              acquisitionMethod: document.acquisition_method || "manual_file_upload",
              sourceContent: btoa(binary),
              completedPendingDocumentId: document.document_id,
            }),
          });
          const recovered = await retry.json() as {
            error?: string; characterCount?: number; trainingEligible?: boolean;
            document?: { extractionPending?: boolean; extractionIncomplete?: boolean; ocrPartial?: boolean };
          };
          if (!retry.ok) throw new Error(recovered.error || "Nouvelle extraction native impossible.");
          const stillIncomplete = recovered.document?.extractionPending === true
            || recovered.document?.extractionIncomplete === true
            || recovered.document?.ocrPartial === true;
          const refreshed = await loadQuarantinedDocuments(true);
          setQuarantineMessage(stillIncomplete
            ? "Nouvelle extraction enregistrée (" + (recovered.characterCount || 0).toLocaleString()
              + " caractères), mais des contrôles signalent encore un texte incomplet. "
              + (refreshed ? "Liste actualisée." : "Actualisez la liste.")
            : "Extraction native reprise et texte conservé (" + (recovered.characterCount || 0).toLocaleString()
              + " caractères). " + (recovered.trainingEligible ? "Document techniquement validé. " : "Document prêt pour contrôle de validation. ")
              + (refreshed ? "Liste actualisée." : "Actualisez la liste."));
          return !stillIncomplete;
        }
        const objectUrl = URL.createObjectURL(blob);
        const link = window.document.createElement("a");
        link.href = objectUrl;
        link.download = fileName;
        link.style.display = "none";
        window.document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        downloaded = true;
        downloadLabel = "original";
      } else {
        const textResponse = await fetch(endpoint, {
          headers: { authorization: "Bearer " + token },
          cache: "no-store",
          signal: AbortSignal.timeout(60_000),
        });
        const result = await textResponse.json().catch(() => ({})) as {
          error?: string; content?: string; document?: { documentId?: string };
        };
        if (!textResponse.ok) throw new Error(result.error || "Récupération du document impossible.");
        const extractedText = typeof result.content === "string" ? result.content : "";
        if (extractedText.trim() && extractedText.trim().toUpperCase() !== "OCR EN ATTENTE") {
          const blob = new Blob([extractedText], { type: "text/plain;charset=utf-8" });
          const objectUrl = URL.createObjectURL(blob);
          const link = window.document.createElement("a");
          link.href = objectUrl;
          link.download = "bersa-texte-" + document.document_id.slice(0, 8) + ".txt";
          link.style.display = "none";
          window.document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
          downloaded = true;
          downloadLabel = "texte extrait";
        }
      }

      // L'actualisation est une opération distincte du téléchargement : elle
      // relit le registre et met à jour l'état sans toucher aux fichiers.
      const refreshed = await loadQuarantinedDocuments(true);
      if (downloaded) {
        setQuarantineMessage(ocrFailureMessage
          ? "OCR non terminé : " + ocrFailureMessage + " · " + downloadLabel + " téléchargé et original conservé. Relancez après correction du fichier ou vérifiez sa lisibilité."
          : "Reprise effectuée : " + downloadLabel + " téléchargé. "
            + (refreshed ? "État de la quarantaine actualisé." : "Le téléchargement est conservé ; actualisation à réessayer."));
      } else {
        setQuarantineMessage(refreshed
          ? "État actualisé. Aucun original ni texte exploitable n'est disponible pour ce document ; l'original reste conservé en quarantaine."
          : "Aucun téléchargement effectué et actualisation impossible. Le document n'a pas été supprimé.");
      }
      return false;
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Reprise du document impossible.");
      return false;
    } finally {
      setQuarantineResumeBusyIds((current) => current.filter((id) => id !== document.document_id));
    }
  }

  async function downloadQuarantinedOriginal(document: QuarantineDocument) {
    if (quarantineDownloadBusyIds.includes(document.document_id)) return;
    setQuarantineDownloadBusyIds((current) => [...current, document.document_id]);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const endpoint = "/api/bersa-corpus-document-quarantine?documentId=" + encodeURIComponent(document.document_id) + "&original=1";
      const response = await fetch(endpoint, {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
        signal: AbortSignal.timeout(60_000),
      });
      if (response.ok) {
        const blob = await response.blob();
        const disposition = response.headers.get("content-disposition") || "";
        const fileName = disposition.match(/filename="([^"]+)"/i)?.[1]
          || ("bersa-original-" + document.document_id.slice(0, 8));
        const objectUrl = URL.createObjectURL(blob);
        const link = window.document.createElement("a");
        link.href = objectUrl; link.download = fileName; link.style.display = "none";
        window.document.body.appendChild(link); link.click(); link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        setQuarantineMessage("Fichier original téléchargé. Le document et son texte n’ont pas été modifiés.");
        return;
      }
      // Legacy entries may not have a private original copy. Offer the exact
      // source URL saved during step one rather than silently failing.
      const sourceUrl = document.final_url || document.requested_url;
      if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
        window.open(sourceUrl, "_blank", "noopener,noreferrer");
        setQuarantineMessage("Copie originale indisponible dans le stockage privé : lien de la première étape ouvert.");
      } else {
        const detail = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(detail.error || "Original et lien source indisponibles.");
      }
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Téléchargement original impossible.");
    } finally {
      setQuarantineDownloadBusyIds((current) => current.filter((id) => id !== document.document_id));
    }
  }

  async function resumePendingOcrDocuments() {
    if (pendingOcrRecoveryBusy) return;
    const pendingDocuments = quarantineDocuments.filter((document) =>
      document.extraction_pending === true || document.extraction_incomplete === true || document.ocr_partial === true,
    );
    if (!pendingDocuments.length) {
      setQuarantineMessage("Aucune extraction incomplète en attente.");
      return;
    }
    setPendingOcrRecoveryBusy(true);
    try {
      let recoveredCount = 0;
      let failedCount = 0;
      for (let index = 0; index < pendingDocuments.length; index += 1) {
        const document = pendingDocuments[index];
        if (!document) continue;
        const isOcrSource = document.media_type === "application/pdf" || document.media_type.startsWith("image/");
        setQuarantineMessage((isOcrSource ? "OCR" : "Extraction native") + " · document " + (index + 1) + "/" + pendingDocuments.length
          + " · " + document.extracted_characters.toLocaleString() + " caractères actuellement extraits…");
        if (await resumeQuarantinedDocument(document)) recoveredCount += 1;
        else failedCount += 1;
        // Continue through the queue so one damaged PDF cannot block recovery
        // of the remaining documents; count only server-confirmed OCR saves.
      }
      await loadQuarantinedDocuments(true);
      setQuarantineMessage("Extraction confirmée pour " + recoveredCount + "/" + pendingDocuments.length
        + " document(s). " + failedCount + " reprise(s) à vérifier. Les originaux restent conservés.");
    } finally {
      setPendingOcrRecoveryBusy(false);
    }
  }

  async function runMainDocumentSearch() {
    const query = documentSearchQuery.trim();
    if (query.length < 3 || documentSearchBusy) return;
    setWorkflowStep(1);
    setWorkflowDocumentReady(false);
    setResearchSelectedId("");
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
      const ok = await loadResearchCandidates(query);
      if (!ok) setDocumentSearchWarnings(["La recherche n’a pas abouti. Vérifiez votre connexion et votre accès opérateur."]);
    } catch (error) {
      setDocumentSearchWarnings([error instanceof Error ? error.message : "La recherche documentaire est momentanément indisponible."]);
    } finally {
      setDocumentSearchBusy(false);
    }
  }

  async function validateSelectedQuarantineDocuments() {
    if (!selectedQuarantineDocumentIds.length || qualityBusy) return;
    setQualityBusy(true);
    setQualityReport([]);
    
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const idsToVerify = [...selectedQuarantineDocumentIds];
      const report: Array<{ documentId: string; title: string; valid: boolean; detail: string }> = [];
      const verificationChunkSize = 20;
      for (let start = 0; start < idsToVerify.length; start += verificationChunkSize) {
        const chunk = idsToVerify.slice(start, start + verificationChunkSize);
        setQuarantineMessage("Contrôle documentaire · " + Math.min(start + chunk.length, idsToVerify.length)
          + " / " + idsToVerify.length + " documents…");
        const chunkReport = await Promise.all(chunk.map(async (documentId) => {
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
          if (result.integrityVerified !== true) metadataProblems.push("empreinte du texte non confirmée par le serveur");
          // L'original est vérifié lorsqu'il existe ; les anciens enregistrements
          // sans copie originale restent contrôlables à partir du texte conservé.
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
          const marked = await markResponse.json() as { error?: string; integrityVerified?: boolean; trainingEligible?: boolean };
          if (!markResponse.ok || marked.integrityVerified !== true || marked.trainingEligible !== true) {
            throw new Error(marked.error || "Texte trop court ou non admissible : au moins 200 caractères exploitables sont requis pour le corpus.");
          }
          return { documentId, title: documentId, valid: true,
            detail: content.length.toLocaleString() + " caractères conservés · empreintes SHA-256 vérifiées" };
        } catch (cause) {
          return { documentId, title: documentId, valid: false,
            detail: cause instanceof Error ? cause.message : "Vérification impossible" };
        }
        }));
        report.push(...chunkReport);
        setQualityReport([...report]);
      }
      setQualityReport(report);
      // Ce rapport confirme uniquement la qualité technique des documents sélectionnés.
      setWorkflowStep(3);
    } catch (cause) {
      setQuarantineMessage(cause instanceof Error ? cause.message : "Vérification documentaire impossible.");
    } finally { setQualityBusy(false); }
  }

  async function integrateSelectedQuarantineDocuments() {
    if (corpusIntegrationBusy || !selectedQuarantineDocumentIds.length || qualityReport.some((item) => !item.valid)) return;
    setCorpusIntegrationBusy(true);
    setCorpusMessage("");
    setCorpusIntegrationResult(null);
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      type CorpusImportResult = {
        error?: string; archivedCount?: number; alreadyIndexedCount?: number;
        dossierCount?: number; collectionId?: string; trainingEligible?: boolean; indexed?: boolean; trainingPreparedCount?: number;
        trainingCorpusTotalRecords?: number;
        trainingImportErrors?: Array<{ dossierId: string; error: string }>;
        trainingImports?: Array<{ dossierId: string; newlyRejectedRecords?: number; preparationDuplicates?: number; totalAcceptedRecords?: number; rejectionReasons?: Array<{ reason: string; count: number }> }>;
        documents?: Array<{ documentId: string; title: string; dossierId: string; sourceUrl?: string; finalUrl?: string }>;
        completedDocumentIds?: string[];
      };
      const selectedIds = [...new Set(selectedQuarantineDocumentIds)];
      const chunkSize = 1;
      const importResults: CorpusImportResult[] = [];
      for (let start = 0; start < selectedIds.length; start += chunkSize) {
        const chunk = selectedIds.slice(start, start + chunkSize);
        setCorpusMessage("Intégration du lot " + (Math.floor(start / chunkSize) + 1)
          + " · " + Math.min(start + chunk.length, selectedIds.length) + " / " + selectedIds.length + " documents…");
        const requestBody = JSON.stringify({
          mode: "archive",
          collectionId: corpusId,
          documentIds: chunk,
        });
        let response: Response | null = null;
        let batchResult: CorpusImportResult = {};
        let transientAttempt = 0;
        // Le serveur protège les opérations d'administration par une limite
        // temporelle. Une intégration volumineuse attend son renouvellement.
        // Les erreurs réseau et 5xx sont aussi reprises : l'index et l'import
        // append-only sont idempotents, donc un accusé perdu ne duplique pas le lot.
        while (true) {
          try {
            response = await fetch("/api/bersa-corpus-document-quarantine", {
              method: "POST",
              headers: { authorization: "Bearer " + token, "content-type": "application/json" },
              body: requestBody,
              signal: AbortSignal.timeout(120_000),
            });
            batchResult = await response.json().catch(() => ({})) as CorpusImportResult;
          } catch (cause) {
            if (transientAttempt >= 3) throw cause;
            const retryDelaySeconds = 2 ** (transientAttempt + 1);
            transientAttempt += 1;
            setCorpusMessage("Connexion interrompue · reprise sécurisée du lot dans "
              + retryDelaySeconds + " s…");
            await new Promise((resolve) => window.setTimeout(resolve, retryDelaySeconds * 1000));
            continue;
          }
          if (response.status === 429) {
            const retryAfterHeader = Number(response.headers.get("retry-after"));
            const retryAfterSeconds = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
              ? Math.max(1, Math.ceil(retryAfterHeader))
              : 60;
            setCorpusMessage("Protection temporaire du serveur · reprise automatique dans "
              + retryAfterSeconds + " s…");
            await new Promise((resolve) => window.setTimeout(resolve, retryAfterSeconds * 1000));
            continue;
          }
          if (response.status >= 500 && response.status <= 599 && transientAttempt < 3) {
            const retryDelaySeconds = 2 ** (transientAttempt + 1);
            transientAttempt += 1;
            setCorpusMessage("Serveur temporairement indisponible · nouvelle tentative dans "
              + retryDelaySeconds + " s…");
            await new Promise((resolve) => window.setTimeout(resolve, retryDelaySeconds * 1000));
            continue;
          }
          break;
        }
        if (!response?.ok || batchResult.indexed !== true) {
          const completed = importResults.reduce((total, item) => total + (item.archivedCount || 0) + (item.alreadyIndexedCount || 0), 0);
          throw new Error((batchResult.error || "Indexation dans le corpus BERSA-LM impossible.")
            + (completed ? " " + completed + " document(s) du parcours ont déjà été traités ; relancez l'intégration pour reprendre sans doublons." : ""));
        }
        importResults.push(batchResult);
      }
      const corpusTotalsByDossier = new Map<string, number>();
      for (const imported of importResults) {
        for (const dossier of imported.trainingImports || []) {
          corpusTotalsByDossier.set(dossier.dossierId, Number(dossier.totalAcceptedRecords) || 0);
        }
      }
      const result: CorpusImportResult = {
        indexed: importResults.length > 0 && importResults.every((item) => item.indexed === true),
        collectionId: corpusId,
        archivedCount: importResults.reduce((total, item) => total + (item.archivedCount || 0), 0),
        alreadyIndexedCount: importResults.reduce((total, item) => total + (item.alreadyIndexedCount || 0), 0),
        dossierCount: new Set(importResults.flatMap((item) => item.documents || []).map((item) => item.dossierId)).size,
        trainingPreparedCount: importResults.reduce((total, item) => total + (item.trainingPreparedCount || 0), 0),
        trainingCorpusTotalRecords: [...corpusTotalsByDossier.values()].reduce((total, count) => total + count, 0),
        trainingImportErrors: importResults.flatMap((item) => item.trainingImportErrors || []),
        trainingImports: importResults.flatMap((item) => item.trainingImports || []),
        documents: importResults.flatMap((item) => item.documents || []),
        completedDocumentIds: importResults.flatMap((item) => item.completedDocumentIds || []),
      };
      if (result.indexed !== true) {
        throw new Error("Aucun lot documentaire n'a été confirmé par le corpus.");
      }
      const completedIds = new Set(Array.isArray(result.completedDocumentIds)
        ? result.completedDocumentIds
        : []);
      // Seuls les documents indexés ET admis sans rejet au lot durable quittent
      // le parcours. Les autres restent visibles et peuvent être repris.
      setQuarantineDocuments((current) => current.filter((item) => !completedIds.has(item.document_id)));
      setSelectedQuarantineDocumentIds((current) => current.filter((id) => !completedIds.has(id)));
      setQualityReport((current) => current.filter((item) => !completedIds.has(item.documentId)));
      setCorpusIntegrationResult({
        accepted: (result.archivedCount || 0) + (result.alreadyIndexedCount || 0),
        alreadyIndexed: result.alreadyIndexedCount || 0,
        groups: result.dossierCount || 0,
        corpusId: result.collectionId || corpusId,
        trainingPrepared: result.trainingPreparedCount || 0,
        trainingTotal: result.trainingCorpusTotalRecords || 0,
        trainingImportErrors: Array.isArray(result.trainingImportErrors) ? result.trainingImportErrors : [],
        trainingImportDiagnostics: Array.isArray(result.trainingImports) ? result.trainingImports.map((item) => ({
          dossierId: item.dossierId,
          newlyRejectedRecords: Number(item.newlyRejectedRecords) || 0,
          preparationDuplicates: Number(item.preparationDuplicates) || 0,
          rejectionReasons: Array.isArray(item.rejectionReasons)
            ? item.rejectionReasons.filter((reason) => reason && typeof reason.reason === "string")
              .slice(0, 12).map((reason) => ({ reason: reason.reason.slice(0, 240), count: Number(reason.count) || 0 }))
            : [],
        })) : [],
        documents: result.documents || [],
      });
      setWorkflowStep(4);
      setCorpusMessage("");
    } catch (cause) {
      setCorpusMessage(cause instanceof Error ? cause.message : "Indexation dans le corpus BERSA-LM impossible.");
    } finally {
      setCorpusIntegrationBusy(false);
    }
  }

  const selectedWorkflowCandidate = researchCandidates.find((item) => item.canonicalUrl === selectedSource?.url)
    || (researchSelectedId ? researchCandidates.find((item) => item.candidateId === researchSelectedId) : undefined);
  const dossierLabel = (id: string) => ({
    general: "Général / à préciser", education: "Éducation", science: "Sciences",
    mathematics: "Mathématiques", "law-governance": "Droit et gouvernance",
    "history-culture": "Histoire et culture", technology: "Technologie",
    "economy-development": "Économie et développement", health: "Santé",
    environment: "Environnement",
  } as Record<string, string>)[id] || "À classer";
  const displayedTrainingDiagnostics = (() => {
    const grouped = new Map<string, {
      dossierId: string;
      newlyRejectedRecords: number;
      preparationDuplicates: number;
      rejectionReasons: Map<string, number>;
    }>();
    for (const item of corpusIntegrationResult?.trainingImportDiagnostics ?? []) {
      let current = grouped.get(item.dossierId);
      if (!current) {
        current = {
          dossierId: item.dossierId,
          newlyRejectedRecords: 0,
          preparationDuplicates: 0,
          rejectionReasons: new Map<string, number>(),
        };
        grouped.set(item.dossierId, current);
      }
      current.newlyRejectedRecords += item.newlyRejectedRecords;
      current.preparationDuplicates += item.preparationDuplicates;
      for (const reason of item.rejectionReasons ?? []) {
        current.rejectionReasons.set(reason.reason, (current.rejectionReasons.get(reason.reason) ?? 0) + reason.count);
      }
    }
    return [...grouped.values()].map((item) => ({
      dossierId: item.dossierId,
      newlyRejectedRecords: item.newlyRejectedRecords,
      preparationDuplicates: item.preparationDuplicates,
      rejectionReasons: [...item.rejectionReasons.entries()].map(([reason, count]) => ({ reason, count })),
    }));
  })();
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
    const candidate = researchCandidates.find((item) => item.canonicalUrl === source.url);
    setSelectedSource(source);
    setSourceContentVisible(false);
    setQuarantineSourceUrl(source.url);
    setQuarantinePdfFile(null);
    setQuarantineContent("");
    setQuarantineContentType("text/html");
    setWorkflowDocumentReady(false);
    setSourceReader(null);
    setQuarantineMessage("");
    setResearchSelectedId(candidate?.candidateId || "");
    setWorkflowStep(1);
    const sourceToOpen = candidate || {
      dossierId: corpusDossier, candidateId: "", canonicalUrl: source.url,
      title: source.title, provider: "URL directe", excerpt: source.excerpt,
    } as ResearchCandidate;
    void openSourceInReader(sourceToOpen);
  }

  function showQuarantineStep() {
    if (sourceDownloadBusy || !workflowDocumentReady) return;
    setWorkflowStep(2);
    void loadQuarantinedDocuments(true);
  }

  const workflowLabels = ["Recherche", "Fichiers", "Contrôle", "Corpus", "Résultat"];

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
        {researchMessage && <p role="status" aria-live="polite" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900">{researchMessage}</p>}
        {documentSearchWarnings.length > 0 && <div role="status" aria-live="polite" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          <p className="font-semibold">Certaines sources n’ont pas répondu :</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">{documentSearchWarnings.slice(0, 8).map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </div>}
        {!documentSearchBusy && researchMessage && documentSearchSources.length === 0 && <p role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-700">
          Aucun résultat exploitable n’a été reçu pour cette recherche. Modifiez les termes ou réessayez ; aucun résultat n’est inventé.
        </p>}
        {documentSearchSources.length > 0 && <div className="space-y-2" aria-live="polite">
          {documentSearchSources.slice(0, visibleResearchResults).map((source, index) => {
            return <a key={source.url + index} href={source.url} target="_blank"
              rel="noopener noreferrer" referrerPolicy="no-referrer"
              onClick={(event) => {
                event.preventDefault();
                openSearchResult(source);
              }}
              aria-label={"Ouvrir le résultat original : " + (source.title || source.url)}
              className="block rounded-lg border border-slate-200 px-3 py-3 outline-none transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:ring-2 focus-visible:ring-blue-600">
              <span className="mb-1 inline-flex flex-wrap items-center gap-1">
                <span className="inline-flex max-w-full rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{source.provider}</span>
                {source.openAccess && <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">Accès ouvert signalé</span>}{source.downloadable && !source.openAccess && <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">Lien de fichier direct à vérifier</span>}
              </span>
              <span className="block break-words text-sm font-semibold leading-5 text-blue-800 underline underline-offset-2">{source.title || source.url}</span>
              <span className="mt-1 block break-all text-[11px] text-blue-700 underline">{source.url}</span>
              {source.excerpt && <span className="mt-2 block line-clamp-3 text-xs leading-5 text-slate-600">{source.excerpt}</span>}
            </a>;
          })}
        </div>}
        {documentSearchSources.length > visibleResearchResults && <Button type="button" variant="outline" className="min-h-11 w-full"
          onClick={() => setVisibleResearchResults((current) => Math.min(documentSearchSources.length, current + 20))}>
          Afficher 20 résultats supplémentaires ({documentSearchSources.length - visibleResearchResults} restants)
        </Button>}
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
              {selectedSource && !sourceReaderBusy && <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-5">
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs" disabled={!selectedSource || sourceDownloadBusy}
                  onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate?.candidateId || "", true, true, selectedSource?.url || "")}>
                  {sourceDownloadBusy ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />}Télécharger
                </Button>
                <Button type="button" size="sm" className="min-h-11 w-full px-1 text-[11px] sm:text-xs" disabled={!selectedSource || sourceDownloadBusy}
                  onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate?.candidateId || "", true, false, selectedSource?.url || "")}>
                  <Database className="mr-1 size-3.5" />Enregistrer
                </Button>
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs"
                  onClick={() => {
                    setQuarantineSourceUrl(selectedSource.url);
                    setQuarantineSourceTitle(selectedSource.title || "");
                    setQuarantineSourceProvider(selectedSource.provider || "");
                    setQuarantineSourceExcerpt(selectedSource.excerpt || "");
                    setWorkflowStep(2);
                    setQuarantineMessage("Source, titre et lien d’origine conservés. Choisissez le fichier téléchargé pour l’ajouter manuellement.");
                    void loadQuarantinedDocuments(true);
                  }}>
                  <Database className="mr-1 size-3.5" />Transmettre
                </Button>
                <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs"
                  onClick={() => void shareSelectedSource(selectedSource)}>
                  <Share2 className="mr-1 size-3.5" />Partager
                </Button>
                {hasResolvableDoi(selectedSource?.url) && <Button type="button" size="sm" variant="outline" className="min-h-11 w-full px-1 text-[11px] sm:text-xs"
                  disabled={sourceDownloadBusy} onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate?.candidateId || "", false, true, selectedSource?.url || "", true)}>
                  <Download className="mr-1 size-3.5" />PDF ouvert
                </Button>}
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
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button type="button" size="sm" variant="outline" disabled={sourceDownloadBusy} onClick={() => void downloadSelectedSourceDocument("", false, true, link.url)}><Download className="mr-1 size-3.5" />Télécharger</Button>
                    <span className="text-[9px] text-slate-500">Puis Suivant pour la quarantaine</span>
                  </div>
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
            ) : sourceReaderBlocked ? (
              <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3 rounded-lg border bg-white p-5 text-center">
                <p className="text-sm font-semibold text-slate-800">Lecture directe indisponible</p>
                <p className="text-xs leading-5 text-slate-600">BERSA conserve le lien d’origine. Essayez « PDF ouvert » si un DOI est disponible, ou utilisez un fichier PDF accessible publiquement. Le site original n’est pas chargé dans ce lecteur.</p>
              </div>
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
        </div>
        {quarantineDocuments.some((document) =>
          document.extraction_pending === true || document.extraction_incomplete === true || document.ocr_partial === true
        ) && <Button type="button" variant="outline" className="min-h-11 w-full justify-center"
          disabled={pendingOcrRecoveryBusy || quarantineResumeBusyIds.length > 0 || quarantineDeleteBusyIds.length > 0 || quarantineDownloadBusyIds.length > 0 || quarantineListBusy}
          onClick={() => void resumePendingOcrDocuments()}>
          {pendingOcrRecoveryBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <FileText className="mr-2 size-4" />}
          {pendingOcrRecoveryBusy ? "Reprise des extractions en cours…" : "Reprendre toutes les extractions incomplètes"}
        </Button>}
        {quarantineDocuments.some((document) =>
          document.extraction_pending === true || document.extraction_incomplete === true || document.ocr_partial === true
        ) && <p className="text-xs leading-5 text-amber-800" role="note">
          Ces fichiers restent conservés. L’OCR ne tourne pas en arrière-plan : lancez la reprise ci-dessus pour retraiter les originaux. Les documents ne seront validés qu’après contrôle complet.
        </p>}
        <div className="space-y-3 rounded-xl border border-dashed border-blue-300 bg-blue-50/70 p-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Ajouter un document</h3>
          </div>
          <input aria-label="Titre du document" type="text" maxLength={500} placeholder="Titre du document (facultatif)" value={quarantineSourceTitle} onChange={(event) => setQuarantineSourceTitle(event.currentTarget.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900" />
          <input id="bersa-step2-manual-source-url" type="url" inputMode="url" placeholder="Lien d’origine (facultatif)" value={quarantineSourceUrl} onChange={(event) => setQuarantineSourceUrl(event.currentTarget.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900" />
          <label className="block text-xs font-semibold text-slate-800">Fichier</label>
          <Button type="button" variant="outline" className="w-full justify-center" disabled={quarantineBusy || sourceDownloadBusy} onClick={() => manualQuarantineFileInputRef.current?.click()}>
            <FileText className="mr-2 size-4" />Choisir un fichier
          </Button>
          <input ref={manualQuarantineFileInputRef} id="bersa-step2-manual-file" type="file" accept="*/*" className="hidden" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (!file) return;
            const extension = file.name.split(".").pop()?.toLowerCase() || "";
            const inferredType = ({
              pdf: "application/pdf",
              docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              odt: "application/vnd.oasis.opendocument.text",
              ods: "application/vnd.oasis.opendocument.spreadsheet",
              odp: "application/vnd.oasis.opendocument.presentation",
              epub: "application/epub+zip",
              rtf: "application/rtf",
              html: "text/html", htm: "text/html", xhtml: "application/xhtml+xml",
              xml: "application/xml", json: "application/json", csv: "text/csv",
              md: "text/markdown", markdown: "text/markdown", tsv: "text/tab-separated-values",
              txt: "text/plain", jsonl: "text/plain", tex: "text/plain", bib: "text/plain", bibtex: "text/plain", rst: "text/plain", yaml: "text/plain", yml: "text/plain", log: "text/plain", ini: "text/plain", toml: "text/plain", sql: "text/plain", css: "text/plain", js: "text/plain", ts: "text/plain", py: "text/plain", r: "text/plain", sh: "text/plain", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
              webp: "image/webp", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
              svg: "image/svg+xml",
            } as Record<string, string>)[extension] || "application/octet-stream";
            setQuarantinePdfFile(file);
            const genericFileTypes = new Set(["", "application/octet-stream", "binary/octet-stream", "application/zip", "application/x-zip-compressed"]);
            setQuarantineContentType(genericFileTypes.has(file.type.toLowerCase()) ? inferredType : file.type);
            setQuarantineContent("");
            setQuarantineMessage("Fichier prêt : " + file.name + ".");
          }} />
          {!quarantinePdfFile && <textarea aria-label="Texte du document" value={quarantineContent} onChange={(event) => { setQuarantineContent(event.currentTarget.value); setQuarantineContentType("text/plain"); }} placeholder="Ou collez ici le texte intégral du document…" rows={4} className="w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm leading-6 text-slate-900" />}
          {(quarantinePdfFile || quarantineContent.trim().length > 0) && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2">
            <span className="min-w-0 break-all text-xs text-slate-700">{quarantinePdfFile ? quarantinePdfFile.name + " · " + (quarantinePdfFile.size / (1024 * 1024)).toFixed(2) + " Mio" : "Texte · " + quarantineContent.length.toLocaleString() + " caractères"}</span>
            <Button type="button" size="sm" disabled={quarantineBusy || sourceDownloadBusy || (quarantinePdfFile ? quarantinePdfFile.size === 0 || quarantinePdfFile.size > 47 * 1024 * 1024 : !quarantineContent.trim())} onClick={() => void quarantineSelectedDocument()}>
              {quarantineBusy ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Database className="mr-1 size-3.5" />}Enregistrer
            </Button>
          </div>}
          {quarantineMessage && <p role="status" aria-live="polite" className="text-xs leading-5 text-slate-700">{quarantineMessage}</p>}
        </div>
        {quarantineDocuments.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Aucun document enregistré.</p>
          : <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2">
              <span className="text-xs text-slate-600">
                Admissibles non intégrés : {unintegratedEligibleDocumentIds.length}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!unintegratedEligibleDocumentIds.length || quarantineListBusy || qualityBusy || corpusIntegrationBusy}
                onClick={() => setSelectedQuarantineDocumentIds((current) =>
                  allEligibleDocumentsSelected
                    ? current.filter((id) => !unintegratedEligibleDocumentIds.includes(id))
                    : [...new Set([...current, ...unintegratedEligibleDocumentIds])],
                )}
              >
                {allEligibleDocumentsSelected ? "Désélectionner les admissibles" : "Sélectionner tous les admissibles"}
              </Button>
            </div>
            {quarantineDocuments.map((document) => <div key={document.document_id} className="flex items-start gap-3 rounded-xl border p-3 hover:bg-slate-50">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input type="checkbox" checked={selectedQuarantineDocumentIds.includes(document.document_id)}
                  onChange={(event) => setSelectedQuarantineDocumentIds((current) => event.target.checked ? [...current, document.document_id] : current.filter((id) => id !== document.document_id))}
                  className="mt-1 size-4 accent-blue-700" />
                <span className="min-w-0 flex-1">
                  <span className="block break-all text-xs font-semibold text-slate-800">{document.document_id}</span>
                  <span className="mt-1 block text-[11px] text-slate-500">{dossierLabel(document.dossier_id)} · {document.media_type} · {document.extracted_characters.toLocaleString()} caractères</span>
                  <span className={"mt-1 inline-flex rounded-md px-2 py-1 text-[10px] font-semibold " + (
                    document.extraction_pending === true ? "bg-amber-50 text-amber-800"
                    : document.training_eligible === true ? "bg-emerald-50 text-emerald-800"
                    : "bg-slate-100 text-slate-700"
                  )}>
                    {document.extraction_pending === true && document.extracted_characters <= 20
                      ? (document.media_type === "application/pdf" || document.media_type.startsWith("image/")
                        ? "OCR à reprendre manuellement · original conservé"
                        : "Extraction à reprendre manuellement · original conservé")
                      : document.extraction_pending === true
                        ? (document.media_type === "application/pdf" || document.media_type.startsWith("image/")
                          ? "OCR incomplet · reprise manuelle disponible · original conservé"
                          : "Extraction incomplète · reprise manuelle disponible · original conservé")
                      : document.extraction_incomplete === true ? "Document conservé · extraction à poursuivre"
                      : document.training_eligible === true ? "Prêt pour intégration"
                      : document.ocr_partial === true ? "Texte reconnu en partie · document conservé"
                      : document.extracted_characters === 0
                        ? "Original conservé · extraction à compléter"
                        : "Prêt pour contrôle"}
                  </span>
                </span>
              </label>
              <div className="relative z-0 isolate flex w-24 shrink-0 flex-col gap-2">
                {(document.extraction_pending === true || document.extraction_incomplete === true || document.ocr_partial === true) && <Button type="button" size="sm" variant="outline" className="relative z-10 min-h-10 w-full touch-manipulation border-blue-200 px-2 text-[11px] text-blue-700 hover:bg-blue-50"
                  disabled={quarantineResumeBusyIds.includes(document.document_id) || quarantineDeleteBusyIds.includes(document.document_id) || quarantineDownloadBusyIds.includes(document.document_id)}
                  onPointerDown={(event) => { event.stopPropagation(); }}
                  onClick={(event) => { event.preventDefault(); event.stopPropagation(); void resumeQuarantinedDocument(document); }}>
                  {quarantineResumeBusyIds.includes(document.document_id) ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <FileText className="mr-1 size-3.5" />}
                  Reprendre
                </Button>}
                <Button type="button" size="sm" variant="outline" className="relative z-10 min-h-10 w-full touch-manipulation border-slate-300 px-2 text-[11px] text-slate-700"
                  disabled={quarantineDownloadBusyIds.includes(document.document_id) || quarantineDeleteBusyIds.includes(document.document_id) || quarantineResumeBusyIds.includes(document.document_id)}
                  onPointerDown={(event) => { event.stopPropagation(); }}
                  onClick={(event) => { event.preventDefault(); event.stopPropagation(); void downloadQuarantinedOriginal(document); }}>
                  {quarantineDownloadBusyIds.includes(document.document_id) ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Download className="mr-1 size-3.5" />}
                  Original
                </Button>
                <Button type="button" size="sm" variant="outline" className="relative z-10 min-h-10 w-full touch-manipulation border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50"
                  disabled={quarantineDeleteBusyIds.includes(document.document_id) || quarantineResumeBusyIds.includes(document.document_id) || quarantineDownloadBusyIds.includes(document.document_id)}
                  onPointerDown={(event) => { event.stopPropagation(); }}
                  onClick={(event) => { event.preventDefault(); event.stopPropagation(); void deleteQuarantinedDocument(document); }}>
                  {quarantineDeleteBusyIds.includes(document.document_id) ? <LoaderCircle className="mr-1 size-3.5 animate-spin" /> : <Trash2 className="mr-1 size-3.5" />}
                  Supprimer
                </Button>
              </div>
            </div>)}
          </div>}
        <div className="grid grid-cols-2 gap-3 border-t pt-3">
          <Button type="button" size="lg" variant="outline" className="min-h-12 w-full justify-center" onClick={() => setWorkflowStep(1)}>← Précédent</Button>
          <Button type="button" size="lg" className="min-h-12 w-full justify-center" disabled={!selectedQuarantineDocumentIds.length || quarantineListBusy || quarantineBusy} onClick={() => setWorkflowStep(3)}>Suivant →</Button>
        </div>
      </section>}

      {workflowStep === 3 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Contrôle des documents</h2>
        
        {qualityReport.length > 0 && <div className="space-y-2">
          {qualityReport.map((item) => {
            return <div key={item.documentId} className="w-full min-w-0 space-y-2 overflow-hidden rounded-xl border p-3">
              <div className="flex w-full min-w-0 flex-col items-start gap-2">
                <span className="block w-full min-w-0 break-all font-mono text-[11px] font-semibold leading-5 text-slate-800">{item.title}</span>
                <span className={"block w-full min-w-0 whitespace-normal break-words text-xs font-semibold leading-5 " + (item.valid ? "text-green-700" : "text-red-700")}>{item.valid ? "Intégrité vérifiée" : item.detail}</span>
                {!item.valid && <Button type="button" size="sm" variant="outline" className="min-h-10 w-full"
                  onClick={() => {
                    setSelectedQuarantineDocumentIds((current) => current.filter((id) => id !== item.documentId));
                                  setWorkflowStep(2);
                  }}>Retirer ce document de la sélection pour le corriger</Button>}
              </div>
              {item.valid && <p className="text-xs leading-5 text-slate-600">Contrôle technique réussi : contenu conservé et empreintes vérifiées.</p>}
            </div>;
          })}
        </div>}
        <div className="grid grid-cols-1 gap-2 border-t pt-3 sm:grid-cols-3">
          <Button type="button" size="lg" variant="outline" className="min-h-11 w-full" onClick={() => setWorkflowStep(2)}>← Précédent</Button>
          <Button type="button" size="lg" variant="outline" className="min-h-11 w-full" disabled={qualityBusy || !selectedQuarantineDocumentIds.length} onClick={() => void validateSelectedQuarantineDocuments()}>
            {qualityBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <ShieldCheck className="mr-2 size-4" />}Vérifier
          </Button>
          <Button type="button" size="lg" className="min-h-11 w-full" disabled={qualityBusy || !qualityReport.length} onClick={() => setWorkflowStep(4)}>Suivant →</Button>
        </div>
      </section>}

      {workflowStep === 4 && <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">Corpus BERSA-LM</h2>
        {corpusMessage && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{corpusMessage}</p>}
        <div className="grid grid-cols-2 gap-2 border-t pt-3">
          <Button type="button" size="lg" variant="outline" onClick={() => setWorkflowStep(3)}>← Précédent</Button>
          <Button type="button" size="lg" disabled={corpusIntegrationBusy || qualityReport.length === 0 || qualityReport.some((item) => !item.valid)}
            onClick={() => void integrateSelectedQuarantineDocuments()}>
            {corpusIntegrationBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Database className="mr-2 size-4" />}Intégrer
          </Button>
          <Button type="button" size="lg" className="col-span-2" disabled={!corpusIntegrationResult || corpusIntegrationBusy} onClick={() => setWorkflowStep(5)}>Suivant →</Button>
        </div>
      </section>}

      {workflowStep === 5 && <section className="space-y-4 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2"><CheckCircle2 className="size-6 text-green-600" /><h2 className="text-base font-bold text-slate-900">Résultat de l’intégration</h2></div>
        {corpusIntegrationResult && <><p className={(corpusIntegrationResult.trainingImportErrors ?? []).length > 0 || corpusIntegrationResult.trainingTotal === 0 ? "rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900" : "rounded-lg border border-green-200 bg-green-50 p-3 text-xs leading-5 text-green-900"}>{(corpusIntegrationResult.trainingImportErrors ?? []).length > 0 ? "Les documents sont indexés, mais la préparation du corpus d’entraînement a rencontré des erreurs. Consultez les détails ci-dessous ; aucun entraînement n’a été lancé." : corpusIntegrationResult.trainingTotal === 0 ? "Les documents sont indexés, mais aucun lot d’entraînement durable n’est confirmé. Le corpus n’est pas encore prêt." : "Le corpus d’entraînement contient des enregistrements persistés. Le contrôle préalable vérifiera les partitions et les exemples avant tout entraînement."}</p>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] text-slate-500">Indexés</p><p className="mt-1 text-xl font-bold tabular-nums">{corpusIntegrationResult.accepted}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] text-slate-500">Préparés</p><p className="mt-1 text-xl font-bold tabular-nums">{corpusIntegrationResult.trainingPrepared}</p></div>
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] text-slate-500">Total corpus</p><p className="mt-1 text-xl font-bold tabular-nums">{corpusIntegrationResult.trainingTotal}</p></div>
          </div>
          {displayedTrainingDiagnostics.some((item) => item.newlyRejectedRecords > 0 || item.preparationDuplicates > 0) && <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-semibold text-amber-900">Contrôle des enregistrements du corpus</p>
            {displayedTrainingDiagnostics.map((item) => <div key={item.dossierId} className="text-xs leading-5 text-amber-800"><p>{dossierLabel(item.dossierId)} : {item.newlyRejectedRecords} rejet(s) technique(s), {item.preparationDuplicates} doublon(s) écarté(s).</p>{item.rejectionReasons.map((reason, index) => <p key={item.dossierId + "-reason-" + index} className="pl-2">• {reason.count} × {reason.reason}</p>)}</div>)}
          </div>}
          {(corpusIntegrationResult.trainingImportErrors ?? []).length > 0 && <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3" role="alert">
            <p className="text-xs font-semibold text-red-900">Préparation du corpus incomplète</p>
            {(corpusIntegrationResult.trainingImportErrors ?? []).map((item, index) => <p key={item.dossierId + "-" + index} className="text-xs leading-5 text-red-800">{dossierLabel(item.dossierId)} : {item.error}</p>)}
          </div>}
          {corpusIntegrationResult.trainingTotal > 0 && corpusIntegrationResult.trainingImportErrors.length === 0 && <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs leading-5 text-blue-900">Le corpus contient des enregistrements persistés et peut être soumis au précontrôle BERSA-MICRO.</p>
            <a href="https://github.com/bersainfos-arch/bersa-com/actions/workflows/bersa-supabase-micro-training.yml" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white">
              <Play className="size-4" />Ouvrir le workflow BERSA-MICRO
            </a>
          </div>}
          <p className="text-[11px] text-slate-500">Corpus : {corpusIntegrationResult.corpusId} · {corpusIntegrationResult.groups} dossier(s)</p>
        </div></>}
        <div className="flex justify-between border-t pt-3">
          <Button type="button" size="sm" variant="outline" onClick={() => setWorkflowStep(4)}>← Précédent</Button>
          <Button type="button" size="sm" onClick={() => { setWorkflowStep(1); setWorkflowDocumentReady(false); setSelectedQuarantineDocumentIds([]); setQualityReport([]); setCorpusIntegrationResult(null); setDocumentSearchSources([]); setResearchSelectedId(""); }}>Nouvelle recherche</Button>
        </div>
      </section>}

      {(sourceDownloadBusy || quarantineMessage || corpusMessage) && workflowStep !== 4 && !(workflowStep === 1 && selectedWorkflowCandidate) && <p role="status" aria-live="polite" className="rounded-xl border bg-white p-3 text-xs leading-5 text-slate-700">{sourceDownloadBusy ? "Traitement du document…" : quarantineMessage || corpusMessage}</p>}
    </main>
  );
}