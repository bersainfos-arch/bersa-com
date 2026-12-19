import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkLocalEngineCapability, streamLocalBersaResponse } from "../../bersa-ai/src/browser-engine";
import { searchPublicWeb, type ResearchSource } from "../../bersa-ai/src/public-web-research";
import { deleteKnowledge, listKnowledge, rankKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import { Activity, BookOpen, CheckCircle2, CircleAlert, Copy, Database, Download, ExternalLink, FileText, Globe2, Library, LoaderCircle, Play, Search, Share2, ShieldCheck, Wrench } from "lucide-react";
import { runBersaDocumentOcr } from "../../bersa-ai/model/document-ocr";

type TestResult = { id: string; label: string; status: "success" | "warning" | "error" | "running"; detail: string };

type RightsCandidate = { dossierId: string; candidateId: string; canonicalUrl: string; title: string; provider: string; excerpt: string; status: string; latestReview: null | { reviewId: string; decision: string; authorization: string; evidenceUrl: string; evidenceDescription: string; humanReviewed: boolean } };
function hasHumanApprovedRights(candidate: RightsCandidate | undefined): boolean {
  return candidate?.latestReview?.decision === "approved" && candidate.latestReview.humanReviewed === true;
}
type DetectedRightsEvidence = { kind: string; label: string; matchedText: string; scope: string; source: string };
type QuarantineDocument = { document_id: string; dossier_id: string; candidate_id: string; requested_url: string; final_url: string; media_type: string; sha256: string; source_byte_length: number; extracted_characters: number; extraction_status: string; training_eligible: false; retrieved_at: string; created_at: string; original_storage_path?: string | null; extraction_method?: string; ocr_pages_scanned?: number; ocr_partial?: boolean };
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
  const [documentSearchQuery, setDocumentSearchQuery] = useState("intelligence artificielle et éducation en Afrique");
  const [documentSearchSources, setDocumentSearchSources] = useState<ResearchSource[]>([]);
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
  const [workflowNavigationMessage, setWorkflowNavigationMessage] = useState("");
  const [, setQuarantineSaved] = useState(false);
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
  const [sourceReader, setSourceReader] = useState<{ candidateId: string; contentType: string; text: string; url: string } | null>(null);
  const [sourceReaderBusy, setSourceReaderBusy] = useState(false);

  useEffect(() => {
    if (!sourceReader?.url) return;
    const url = sourceReader.url;
    return () => URL.revokeObjectURL(url);
  }, [sourceReader?.url]);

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
    setRightsMessage("Recherche libre sur le Web, puis classement automatique des résultats…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const discoveryResponse = await fetch("/api/bersa-corpus-discover", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ query: query.trim().slice(0, 300) }),
        cache: "no-store",
      });
      const discovery = await discoveryResponse.json().catch(() => ({})) as {
        error?: string; found?: number; total?: number; warnings?: string[];
        sourceUrlsByDossier?: Record<string, string[]>;
      };
      if (!discoveryResponse.ok) throw new Error(discovery.error || "Recherche Internet impossible.");
      const dossierIds = ["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"];
      const lists = await Promise.all(dossierIds.map(async (dossierId) => {
        const urls = new Set(discovery.sourceUrlsByDossier?.[dossierId] ?? []);
        if (!urls.size) return [] as RightsCandidate[];
        const response = await fetch("/api/bersa-corpus-review?dossierId=" + encodeURIComponent(dossierId) + "&limit=5000", {
          headers: { authorization: "Bearer " + token }, cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as { error?: string; candidates?: RightsCandidate[] };
        if (!response.ok) throw new Error(result.error || "Lecture du registre documentaire impossible.");
        return (result.candidates ?? []).filter((candidate) => urls.has(candidate.canonicalUrl));
      }));
      const candidates = lists.flat();
      setRightsCandidates(candidates);
      setDocumentSearchSources(candidates.map((candidate) => ({ title: candidate.title, url: candidate.canonicalUrl, excerpt: candidate.excerpt, provider: candidate.provider as ResearchSource["provider"], contentFetched: false })));
      setDocumentSearchWarnings(discovery.warnings ?? []);
      setRightsSelectedId(candidates[0]?.candidateId ?? "");
      setRightsMessage((discovery.found ?? 0) + " résultat(s) trouvés · " + candidates.length + " notice(s) classée(s) automatiquement dans les dossiers BERSA." + (discovery.warnings?.length ? " " + discovery.warnings.slice(0, 2).join(" ") : ""));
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
        review?: { reviewId?: string; authorization?: string; decision?: string; evidenceUrl?: string; evidenceDescription?: string };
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
        if (["cc0", "cc-by", "cc-by-sa", "explicit-permission", "public-domain"].includes(effectiveAuthorization)) setRightsAuthorization(effectiveAuthorization);
        const approved = result.status === "already-approved";
        setRightsCommercial(approved ? true : false);
        setRightsDerivative(approved ? true : false);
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
        maximumBytes: 8 * 1024 * 1024,
        maximumPdfPages: 8,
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

  async function openSourceInReader(candidate: RightsCandidate) {
    if (sourceReaderBusy) return;
    setSourceReaderBusy(true);
    setSourceReader(null);
    setRightsSelectedId(candidate.candidateId);
    setQuarantineMessage("");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const dossierId = candidate.dossierId || corpusDossier;
      const response = await fetch("/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(dossierId) + "&candidateId=" + encodeURIComponent(candidate.candidateId) + "&quarantine=0", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Le contenu de cette source ne peut pas être récupéré par BERSA.");
      }
      const contentType = (response.headers.get("content-type") || "application/octet-stream").split(";")[0]?.trim().toLowerCase() || "application/octet-stream";
      const blob = await response.blob();
      if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error("Contenu vide ou supérieur à 10 Mio.");
      if (contentType === "application/pdf" || contentType.startsWith("image/")) {
        const url = URL.createObjectURL(blob);
        setSourceReader({ candidateId: candidate.candidateId, contentType, text: "", url });
      } else if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        const mammoth = await import("mammoth");
        const extracted = await mammoth.extractRawText({ arrayBuffer: await blob.arrayBuffer() });
        setSourceReader({ candidateId: candidate.candidateId, contentType: "text/plain", text: extracted.value.slice(0, 1_000_000), url: "" });
      } else if (contentType.startsWith("text/") || contentType.includes("xml") || contentType.includes("json")) {
        const text = await blob.text();
        setSourceReader({ candidateId: candidate.candidateId, contentType, text: text.slice(0, 1_000_000), url: "" });
      } else {
        throw new Error("Le site a fourni un format qui ne peut pas être prévisualisé ici. Utilisez « Site d’origine » ou téléchargez le fichier.");
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Ouverture du document impossible.";
      // Même si le proxy BERSA ne peut pas récupérer cette source, tenter son affichage
      // direct dans le lecteur isolé et conserver l'extrait fourni par le moteur.
      setSourceReader({
        candidateId: candidate.candidateId,
        contentType: "text/plain",
        text: "Le contenu complet n’a pas pu être récupéré par BERSA : " + detail + "\\n\\nExtrait de la notice :\\n" + (candidate.excerpt || "Aucun extrait disponible.") ,
        url: "",
      });
      setQuarantineMessage("Affichage direct du site tenté. Le téléchargement ou l’enregistrement original peut rester indisponible pour cette source : " + detail);
    } finally {
      setSourceReaderBusy(false);
    }
  }

  async function downloadSelectedSourceDocument(candidateIdOverride = rightsSelectedId, saveToSpace = true, downloadToDevice = true) {
    const selected = rightsCandidates.find((item) => item.candidateId === candidateIdOverride);
    if (!selected || sourceDownloadBusy) return;
    let downloadedSuccessfully = false;
    let quarantinedSuccessfully = false;
    let downloadedName = "document";
    setSourceDownloadBusy(true);
    setDownloadReady(null);
    setDownloadFallbackUrl("");
    setQuarantineMessage("Récupération du document…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(selected.dossierId || corpusDossier) + "&candidateId=" + encodeURIComponent(selected.candidateId) + "&quarantine=" + (saveToSpace ? "1" : "0"), {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Téléchargement direct impossible (HTTP " + response.status + ").");
      }
      const contentType = (response.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() || "";
      const supportedTypes = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "text/csv", "text/markdown", "text/tab-separated-values", "image/png", "image/jpeg"];
      if (!supportedTypes.includes(contentType)) throw new Error("Format non pris en charge pour la quarantaine : " + (contentType || "inconnu") + ".");
      const blob = await response.blob();
      if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error("Document vide ou supérieur à 10 Mio.");
      const resolvedSourceUrl = response.headers.get("x-bersa-source-url") || selected.canonicalUrl;
      setQuarantineSourceUrl(resolvedSourceUrl);
      const disposition = response.headers.get("content-disposition") || "";
      const declaredName = disposition.match(/filename="([^"]+)"/i)?.[1];
      const extension = contentType === "application/pdf" ? ".pdf"
        : contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx"
        : contentType.includes("xml") ? ".xml" : contentType === "text/csv" ? ".csv" : contentType === "text/markdown" ? ".md" : contentType === "text/tab-separated-values" ? ".tsv" : contentType === "text/plain" ? ".txt" : contentType === "image/png" ? ".png" : contentType === "image/jpeg" ? ".jpg" : ".html";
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
      } else {
        const normalizedType = contentType === "application/xhtml+xml" ? "text/html" : contentType === "text/xml" ? "application/xml" : contentType;
        setQuarantineContentType(normalizedType);
        setQuarantineContent(await blob.text());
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
      const serverQuarantineStatus = response.headers.get("x-bersa-quarantine-status") || "failed";
      const serverQuarantineError = response.headers.get("x-bersa-quarantine-error") || "";
      if (serverQuarantineStatus === "quarantined") {
        quarantinedSuccessfully = true;
      } else if (saveToSpace && serverQuarantineStatus === "ocr-required" && (contentType === "application/pdf" || contentType === "image/png" || contentType === "image/jpeg")) {
        setQuarantineMessage("Document original téléchargé. OCR des pages nécessaires…");
        const ocr = await runBersaDocumentOcr(new File([blob], fileName, { type: contentType }), {
          maximumBytes: 8 * 1024 * 1024,
          maximumPdfPages: 8,
          onProgress: (progress, status) => setQuarantineMessage(status + " (" + Math.round(progress * 100) + " %)"),
        });
        if (ocr.text.trim().length < 20) throw new Error("OCR terminé sans texte suffisamment fiable. L’original est téléchargé, mais reste hors quarantaine.");
        const sourceBytes = new Uint8Array(await blob.arrayBuffer());
        let sourceBinary = "";
        for (let offset = 0; offset < sourceBytes.length; offset += 0x8000) {
          sourceBinary += String.fromCharCode(...sourceBytes.subarray(offset, offset + 0x8000));
        }
        const quarantineResponse = await fetch("/api/bersa-corpus-document-quarantine", {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({
            dossierId: selected.dossierId || corpusDossier, candidateId: selected.candidateId, contentType,
            sourceEncoding: "base64", sourceUrl: resolvedSourceUrl, sourceContent: btoa(sourceBinary),
            ocrText: ocr.text, ocrPagesScanned: ocr.pagesScanned,
            ocrPartial: ocr.warnings.some((warning) => /limité aux/i.test(warning)),
          }),
        });
        const quarantineResult = await quarantineResponse.json() as { error?: string };
        if (!quarantineResponse.ok) throw new Error(quarantineResult.error || "Conservation après OCR impossible.");
        quarantinedSuccessfully = true;
        if (ocr.warnings.length) setQuarantineMessage("OCR : " + ocr.warnings.join(" "));
      } else if (saveToSpace) {
        throw new Error(serverQuarantineError || "Le fichier a été téléchargé, mais sa conservation privée n’a pas abouti.");
      }
      if (saveToSpace) {
        quarantinedSuccessfully = true;
        setQuarantineSaved(true);
        void loadQuarantinedDocuments(true);
        setQuarantineMessage("Document enregistré dans l’espace privé BERSA. Il reste en quarantaine et n’est pas encore admis à l’entraînement.");
      } else {
        setQuarantineMessage("Téléchargement terminé : " + fileName + ".");
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "erreur inconnue.";
      if (downloadedSuccessfully) {
        setDownloadFallbackUrl("");
        if (quarantinedSuccessfully) {
          setQuarantineMessage("Document téléchargé et conservé en quarantaine privée. Le registre n’a pas pu être actualisé automatiquement : utilisez « Charger les sources ». " + detail + " Le fichier téléchargé reste disponible : " + downloadedName + ".");
        } else {
          setQuarantineMessage("Document téléchargé : " + downloadedName + ". L’importation en quarantaine n’a pas abouti : " + detail + " Le fichier reste disponible au téléchargement ; relancez l’import après correction.");
        }
      } else if (!downloadToDevice) {
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        setQuarantineMessage("Enregistrement non effectué : BERSA n’a pas pu récupérer le document original, il n’a donc rien ajouté à la quarantaine. " + detail + " Ouvrez le site d’origine ou réessayez avec une source accessible.");
      } else {
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        // Le téléchargement de secours contient uniquement les métadonnées et l'extrait
        // réellement fournis par le moteur ; il n'est jamais présenté comme le document original.
        const information = [
          selected.title || "Source documentaire BERSA",
          "",
          selected.excerpt || "Aucun extrait textuel fourni par le moteur de recherche.",
          "",
          "Adresse de la source : " + selected.canonicalUrl,
          "Téléchargement du fichier original : indisponible depuis BERSA (" + detail + ").",
        ].join("\\n");
        const fallbackBlob = new Blob([information], { type: "text/plain;charset=utf-8" });
        const fallbackUrl = URL.createObjectURL(fallbackBlob);
        const fallbackAnchor = document.createElement("a");
        fallbackAnchor.href = fallbackUrl;
        fallbackAnchor.download = ((selected.title || "information-bersa").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 70) || "information-bersa") + ".txt";
        fallbackAnchor.rel = "noopener";
        document.body.appendChild(fallbackAnchor);
        fallbackAnchor.click();
        fallbackAnchor.remove();
        setDownloadReady({ url: fallbackUrl, name: fallbackAnchor.download });
        setQuarantineMessage("Les informations disponibles ont été téléchargées en fichier texte. Le document original n’a pas pu être récupéré automatiquement : " + detail + ". Vous pouvez toujours l’ouvrir sur le site d’origine.");
      }
    } finally { setSourceDownloadBusy(false); }
  }

  async function quarantineSelectedDocument() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || quarantineBusy) return;
    const isPdf = quarantineContentType === "application/pdf";
    const isImage = quarantineContentType === "image/png" || quarantineContentType === "image/jpeg";
    const isDocx = quarantineContentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const isBinaryFile = isPdf || isImage || isDocx;
    if (isBinaryFile ? !quarantinePdfFile : !quarantineContent.trim()) {
      setQuarantineMessage(isBinaryFile ? "Sélectionnez le fichier original PDF, Word ou image." : "Collez le texte intégral ou le contenu HTML/XML du document vérifié.");
      return;
    }
    if (isBinaryFile ? (quarantinePdfFile?.size ?? 0) > 10 * 1024 * 1024 : new TextEncoder().encode(quarantineContent).byteLength > 10 * 1024 * 1024) {
      setQuarantineMessage("Document trop volumineux : maximum 10 Mio.");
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
          sourceUrl: quarantineSourceUrl || selected.canonicalUrl,
          sourceContent,
        }),
      });
      let result = await response.json() as {
        error?: string; characterCount?: number; document?: { sha256?: string }; ocrRequired?: boolean;
      };
      if (!response.ok && result.ocrRequired && (isPdf || isImage) && quarantinePdfFile) {
        setQuarantineMessage("OCR français/anglais en cours…");
        const ocr = await runBersaDocumentOcr(quarantinePdfFile, {
          maximumBytes: 8 * 1024 * 1024,
          maximumPdfPages: 8,
          onProgress: (progress, status) => setQuarantineMessage(status + " · " + Math.round(progress * 100) + " %"),
        });
        if (ocr.text.trim().length < 20) throw new Error("OCR sans texte suffisamment fiable ; le fichier original n’a pas été admis.");
        const retryPayload = {
          dossierId: selected.dossierId, candidateId: selected.candidateId,
          contentType: quarantineContentType, sourceEncoding: "base64",
          sourceUrl: quarantineSourceUrl || selected.canonicalUrl, sourceContent,
          ocrText: ocr.text, ocrPagesScanned: ocr.pagesScanned,
          ocrPartial: ocr.warnings.some((warning) => /limité aux/i.test(warning)),
        };
        const retry = await fetch("/api/bersa-corpus-document-quarantine", {
          method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify(retryPayload),
        });
        result = await retry.json() as typeof result;
        if (!retry.ok) throw new Error(result.error || "Mise en quarantaine après OCR impossible.");
        if (ocr.warnings.length) setQuarantineMessage("OCR : " + ocr.warnings.join(" "));
      } else if (!response.ok) throw new Error(result.error || "Mise en quarantaine impossible.");
      setQuarantineSaved(true);
      void loadQuarantinedDocuments(true);
      setQuarantineMessage(
        "Document conservé en quarantaine privée (" + (result.characterCount ?? 0).toLocaleString() +
        " caractères). La liste se synchronise en arrière-plan. Il reste exclu de l’entraînement. Empreinte : " + (result.document?.sha256 ?? "indisponible")
      );
      setQuarantineContent("");
      setQuarantinePdfFile(null);
    } catch (error) {
      setQuarantineMessage(error instanceof Error ? error.message : "Mise en quarantaine impossible.");
    } finally {
      setQuarantineBusy(false);
    }
  }

  async function loadQuarantinedDocuments(quiet = false): Promise<boolean> {
    setQuarantineListBusy(true);
    if (!quiet) setQuarantineMessage("Lecture de tous les dossiers de quarantaine…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const dossierIds = ["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"];
      const responses = await Promise.all(dossierIds.map(async (dossierId) => {
        const response = await fetch("/api/bersa-corpus-document-quarantine?dossierId=" + encodeURIComponent(dossierId) + "&limit=100", {
          headers: { authorization: "Bearer " + token }, cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as { error?: string; documents?: QuarantineDocument[] };
        if (!response.ok) throw new Error(result.error || "Lecture du dossier " + dossierId + " impossible.");
        return result.documents ?? [];
      }));
      const documents = responses.flat().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      setQuarantineDocuments(documents);
      setQuarantinePreview(null);
      if (!quiet) setQuarantineMessage(documents.length + " document(s) conservé(s) dans tous les dossiers. Aucun n'est admis à l'entraînement.");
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

  const selectedWorkflowCandidate = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
  const dossierLabel = (id: string) => ({
    general: "Général / à préciser", education: "Éducation", science: "Sciences",
    mathematics: "Mathématiques", "law-governance": "Droit et gouvernance",
    "history-culture": "Histoire et culture", technology: "Technologie",
    "economy-development": "Économie et développement", health: "Santé",
    environment: "Environnement",
  } as Record<string, string>)[id] || "À classer";
  async function advanceWorkflowStep() {
    if (sourceDownloadBusy || quarantineBusy || rightsBusy || rightsInspectBusy || quarantineListBusy || rightsLoading || rightsOcrBusy) return;
    setWorkflowNavigationMessage("");
    if (workflowStep === 1 && (!rightsCandidates.length || !rightsSelectedId)) {
      setWorkflowNavigationMessage("Lancez la recherche et sélectionnez un document avant de continuer.");
      return;
    }
    if (workflowStep === 2 || workflowStep === 3) {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) {
        setWorkflowNavigationMessage("Session expirée. Reconnectez-vous puis réessayez.");
        return;
      }
      setQuarantineListBusy(true);
      try {
        const selectedCandidate = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
        if (!selectedCandidate) {
          setWorkflowNavigationMessage("Sélectionnez d’abord un résultat.");
          return;
        }
        const response = await fetch("/api/bersa-corpus-document-quarantine?dossierId=" + encodeURIComponent(selectedCandidate.dossierId) + "&limit=100", {
          headers: { authorization: "Bearer " + token }, cache: "no-store",
        });
        const result = await response.json().catch(() => ({})) as { error?: string; documents?: QuarantineDocument[] };
        if (!response.ok) {
          setWorkflowNavigationMessage(result.error || "Lecture de la quarantaine impossible.");
          return;
        }
        const documents = result.documents ?? [];
        setQuarantineDocuments(documents);
        const selectedDocument = documents.find((item) => item.candidate_id === rightsSelectedId);
        if (!selectedDocument) {
          setWorkflowNavigationMessage("Téléchargez d’abord le document sélectionné : il sera enregistré automatiquement dans le stockage privé.");
          return;
        }
        if (workflowStep === 3 && selectedDocument.extracted_characters <= 0) {
          setWorkflowNavigationMessage("Le document est conservé, mais son texte n’est pas encore exploitable. Vérifiez le fichier ou relancez l’extraction.");
          return;
        }
      } catch (error) {
        setWorkflowNavigationMessage(error instanceof Error ? error.message : "Vérification du document impossible.");
        return;
      } finally {
        setQuarantineListBusy(false);
      }
    }
    setWorkflowNavigationMessage("");
    setWorkflowStep((step) => Math.min(4, step + 1));
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 px-3 py-4 sm:px-5">
      <header className="rounded-2xl bg-gradient-to-br from-[#111a45] via-[#253b86] to-[#5264c8] p-5 text-white">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-200">BERSA · Tests techniques</p>
        <h1 className="mt-1 text-2xl font-extrabold">Moteur de recherche BERSA-LM</h1>
        <p className="mt-2 text-sm leading-5 text-indigo-100">Recherchez une ressource, ouvrez sa page, puis téléchargez-la ou enregistrez-la dans votre espace documentaire privé.</p>
      </header>

      <nav aria-label="Étapes de recherche documentaire" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <li className="flex min-w-0 items-start gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">1</span>
            <span className="min-w-0"><strong className="block text-xs text-slate-900">Rechercher</strong><span className="block text-[10px] leading-4 text-slate-500">Sujet, mots-clés ou URL</span></span>
          </li>
          <li className="flex min-w-0 items-start gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">2</span>
            <span className="min-w-0"><strong className="block text-xs text-slate-900">Ouvrir</strong><span className="block text-[10px] leading-4 text-slate-500">Consulter la source</span></span>
          </li>
          <li className="flex min-w-0 items-start gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">3</span>
            <span className="min-w-0"><strong className="block text-xs text-slate-900">Télécharger</strong><span className="block text-[10px] leading-4 text-slate-500">Ajout automatique en quarantaine</span></span>
          </li>
          <li className="flex min-w-0 items-start gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">4</span>
            <span className="min-w-0"><strong className="block text-xs text-slate-900">Vérifier</strong><span className="block text-[10px] leading-4 text-slate-500">Droits puis intégration autorisée</span></span>
          </li>
        </ol>
      </nav>

      <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <form role="search" className="relative w-full" onSubmit={(event) => { event.preventDefault(); void runMainDocumentSearch(); }}>
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Rechercher sur le Web"
            value={documentSearchQuery}
            onChange={(event) => setDocumentSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void runMainDocumentSearch();
              }
            }}
            placeholder="Rechercher sur le Web ou saisir une URL"
            maxLength={300}
            className="h-14 w-full min-w-0 rounded-full border border-slate-300 bg-white py-3 pl-5 pr-16 text-base text-slate-900 shadow-sm outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
          />
          <Button
            type="submit"
            disabled={documentSearchBusy || documentSearchQuery.trim().length < 3}
            aria-label={documentSearchBusy ? "Recherche en cours" : "Rechercher"}
            title="Rechercher"
            className="absolute right-1.5 top-1/2 size-11 -translate-y-1/2 rounded-full bg-blue-700 p-0 text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"
          >
            {documentSearchBusy
              ? <LoaderCircle className="size-5 animate-spin" />
              : <Search className="size-5" />}
          </Button>
        </form>
        <p className="text-[11px] leading-5 text-slate-500">La recherche couvre les domaines documentaires BERSA. Chaque résultat est classé automatiquement selon son titre et son extrait ; les documents ambigus restent dans « Général ». Vous pourrez corriger le classement si nécessaire. Les sources restent à vérifier : aucun document n’est admis automatiquement à l’entraînement.</p>
        {rightsMessage && <p role="status" aria-live="polite" className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900">{rightsMessage}</p>}
        {documentSearchWarnings.length > 0 && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{documentSearchWarnings.map((warning, index) => <p key={index}>{warning}</p>)}</div>}
        {!documentSearchBusy && documentSearchQuery.trim().length >= 3 && documentSearchSources.length === 0 && rightsMessage.includes("0 résultat") && <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-700">Aucun résultat pour cette recherche dans les sources actuellement accessibles. Essayez des mots-clés plus simples ou une formulation différente. Les sources non indexées ne sont pas nécessairement absentes du Web.</div>}
        {documentSearchSources.length > 0 && <div className="space-y-2" aria-live="polite">
          <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold text-slate-900">Résultats</h2><span className="text-xs text-slate-500">{documentSearchSources.length} source(s)</span></div>
          {documentSearchSources.map((source, index) => {
            const candidate = rightsCandidates.find((item) => item.canonicalUrl === source.url);
            return <article key={source.url + index} className="rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{source.provider}</span>{candidate && <span className="rounded-md bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-800">Dossier suggéré : {dossierLabel(candidate.dossierId)}</span>}{source.publishedAt && <span className="text-[10px] text-slate-500">{source.publishedAt}</span>}</div>
              <button type="button" disabled={!candidate || sourceReaderBusy} onClick={() => candidate && void openSourceInReader(candidate)} className="mt-2 block text-left text-sm font-semibold leading-5 text-blue-800 underline underline-offset-2 disabled:opacity-60">{source.title}</button>
              {source.excerpt && <p className="mt-1 text-xs leading-5 text-slate-600">{source.excerpt}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!candidate || sourceReaderBusy} onClick={() => candidate && void openSourceInReader(candidate)}><BookOpen className="mr-1 size-3" />Ouvrir dans BERSA</Button>
                
                <a href={source.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-9 items-center gap-1 rounded-md border px-3 text-xs font-medium text-slate-700">Site d’origine <ExternalLink className="size-3" /></a>
              </div>
            </article>;
          })}
        </div>}
      </section>

      {selectedWorkflowCandidate && <section className="overflow-hidden rounded-2xl border-2 border-blue-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b bg-blue-50 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Lecteur BERSA-LM</p>
            <h2 className="mt-1 break-words text-sm font-bold text-slate-900">{selectedWorkflowCandidate.title}</h2>
            <p className="mt-1 break-all text-[10px] text-slate-500">{selectedWorkflowCandidate.canonicalUrl}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={sourceDownloadBusy || sourceReader?.candidateId !== selectedWorkflowCandidate.candidateId} onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate.candidateId, false, true)}><Download className="mr-1 size-4" />Télécharger</Button>
            <Button type="button" size="sm" variant="default" disabled={sourceDownloadBusy || sourceReader?.candidateId !== selectedWorkflowCandidate.candidateId} onClick={() => void downloadSelectedSourceDocument(selectedWorkflowCandidate.candidateId, true, false)}><Database className="mr-1 size-4" />Enregistrer</Button>
          </div>
        </div>
        <div className="bg-slate-50 p-2">
          {sourceReaderBusy && <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-slate-600"><LoaderCircle className="size-5 animate-spin" />Chargement du contenu de la source…</div>}
          {!sourceReaderBusy && sourceReader?.candidateId === selectedWorkflowCandidate.candidateId && (
            sourceReader.url && sourceReader.contentType === "application/pdf"
              ? <iframe src={sourceReader.url} title={"Document : " + selectedWorkflowCandidate.title} className="h-[70vh] min-h-96 w-full rounded-lg border bg-white" />
              : sourceReader.url && sourceReader.contentType.startsWith("image/")
                ? <img src={sourceReader.url} alt={selectedWorkflowCandidate.title} className="mx-auto max-h-[70vh] max-w-full object-contain" />
                : sourceReader.contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  ? <article className="max-h-[70vh] min-h-64 overflow-auto rounded-lg border bg-white p-4 text-sm leading-7 text-slate-800"><pre className="whitespace-pre-wrap break-words font-sans">{sourceReader.text}</pre></article>
                  : <div className="space-y-2">
                      <iframe src={selectedWorkflowCandidate.canonicalUrl} title={"Page originale : " + selectedWorkflowCandidate.title} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" className="h-[55vh] min-h-72 w-full rounded-lg border bg-white" />
                      <p className="px-1 text-[10px] text-slate-500">Si le site interdit l’affichage intégré, le texte récupéré reste consultable ci-dessous.</p>
                      <article className="max-h-[55vh] min-h-48 overflow-auto rounded-lg border bg-white p-4 text-sm leading-7 text-slate-800"><pre className="whitespace-pre-wrap break-words font-sans">{sourceReader.text}</pre></article>
                    </div>
          )}
          {!sourceReaderBusy && sourceReader?.candidateId !== selectedWorkflowCandidate.candidateId && <div className="rounded-lg border bg-white p-4 text-sm leading-6 text-slate-600">Ouvrez ce résultat pour charger son contenu ici. BERSA tente l’affichage du site original et présente aussi le texte récupérable si l’éditeur bloque l’intégration.</div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3">
          <p className="text-[11px] leading-5 text-slate-600">Télécharger récupère le fichier accessible sur le site. Enregistrer conserve automatiquement l’original et son texte extrait dans la quarantaine BERSA, sans admission automatique à l’entraînement.</p>
          <a href={selectedWorkflowCandidate.canonicalUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-xs font-medium">Site d’origine <ExternalLink className="size-4" /></a>
        </div>
      </section>}

      {(sourceDownloadBusy || quarantineMessage) && <p role="status" className="rounded-xl border bg-white p-3 text-xs leading-5 text-slate-700">{sourceDownloadBusy ? "Traitement du document en cours…" : quarantineMessage}</p>}

      <section className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="text-sm font-bold text-slate-900">Mon espace documentaire</h2><p className="mt-1 text-[11px] text-slate-500">Documents enregistrés dans la quarantaine privée, tous dossiers confondus.</p></div>
          <Button type="button" size="sm" variant="outline" disabled={quarantineListBusy} onClick={() => void loadQuarantinedDocuments()}>{quarantineListBusy ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Database className="mr-2 size-4" />}Actualiser</Button>
        </div>
        {quarantineDocuments.length === 0 ? <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Aucun document affiché. Enregistrez une source puis actualisez cet espace.</p> : <div className="space-y-2">
          {quarantineDocuments.map((document) => <div key={document.document_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
            <div className="min-w-0"><p className="break-all text-xs font-semibold text-slate-800">{document.document_id}</p><p className="mt-1 text-[10px] text-slate-500">{document.media_type} · {document.extracted_characters.toLocaleString()} caractères extraits · {new Date(document.created_at).toLocaleDateString()}</p></div>
            <Button type="button" size="sm" variant="outline" disabled={quarantinePreviewBusy} onClick={() => void openQuarantinedDocument(document.document_id)}><BookOpen className="mr-1 size-3" />Consulter</Button>
          </div>)}
        </div>}
        {quarantinePreview && <div className="space-y-2 rounded-xl border bg-slate-50 p-3"><p className="text-xs font-semibold">Aperçu du texte extrait</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-700">{quarantinePreview.content}</pre><div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={downloadQuarantinedText}><Download className="mr-1 size-3" />Télécharger le texte extrait</Button><Button type="button" size="sm" variant="outline" onClick={() => void downloadQuarantinedOriginal(quarantinePreview.document.documentId)}><FileText className="mr-1 size-3" />Fichier original</Button></div></div>}
      </section>
    </main>
  );
}