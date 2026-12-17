import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkLocalEngineCapability, streamLocalBersaResponse } from "../../bersa-ai/src/browser-engine";
import { searchPublicWeb } from "../../bersa-ai/src/public-web-research";
import { deleteKnowledge, listKnowledge, rankKnowledge, saveKnowledge, type KnowledgeItem } from "../../bersa-ai/src/local-knowledge";
import { analyzeTabularDocument } from "../../bersa-ai/src/data-analysis";
import { Activity, CheckCircle2, CircleAlert, Copy, Database, FileText, LoaderCircle, Play, Search, ShieldCheck, Wrench } from "lucide-react";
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
  const [quarantineSaved, setQuarantineSaved] = useState(false);
  const [corpusMessage, setCorpusMessage] = useState("");
  const [firstCorpusDocumentAccepted, setFirstCorpusDocumentAccepted] = useState(false);
  const [rightsCandidates, setRightsCandidates] = useState<RightsCandidate[]>([]);
  const [rightsSelectedId, setRightsSelectedId] = useState("");
  const autoInspectedRightsCandidates = useRef(new Set<string>());
  const [rightsEvidenceUrl, setRightsEvidenceUrl] = useState("");
  const [rightsEvidenceDescription, setRightsEvidenceDescription] = useState("");
  const [rightsAuthorization, setRightsAuthorization] = useState("cc-by");
  const [rightsDecision, setRightsDecision] = useState<"approved" | "rejected" | "revoked">("rejected");
  const [rightsCommercial, setRightsCommercial] = useState(false);
  const [rightsDerivative, setRightsDerivative] = useState(false);
  const [rightsLoading, setRightsLoading] = useState(false);
  const [rightsBusy, setRightsBusy] = useState(false);
  const [rightsSaveStatus, setRightsSaveStatus] = useState<"pending" | "success" | "error" | null>(null);
  const [rightsInspectBusy, setRightsInspectBusy] = useState(false);
  const [rightsBatchBusy, setRightsBatchBusy] = useState(false);
  const [rightsBatchMessage, setRightsBatchMessage] = useState("");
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


  async function loadRightsCandidates(): Promise<boolean> {
    setRightsLoading(true);
    setRightsMessage("Lecture des sources et des dernières décisions…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const response = await fetch("/api/bersa-corpus-review?dossierId=" + encodeURIComponent(corpusDossier) + "&limit=200", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      const result = await response.json() as { error?: string; candidates?: RightsCandidate[] };
      if (!response.ok) throw new Error(result.error || "Lecture du registre impossible.");
      const candidates = result.candidates ?? [];
      setRightsCandidates(candidates);
      setRightsSelectedId((current) => candidates.some((item) => item.candidateId === current) ? current : candidates[0]?.candidateId ?? "");
      setRightsMessage(candidates.length + " source(s) chargée(s). Les licences détectées sont des indices ; chaque approbation exige une vérification humaine du document et de ses éléments tiers.");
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
        body: JSON.stringify({ mode: "automatic", dossierId: corpusDossier, candidateId: selected.candidateId }),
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
      const imageCount = result.imageAnalysis?.imageElementsFound ?? 0;
      const evidenceLines = detectedEvidence.slice(0, 12).map((item) =>
        "- " + item.label + " : " + item.matchedText + " (portée : " + item.scope + " ; source : " + item.source + ")"
      );
      const generatedDescription = [
        "Rapport automatique BERSA-LM — analyse documentaire et des droits.",
        "Document : " + selected.title,
        "Source examinée : " + (result.sourceUrl || selected.canonicalUrl),
        "Résultat : " + (result.message || result.status || "analyse terminée"),
        result.licenseLabel ? "Licence détectée : " + result.licenseLabel : "Licence : aucune licence exploitable confirmée automatiquement.",
        result.licenseUrl ? "Lien de preuve : " + result.licenseUrl : "Lien de preuve : page source ; preuve de licence distincte non confirmée.",
        "Conditions à contrôler : champ d’application de la licence, auteurs, exceptions, attribution, éléments tiers, usage commercial et adaptations.",
        "Éléments de droits détectés : " + (evidenceLines.length ? "\n" + evidenceLines.join("\n") : "aucune mention structurée détectée."),
        "Images intégrées : " + imageCount + " ; médias intégrés : " + (result.imageAnalysis?.embeddedMediaElementsFound ?? 0) + ". OCR du texte imprimé dans les pixels : " + (result.imageAnalysis?.pixelTextOcr || "non effectué") + ".",
        "Conclusion : ce rapport décrit les détections et leurs limites ; il ne vaut ni autorisation juridique ni admission au corpus. Les points non établis restent à vérifier humainement."
      ].join("\n").slice(0, 2000);
      setRightsEvidenceUrl(result.licenseUrl || result.review?.evidenceUrl || "");
      setRightsEvidenceDescription((current) => {
        const ocrIndex = current.indexOf("[OCR BERSA");
        const ocrNote = ocrIndex >= 0 ? current.slice(ocrIndex) : "";
        return [result.evidenceDescription || result.review?.evidenceDescription || generatedDescription, ocrNote].filter(Boolean).join("\n").slice(0, 2000);
      });
      if (["license-detected", "already-approved"].includes(result.status ?? "") && (result.evidenceDescription || result.review?.evidenceDescription || result.licenseLabel)) {
        const effectiveAuthorization = result.authorization || result.review?.authorization || "";
        const restricted = effectiveAuthorization === "unknown";
        setRightsDetectedRestriction(restricted);
        if (result.status === "already-approved") setRightsDecision("approved");
        else setRightsDecision("rejected");
        if (["cc0", "cc-by", "cc-by-sa", "explicit-permission", "public-domain"].includes(effectiveAuthorization)) setRightsAuthorization(effectiveAuthorization);
        const approved = result.status === "already-approved";
        setRightsCommercial(approved ? true : false);
        setRightsDerivative(approved ? true : false);
        setRightsInspectionMessage((result.licenseLabel || "Licence enregistrée") + " · " + (result.message || "Preuve disponible.") + " " + (result.licenseUrl || result.review?.evidenceUrl ? "Preuve : " + (result.licenseUrl || result.review?.evidenceUrl) : "") + (approved ? " · Décision humaine déjà enregistrée." : " · Aucune approbation humaine enregistrée."));
      } else {
        setRightsDetectedRestriction(true);
        setRightsDecision("rejected");
        setRightsInspectionMessage(result.message || "Aucune licence automatiquement vérifiable. Une recherche manuelle reste nécessaire.");
      }
      if (result.status === "already-approved") {
        await loadRightsCandidates();
        setRightsInspectionMessage("Une décision humaine est déjà enregistrée. Le document peut passer à l’étape suivante après actualisation du registre.");
      }
    } catch (error) {
      setRightsDetectedRestriction(false);
      setRightsDecision("rejected");
      setRightsEvidenceDescription("");
      setRightsInspectionMessage(error instanceof Error ? error.message : "Analyse de licence impossible.");
    } finally { setRightsInspectBusy(false); }
  }

  useEffect(() => {
    if (rightsInspectBusy || !rightsSelectedId) return;
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || autoInspectedRightsCandidates.current.has(selected.candidateId)) return;
    autoInspectedRightsCandidates.current.add(selected.candidateId);
    void inspectSelectedLicense();
  }, [rightsSelectedId, rightsCandidates, rightsInspectBusy]);

  async function inspectAllSourceLicenses() {
    if (rightsBatchBusy || rightsCandidates.length === 0) return;
    setRightsBatchBusy(true);
    setRightsBatchMessage("Analyse des licences ; aucune approbation automatique ne sera enregistrée…");
    try {
      const { data, error } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (error || !token) throw new Error("Session expirée. Reconnectez-vous.");
      const targets = [...rightsCandidates];
      const evidence: DetectedRightsEvidence[] = [];
      const counts = { checked: 0, alreadyApproved: 0, manual: 0, failed: 0 };
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length) {
          const selected = targets[cursor++];
          if (!selected) break;
          try {
            const response = await fetch("/api/bersa-corpus-review", {
              method: "POST",
              headers: { authorization: "Bearer " + token, "content-type": "application/json" },
              body: JSON.stringify({ mode: "automatic", dossierId: corpusDossier, candidateId: selected.candidateId }),
            });
            const result = await response.json() as {
              status?: string; error?: string; message?: string;
              licenseLabel?: string; licenseUrl?: string; sourceUrl?: string; detectedContentType?: string;
              imageAnalysis?: { imageElementsFound?: number; embeddedMediaElementsFound?: number; pixelTextOcr?: string };
              rightsEvidence?: DetectedRightsEvidence[];
            };
            if (!response.ok) throw new Error(result.error || "HTTP " + response.status);
            counts.checked += 1;
            if (result.licenseLabel && evidence.length < 2000) {
              evidence.push({
                kind: "license",
                label: result.licenseLabel,
                matchedText: result.licenseUrl || result.message || "Licence détectée ; preuve à consulter.",
                scope: "document",
                source: selected.title + " · " + selected.canonicalUrl + " · " + (result.status || "analyse"),
              });
            }
            if (result.status === "license-not-detected" || result.status === "rights-evidence-detected" || result.status === "manual-review-required") {
              evidence.push({
                kind: "analysis-status",
                label: result.status === "license-not-detected" ? "Licence absente ou non détectée" : result.status === "rights-evidence-detected" ? "Mentions de droits à examiner" : "Vérification complémentaire requise",
                matchedText: result.message || "La source n’est pas admissible à l’autorisation automatique.",
                scope: "document",
                source: selected.title + " · " + selected.canonicalUrl,
              });
            }
            if (result.imageAnalysis && evidence.length < 2000) {
              const imageCount = result.imageAnalysis.imageElementsFound ?? 0;
              const embeddedCount = result.imageAnalysis.embeddedMediaElementsFound ?? 0;
              if (imageCount > 0 || embeddedCount > 0 || result.imageAnalysis.pixelTextOcr === "not-performed") {
                evidence.push({
                  kind: "media-review",
                  label: "Images / médias intégrés : examen séparé requis",
                  matchedText: imageCount + " image(s), " + embeddedCount + " élément(s) intégré(s). OCR des pixels : " + (result.imageAnalysis.pixelTextOcr || "non effectué") + ".",
                  scope: "image",
                  source: selected.title + " · " + selected.canonicalUrl,
                });
              }
            }
            if (result.status === "already-approved") counts.alreadyApproved += 1;
            else counts.manual += 1;
            for (const item of result.rightsEvidence ?? []) {
              if (evidence.length < 2000) evidence.push({ ...item, source: selected.title + " · " + selected.canonicalUrl + " · " + item.source });
            }
          } catch {
            counts.failed += 1;
          }
          setRightsBatchMessage("Traitement : " + counts.checked + "/" + targets.length + " · " + counts.alreadyApproved + " décision(s) humaine(s) déjà enregistrée(s) · " + counts.manual + " examen(s) humain(s) requis · " + counts.failed + " échec(s).");
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, targets.length) }, () => worker()));
      setRightsDetectedEvidence((current) => [
        ...current.filter((item) => item.scope === "ocr"),
        ...evidence,
      ]);
      await loadRightsCandidates();
      setRightsBatchMessage(
        "Terminé : " + counts.checked + "/" + targets.length + " sources traitées · " +
        counts.alreadyApproved + " approbation(s) humaine(s) déjà enregistrée(s) · " +
        counts.manual + " source(s) à examiner humainement · " + counts.failed + " échec(s). " +
        "Les documents restent soumis à la quarantaine, à l’extraction et à la vérification finale avant admission au corpus. Aucun entraînement n’a été lancé."
      );
    } catch (error) {
      setRightsBatchMessage(error instanceof Error ? error.message : "Analyse groupée impossible.");
    } finally {
      setRightsBatchBusy(false);
    }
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
      if (blockingEvidence) setRightsDecision("rejected");
      const ocrSummary = "[OCR BERSA · " + rightsOcrFile.name + "]\n" +
        "Pages analysées : " + result.pagesScanned + ". Mentions : " +
        (result.evidence.slice(0, 5).map((item) => item.label + " — " + item.matchedText).join(" | ") || "Aucune mention détectée") +
        (result.warnings.length ? ". Avertissements : " + result.warnings.join(" ") : "");
      setRightsEvidenceDescription((current) => (current.split("\n\n[OCR BERSA")[0] ?? "").slice(0, 1200) + "\n\n" + ocrSummary.slice(0, 750));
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
    if ((rightsDetectedRestriction || rightsOcrRestriction) && rightsDecision === "approved" && rightsAuthorization !== "explicit-permission") {
      reject("Échec : une restriction a été détectée. Sélectionnez « Permission écrite explicite » et joignez la preuve du titulaire des droits.");
      return;
    }
    if (!rightsEvidenceUrl.trim() || rightsEvidenceDescription.trim().length < 10) {
      reject("Échec : ajoutez l’URL de preuve et une description précise d’au moins 10 caractères.");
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
          dossierId: corpusDossier, candidateId: selected.candidateId,
          decision: rightsDecision, authorization: rightsAuthorization,
          evidenceUrl: rightsEvidenceUrl.trim(), evidenceDescription: rightsEvidenceDescription.trim(),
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

  async function downloadSelectedSourceDocument() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || sourceDownloadBusy) return;
    if (!hasHumanApprovedRights(selected)) {
      setQuarantineMessage("Téléchargement verrouillé : enregistrez d’abord une décision humaine approuvant les droits de ce document précis.");
      return;
    }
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
      const response = await fetch("/api/bersa-corpus-document-download?dossierId=" + encodeURIComponent(corpusDossier) + "&candidateId=" + encodeURIComponent(selected.candidateId) + "&quarantine=1", {
        headers: { authorization: "Bearer " + token }, cache: "no-store",
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(failure.error || "Téléchargement direct impossible (HTTP " + response.status + ").");
      }
      const contentType = (response.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() || "";
      const supportedTypes = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "image/png", "image/jpeg"];
      if (!supportedTypes.includes(contentType)) throw new Error("Format non pris en charge pour la quarantaine : " + (contentType || "inconnu") + ".");
      const blob = await response.blob();
      if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error("Document vide ou supérieur à 10 Mio.");
      const resolvedSourceUrl = response.headers.get("x-bersa-source-url") || selected.canonicalUrl;
      setQuarantineSourceUrl(resolvedSourceUrl);
      const disposition = response.headers.get("content-disposition") || "";
      const declaredName = disposition.match(/filename="([^"]+)"/i)?.[1];
      const extension = contentType === "application/pdf" ? ".pdf"
        : contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx"
        : contentType.includes("xml") ? ".xml" : contentType === "text/plain" ? ".txt" : contentType === "image/png" ? ".png" : contentType === "image/jpeg" ? ".jpg" : ".html";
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
      const objectUrl = URL.createObjectURL(blob);
      // Start the actual file download from the user's button action.
      const downloadAnchor = document.createElement("a");
      downloadAnchor.href = objectUrl;
      downloadAnchor.download = fileName;
      downloadAnchor.rel = "noopener";
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      downloadedSuccessfully = true;
      setDownloadReady({ url: objectUrl, name: fileName });
      setDownloadFallbackUrl("");

      // Le serveur conserve l'original et son extraction dans la même requête
      // que le téléchargement. Seuls les documents scannés nécessitent un OCR navigateur.
      const serverQuarantineStatus = response.headers.get("x-bersa-quarantine-status") || "failed";
      const serverQuarantineError = response.headers.get("x-bersa-quarantine-error") || "";
      if (serverQuarantineStatus === "quarantined") {
        quarantinedSuccessfully = true;
      } else if (serverQuarantineStatus === "ocr-required" && (contentType === "application/pdf" || contentType === "image/png" || contentType === "image/jpeg")) {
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
            dossierId: corpusDossier, candidateId: selected.candidateId, contentType,
            sourceEncoding: "base64", sourceUrl: resolvedSourceUrl, sourceContent: btoa(sourceBinary),
            ocrText: ocr.text, ocrPagesScanned: ocr.pagesScanned,
            ocrPartial: ocr.warnings.some((warning) => /limité aux/i.test(warning)),
          }),
        });
        const quarantineResult = await quarantineResponse.json() as { error?: string };
        if (!quarantineResponse.ok) throw new Error(quarantineResult.error || "Conservation après OCR impossible.");
        quarantinedSuccessfully = true;
        if (ocr.warnings.length) setQuarantineMessage("OCR : " + ocr.warnings.join(" "));
      } else {
        throw new Error(serverQuarantineError || "Le fichier a été téléchargé, mais sa conservation privée n’a pas abouti.");
      }
      quarantinedSuccessfully = true;
      setQuarantineSaved(true);
      void loadQuarantinedDocuments(true);
      setQuarantineMessage(
        "Document original téléchargé et conservé en quarantaine privée. La liste se synchronise en arrière-plan." +
        (response.headers.get("x-bersa-quarantine-sha256") ? " Empreinte : " + response.headers.get("x-bersa-quarantine-sha256") + "." : "") +
        " Le document reste exclu de l’entraînement."
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : "erreur inconnue.";
      if (downloadedSuccessfully) {
        setDownloadFallbackUrl("");
        if (quarantinedSuccessfully) {
          setQuarantineMessage("Document téléchargé et conservé en quarantaine privée. Le registre n’a pas pu être actualisé automatiquement : utilisez « Charger les sources ». " + detail + " Le fichier téléchargé reste disponible : " + downloadedName + ".");
        } else {
          setQuarantineMessage("Document téléchargé : " + downloadedName + ". L’importation en quarantaine n’a pas abouti : " + detail + " Le fichier reste disponible au téléchargement ; relancez l’import après correction.");
        }
      } else {
        setDownloadReady(null);
        setDownloadFallbackUrl("");
        setQuarantineMessage("Téléchargement direct indisponible : " + detail + " BERSA ne vous redirige pas vers un site tiers ; choisissez une autre version publique ou fournissez le fichier autorisé.");
      }
    } finally { setSourceDownloadBusy(false); }
  }

  async function quarantineSelectedDocument() {
    const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
    if (!selected || quarantineBusy) return;
    if (!hasHumanApprovedRights(selected)) {
      setQuarantineMessage("Une autorisation des droits doit être enregistrée avant la conservation du document.");
      return;
    }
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
          dossierId: corpusDossier,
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
          dossierId: corpusDossier, candidateId: selected.candidateId,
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
    if (!quiet) setQuarantineMessage("Lecture du registre privé de quarantaine…");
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
      if (!quiet) setQuarantineMessage((result.documents ?? []).length + " document(s) conservé(s) dans ce dossier. Aucun n'est admis à l'entraînement.");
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
  const hasQuarantinedWorkflowDocument = quarantineDocuments.some((item) => item.candidate_id === rightsSelectedId && item.extracted_characters > 0);
  const maxAccessibleWorkflowStep = hasQuarantinedWorkflowDocument ? 5 : (quarantineSaved || quarantineDocuments.some((item) => item.candidate_id === rightsSelectedId)) ? 4 : hasHumanApprovedRights(selectedWorkflowCandidate) ? 3 : rightsCandidates.length > 0 && Boolean(rightsSelectedId) ? 2 : 1;
  const canAdvanceWorkflow = workflowStep === 1
    ? rightsCandidates.length > 0 && Boolean(rightsSelectedId)
    : workflowStep === 2
      ? hasHumanApprovedRights(selectedWorkflowCandidate)
      : workflowStep === 3
        ? quarantineSaved || quarantineDocuments.some((item) => item.candidate_id === rightsSelectedId)
        : workflowStep === 4
          ? hasQuarantinedWorkflowDocument
          : false;

  async function advanceWorkflowStep() {
    if (!canAdvanceWorkflow || sourceDownloadBusy || quarantineBusy || rightsBusy || rightsInspectBusy) return;
    if (workflowStep === 3) {
      const refreshed = await loadQuarantinedDocuments();
      if (!refreshed) return;
    }
    setWorkflowStep((step) => Math.min(5, step + 1));
  }

  return (
    <section className="w-full min-w-0 max-w-full overflow-x-hidden bg-[#f4f5fb] px-2 py-3 sm:px-5 sm:py-6">
      <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 sm:space-y-5 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:break-words [&_input]:min-w-0 [&_input]:max-w-full [&_input[type=file]]:w-full [&_input[type=file]]:overflow-hidden [&_select]:min-w-0 [&_select]:max-w-full [&_textarea]:min-w-0 [&_textarea]:max-w-full [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_a]:break-words [&_p]:[overflow-wrap:anywhere]">
        <header className="overflow-hidden rounded-[1.6rem] border border-indigo-100 bg-white shadow-[0_18px_50px_-28px_rgba(30,41,100,0.45)]">
          <div className="relative overflow-hidden bg-gradient-to-br from-[#111a45] via-[#253b86] to-[#5264c8] px-5 py-6 text-white sm:px-7 sm:py-8">
            <div className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full border-[28px] border-white/5" />
            <div className="pointer-events-none absolute -bottom-24 right-24 size-52 rounded-full bg-indigo-300/10 blur-2xl" />
            <div className="relative flex items-center gap-3">
              <div className="rounded-2xl border border-white/20 bg-white/10 p-3 shadow-inner backdrop-blur"><ShieldCheck className="size-6" /></div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-indigo-200">BERSA · intelligence scientifique</p>
                <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">BERSA-LM</h2>
                <p className="mt-1 max-w-xl text-xs leading-5 text-indigo-100 sm:text-sm">Espace de constitution et de contrôle du corpus documentaire.</p>
              </div>
              <span className="hidden rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-semibold tracking-wide sm:inline-flex">ESPACE SÉCURISÉ</span>
            </div>
          </div>
          <div className="grid grid-cols-2 divide-x sm:grid-cols-4">
            <div className="p-3"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Espace</p><p className="mt-1 text-xs font-semibold">Gestion du corpus</p></div>
            <div className="p-3"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Protection</p><p className="mt-1 text-xs font-semibold">Contrôle des droits</p></div>
            <div className="p-3"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Conservation</p><p className="mt-1 text-xs font-semibold">Quarantaine privée</p></div>
            <div className="p-3"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Entraînement</p><p className="mt-1 text-xs font-semibold">Admission contrôlée</p></div>
          </div>
        </header>



        <div className="rounded-xl border bg-white p-3">
          <p className="mb-2 text-xs font-semibold">Avancement du premier document</p>
          <div className="grid grid-cols-2 gap-2 text-center text-[10px] font-medium sm:grid-cols-5">
            {[
              { label: "Sources", done: rightsCandidates.length > 0 },
              { label: "Droits", done: rightsCandidates.some((item) => item.candidateId === rightsSelectedId && hasHumanApprovedRights(item)) },
              { label: "Fichier", done: quarantineDocuments.some((item) => item.candidate_id === rightsSelectedId) },
              { label: "Contrôle", done: quarantineDocuments.some((item) => item.candidate_id === rightsSelectedId && item.extraction_status === "completed" && item.extracted_characters > 0) },
              { label: "Corpus", done: firstCorpusDocumentAccepted },
            ].map((step, index) => <div key={step.label} className="min-w-0"><div className={"mx-auto mb-1 flex size-7 items-center justify-center rounded-full " + (step.done ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground")}>{step.done ? <CheckCircle2 className="size-4" /> : index + 1}</div><span>{step.label}</span><p className={step.done ? "text-emerald-700" : "text-muted-foreground"}>{step.done ? "Validé" : "À faire"}</p></div>)}
          </div>
          {firstCorpusDocumentAccepted && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">Objectif atteint : un premier document a été accepté dans le corpus BERSA-LM. Aucun entraînement n’a été lancé automatiquement.</p>}
        </div>

        <nav aria-label="Étapes d’ajout d’un document" className="overflow-hidden rounded-2xl border border-indigo-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-sm font-bold text-slate-900">Parcours guidé de constitution du corpus</p><p className="mt-0.5 text-xs text-slate-500">Complétez une étape à la fois, comme dans un formulaire. Vous pouvez revenir aux étapes déjà accessibles.</p></div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">Étape {workflowStep} sur 5</span>
            </div>
            <div className="-mx-1 flex min-w-0 gap-2 overflow-x-auto pb-2 sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible">
              {[
                { number: 1, title: "Sources", detail: "Choisir le dossier" },
                { number: 2, title: "Droits", detail: "Vérifier les licences" },
                { number: 3, title: "Document", detail: "Télécharger / déposer" },
                { number: 4, title: "Contrôle", detail: "Vérifier la quarantaine" },
                { number: 5, title: "Admission", detail: "Préparer le corpus" },
              ].map((step) => {
                const accessible = step.number <= maxAccessibleWorkflowStep;
                const active = workflowStep === step.number;
                const complete = step.number < workflowStep;
                return (
                  <button key={step.number} type="button" disabled={!accessible} onClick={() => setWorkflowStep(step.number)} aria-current={active ? "step" : undefined}
                    className={"min-h-[88px] min-w-[112px] rounded-xl border p-3 text-left transition sm:min-w-0 " + (active ? "border-indigo-600 bg-indigo-50 ring-2 ring-indigo-100" : complete ? "border-emerald-200 bg-emerald-50/70" : accessible ? "border-slate-200 bg-white hover:border-indigo-300" : "cursor-not-allowed border-slate-100 bg-slate-50 opacity-60")}>
                    <span className="flex items-center gap-2">
                      <span className={"flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold " + (complete ? "bg-emerald-600 text-white" : active ? "bg-indigo-700 text-white" : "bg-slate-200 text-slate-600")}>{complete ? <CheckCircle2 className="size-4" /> : step.number}</span>
                      <span className={"text-xs font-bold " + (active ? "text-indigo-900" : complete ? "text-emerald-900" : "text-slate-700")}>{step.title}</span>
                    </span>
                    <span className="mt-2 block text-[10px] leading-4 text-slate-500">{step.detail}</span>
                  </button>
                );
              })}
            </div>
          </nav>

        {corpusOperator !== "allowed" && corpusOperator !== "checking" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><p className="font-semibold">Accès opérateur requis pour ouvrir les formulaires</p><p className="mt-1">Le parcours en cinq étapes est affiché. Les champs et actions de dépôt restent protégés jusqu’à la confirmation de votre autorisation par le Worker BERSA.</p></div>}

        {corpusOperator === "checking" && <div className="rounded-xl border bg-background p-4 text-xs text-muted-foreground"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Vérification sécurisée de votre accès opérateur…</div>}
        {corpusOperator === "signed-out" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs"><p className="font-semibold text-amber-950">Connexion requise</p><p className="mt-1 text-amber-900">Connectez-vous à BERSA avec le compte autorisé à administrer le corpus, puis rouvrez cet espace.</p></div>}
        {corpusOperator === "not-allowlisted" && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs">
            <p className="font-semibold text-amber-950">Diagnostic de votre compte BERSA</p>
            <div className="rounded-lg border border-amber-200 bg-white p-3">
              <p><span className="font-semibold">Compte connecté :</span> {corpusOperatorEmail || "Adresse e-mail non disponible"}</p>
              <p className="mt-1"><span className="font-semibold">État :</span> Autorisation opérateur non confirmée</p>
            </div>
            {operatorAccessReason === "operator_list_missing" ? (
              <p className="text-amber-900">Diagnostic sécurisé : le Worker ne détecte aucune liste d’opérateurs. Vérifiez que BERSA_TRAINING_OPERATOR_USER_IDS est définie comme variable texte sur le Worker de production, puis redéployez.</p>
            ) : operatorAccessReason === "identity_not_listed" ? (
              <p className="text-amber-900">Diagnostic sécurisé : la variable est bien présente, mais l’identifiant du compte connecté ne correspond à aucun identifiant de cette liste. Vérifiez l’UUID affiché ci-dessous, sans espaces ni autre caractère.</p>
            ) : (
              <p className="text-amber-900">Le Worker refuse l’accès. Le diagnostic détaillé n’est pas disponible ; vérifiez la variable BERSA_TRAINING_OPERATOR_USER_IDS sur le Worker de production.</p>
            )}
            <p className="font-semibold">Identifiant du compte :</p>
            <p className="break-all rounded-lg bg-white p-3 font-mono">{corpusOperatorUserId || "Identifiant utilisateur indisponible"}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!corpusOperatorUserId} onClick={() => { void navigator.clipboard.writeText(corpusOperatorUserId).then(() => setOperatorSetupMessage("Identifiant copié."), () => setOperatorSetupMessage("Copie impossible. Sélectionnez l’identifiant ci-dessus.")); }}><Copy className="mr-1 size-3" />Copier l’identifiant</Button>
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>Actualiser le diagnostic</Button>
            </div>
            {operatorSetupMessage && <p role="status">{operatorSetupMessage}</p>}
            <p className="text-amber-900">Ne partagez jamais une clé service_role, un mot de passe ou un jeton d’accès.</p>
          </div>
        )}
        {corpusOperator === "unavailable" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">La vérification du service opérateur est momentanément indisponible. Les autres fonctions de BERSA restent accessibles.</div>}

        {corpusOperator !== "checking" && corpusOperator !== "signed-out" && corpusOperator !== "unavailable" && (
          <>
            <fieldset disabled={corpusOperator !== "allowed"} className="min-w-0 space-y-3 border-0 p-0 disabled:opacity-80">
            {corpusOperator !== "allowed" && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><p className="font-semibold">Aperçu administrateur — parcours complet en lecture seule</p><p className="mt-1">Les cinq étapes et leurs formulaires sont visibles. Les champs et commandes sont désactivés tant que le Worker n’a pas confirmé votre autorisation. Aucune action de dépôt, d’approbation ou d’admission ne peut être exécutée depuis cet aperçu.</p></div>}
            <section className="overflow-hidden rounded-2xl border bg-background shadow-sm">
              <div className="border-b bg-white px-4 py-4 sm:px-5">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700"><ShieldCheck className="size-5" /></div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold">{workflowStep === 1 ? "1. Choisir le dossier et charger les sources" : workflowStep === 2 ? "2. Vérifier les droits et les preuves" : workflowStep === 3 ? "3. Télécharger et conserver le document" : workflowStep === 4 ? "4. Contrôler la quarantaine privée" : "5. Vérifier et admettre le corpus"}</h3>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">Suivez les cinq étapes dans l’ordre pour ajouter un document, vérifier ses droits, le conserver et préparer son admission.</p>
                    
                  </div>
                </div>
              </div>
              <div className="space-y-4 p-4 sm:p-5">
                <div hidden={workflowStep !== 1} className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <label className="mb-1 block text-xs font-semibold">Dossier scientifique à examiner</label>
                    <select value={corpusDossier} onChange={(event) => { setCorpusDossier(event.target.value); setRightsCandidates([]); setRightsSelectedId(""); setRightsMessage(""); setQuarantineDocuments([]); setQuarantineSaved(false); setQuarantinePreview(null); setDownloadReady(null); setDownloadFallbackUrl(""); setRightsSaveStatus(null); }} className="h-11 w-full rounded-lg border bg-background px-3 text-sm">
                      <option value="general">Général</option><option value="education">Éducation</option><option value="science">Sciences</option><option value="mathematics">Mathématiques</option><option value="law-governance">Droit et gouvernance</option><option value="history-culture">Histoire et culture</option><option value="technology">Technologie</option><option value="economy-development">Économie et développement</option><option value="health">Santé</option><option value="environment">Environnement</option>
                    </select>
                  </div>
                  <Button onClick={() => void loadRightsCandidates()} disabled={rightsLoading} className="h-11 w-full sm:w-auto">
                    {rightsLoading ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Chargement…</> : <><Search className="mr-2 size-4" />Charger les sources</>}
                  </Button>
                </div>
                {rightsMessage && <p hidden={workflowStep !== 1} className="rounded-lg bg-muted/60 px-3 py-2 text-xs" role="status">{rightsMessage}</p>}
                {rightsCandidates.length > 0 && (
                  <div hidden={workflowStep !== 1} className="space-y-3 rounded-xl border bg-slate-50/70 p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">Registre des sources</p><span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{rightsCandidates.length} source(s) chargée(s)</span></div>
                    <label className="block text-xs font-semibold">Sélectionner une source
                      <select value={rightsSelectedId} disabled={rightsOcrBusy} onChange={(event) => { setRightsSelectedId(event.target.value); setRightsSaveStatus(null); setRightsMessage(""); setDownloadReady(null); setDownloadFallbackUrl(""); setRightsEvidenceUrl(""); setRightsEvidenceDescription(""); setRightsInspectionMessage(""); setRightsDetectedEvidence([]); setRightsDetectedRestriction(false); setRightsOcrRestriction(false); setRightsOcrFile(null); setRightsOcrMessage(""); setRightsDecision("rejected"); setRightsCommercial(false); setRightsDerivative(false); setQuarantineMessage(""); setQuarantineSaved(false); setQuarantineSourceUrl(""); setQuarantinePreview(null); }} className="mt-1.5 h-11 w-full rounded-lg border bg-background px-3 text-sm font-normal">
                        {rightsCandidates.map((candidate) => <option key={candidate.candidateId} value={candidate.candidateId}>{candidate.title.slice(0, 100)} · {candidate.latestReview?.humanReviewed === false ? "ancienne approbation automatique à revalider" : candidate.latestReview?.decision ?? "À examiner"}</option>)}
                      </select>
                    </label>
                    {rightsCandidates.find((item) => item.candidateId === rightsSelectedId) && (
                      <div className="space-y-2 rounded-lg border bg-background p-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.provider}</span><span className="rounded-full bg-muted px-2 py-1">{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.latestReview?.humanReviewed === false ? "Approbation automatique antérieure — validation humaine requise" : rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.latestReview?.decision ?? "Aucune décision"}</span></div>
                        <p className="font-semibold leading-5">{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.title}</p>
                        <a className="block break-all text-primary underline underline-offset-2" href={rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.canonicalUrl} target="_blank" rel="noopener noreferrer">Ouvrir la source originale ↗</a>
                        <p className="leading-5 text-muted-foreground">{rightsCandidates.find((item) => item.candidateId === rightsSelectedId)?.excerpt}</p>
                        <p className="rounded-md bg-amber-50 p-2 leading-5 text-amber-950">Attention : cet extrait est une notice de recherche, pas le document intégral. Vérifiez les droits du document exact avant de prendre une décision.</p>
                        <p className="break-all text-[10px] text-muted-foreground">Identifiant de la source : {rightsSelectedId}</p>
                      </div>
                    )}
                  </div>
                )}

                {rightsCandidates.length > 0 && (() => {
                  const selected = rightsCandidates.find((item) => item.candidateId === rightsSelectedId);
                  const review = selected?.latestReview;
                  const evidenceIsSourcePage = Boolean(review?.evidenceUrl && selected?.canonicalUrl && review.evidenceUrl.replace(/\/$/, "") === selected.canonicalUrl.replace(/\/$/, ""));
                  const officialLicenseUrl = review?.authorization === "cc0" ? "https://creativecommons.org/publicdomain/zero/1.0/"
                    : review?.authorization === "cc-by" ? "https://creativecommons.org/licenses/by/4.0/"
                    : review?.authorization === "cc-by-sa" ? "https://creativecommons.org/licenses/by-sa/4.0/" : "";
                  const licenseUrl = (review?.decision === "approved" && review?.humanReviewed === true)
                    ? officialLicenseUrl || (review?.authorization === "public-domain" || review?.authorization === "explicit-permission" ? review.evidenceUrl : "")
                    : "";
                  return (
                    <div hidden={workflowStep !== 2} className="grid gap-3 sm:grid-cols-2">
                      <article className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-white to-indigo-50/70 p-4 shadow-sm">
                        <div className="flex items-center gap-2 text-indigo-700"><ShieldCheck className="size-4" /><p className="text-xs font-bold uppercase tracking-wide">Licence & autorisation</p></div>
                        <p className="mt-2 text-sm font-bold text-slate-900">{review?.authorization ? review.authorization.replaceAll("-", " ").toUpperCase() : "Licence à vérifier"}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{(review?.decision === "approved" && review?.humanReviewed === true) ? "Décision humaine enregistrée pour cette source." : "Aucune approbation définitive enregistrée."}</p>
                        {licenseUrl ? <a href={licenseUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-800 shadow-sm">{review?.authorization === "explicit-permission" || review?.authorization === "public-domain" ? "Voir la preuve enregistrée" : "Voir la licence officielle"} <span aria-hidden="true">↗</span></a> : <a href="https://creativecommons.org/licenses/" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-800 shadow-sm">Consulter les licences <span aria-hidden="true">↗</span></a>}
                      </article>
                      <article className="rounded-2xl border border-violet-100 bg-gradient-to-br from-white to-violet-50/70 p-4 shadow-sm">
                        <div className="flex items-center gap-2 text-violet-700"><FileText className="size-4" /><p className="text-xs font-bold uppercase tracking-wide">Preuve juridique</p></div>
                        <p className="mt-2 text-sm font-bold text-slate-900">{review?.evidenceUrl && !evidenceIsSourcePage ? "Preuve enregistrée" : evidenceIsSourcePage ? "Page source enregistrée" : "Preuve non enregistrée"}</p>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600">{evidenceIsSourcePage ? "La page source est conservée, mais elle ne constitue pas à elle seule une preuve distincte de licence." : review?.evidenceDescription || "Le lien et les conditions de licence seront affichés ici après leur enregistrement."}</p>
                        {review?.evidenceUrl && /^https:\/\//i.test(review.evidenceUrl) ? <a href={review.evidenceUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 text-xs font-semibold text-violet-800 shadow-sm">{evidenceIsSourcePage ? "Ouvrir la page source" : "Voir la preuve"} <span aria-hidden="true">↗</span></a> : <span className="mt-3 inline-flex min-h-10 items-center rounded-xl border border-violet-100 bg-white/80 px-3 text-xs text-slate-500">Aucun lien de preuve</span>}
                      </article>
                    </div>
                  );
                })()}

                {rightsCandidates.length > 0 && (
                  <details hidden={workflowStep !== 2} open={!hasHumanApprovedRights(rightsCandidates.find((item) => item.candidateId === rightsSelectedId))} className="group overflow-hidden rounded-xl border">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-3 py-3.5 [&::-webkit-details-marker]:hidden">
                      <div><p className="text-sm font-semibold">2. Vérifier et approuver les droits</p></div>
                      <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span>
                    </summary>
                    <div className="space-y-3 border-t p-3 sm:p-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-semibold">Décision<select value={rightsDecision} onChange={(event) => { setRightsDecision(event.target.value as "approved" | "rejected" | "revoked"); setRightsSaveStatus(null); setRightsMessage(""); }} className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal"><option value="approved" disabled={(rightsDetectedRestriction || rightsOcrRestriction) && rightsAuthorization !== "explicit-permission"}>Approuver après vérification</option><option value="rejected">Refuser</option><option value="revoked">Révoquer une décision antérieure</option></select></label>
                        <label className="text-xs font-semibold">Fondement juridique<select value={rightsAuthorization} onChange={(event) => setRightsAuthorization(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal"><option value="public-domain">Domaine public</option><option value="cc0">CC0</option><option value="cc-by">Creative Commons BY</option><option value="cc-by-sa">Creative Commons BY-SA</option><option value="explicit-permission">Permission écrite explicite</option></select></label>
                      </div>
                      <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
                        <Button type="button" size="sm" variant="outline" onClick={() => void inspectSelectedLicense()} disabled={!rightsSelectedId || rightsInspectBusy}>
                          {rightsInspectBusy ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Analyse en cours…</> : <><ShieldCheck className="mr-2 size-4" />Analyser automatiquement la licence</>}
                        </Button>
                        {rightsInspectionMessage && <p className="rounded-md bg-white/80 p-2 leading-5" role="status">{rightsInspectionMessage}</p>}
                        <Button type="button" size="sm" variant="outline" onClick={() => void inspectAllSourceLicenses()} disabled={!rightsCandidates.length || rightsBatchBusy || rightsInspectBusy} className="w-full">
                          {rightsBatchBusy ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Analyse groupée…</> : "Analyser les licences sans autorisation automatique (" + rightsCandidates.length + ")"}
                        </Button>
                        {rightsBatchMessage && <p className="rounded-md bg-white/80 p-2 leading-5" role="status">{rightsBatchMessage}</p>}
                        {rightsDetectedEvidence.length > 0 && (
                          <div className="space-y-2 rounded-md border bg-white p-2">
                            <p className="font-semibold">Mentions de droits détectées ({rightsDetectedEvidence.length})</p>
                            {rightsDetectedEvidence.map((item, index) => (
                              <div key={item.kind + item.label + index} className="rounded border-l-2 border-amber-500 bg-amber-50/70 px-2 py-1.5">
                                <p className="font-semibold">{item.label} · {item.scope === "image" ? "Image / légende" : item.scope === "metadata" ? "Métadonnées" : item.scope === "ocr" ? "OCR" : "Document"}</p>
                                <p className="break-words leading-5">{item.matchedText}</p>
                                <p className="break-all text-[10px] text-muted-foreground">{item.source}</p>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="space-y-2 rounded-md border bg-white p-3">
                          <p className="text-xs font-semibold">OCR du document exact avant approbation</p>
                          <label className="block text-xs text-muted-foreground">Sélectionner un PDF scanné ou une image (maximum 8 Mio)
                            <input type="file" accept="application/pdf,.pdf,image/*" onChange={(event) => { setRightsOcrFile(event.target.files?.[0] ?? null); setRightsOcrMessage(""); }} className="mt-2 block w-full text-xs" />
                          </label>
                          {rightsOcrFile && <p className="break-all text-[10px] text-muted-foreground">{rightsOcrFile.name} · {(rightsOcrFile.size / 1024 / 1024).toFixed(2)} Mio</p>}
                          <Button type="button" size="sm" variant="outline" onClick={() => void inspectSelectedDocumentOcr()} disabled={!rightsOcrFile || rightsOcrBusy}>
                            {rightsOcrBusy ? <><LoaderCircle className="mr-2 size-4 animate-spin" />OCR en cours…</> : "Lire les mentions imprimées (OCR)"}
                          </Button>
                          {rightsOcrMessage && <p role="status" className="rounded bg-muted/60 p-2 leading-5">{rightsOcrMessage}</p>}
                          <p className="text-[10px] leading-4 text-muted-foreground">OCR exécuté dans ce navigateur, en français et anglais, sur les images ou les 8 premières pages PDF. Les mentions trouvées bloquent l’approbation automatique. L’absence de détection ne prouve jamais l’existence d’une licence.</p>
                        </div>
                        <a className="font-medium underline underline-offset-2" href="https://creativecommons.org/licenses/" target="_blank" rel="noopener noreferrer">Consulter les licences Creative Commons ↗</a>
                      </div>
                      <label className="block text-xs font-semibold">URL de la preuve juridique<input value={rightsEvidenceUrl} onChange={(event) => setRightsEvidenceUrl(event.target.value)} placeholder="https://…" className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal" maxLength={2048} /></label>
                      {/^https:\/\//i.test(rightsEvidenceUrl) && <a href={rightsEvidenceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex text-xs font-medium underline underline-offset-2">Ouvrir automatiquement la preuve juridique ↗</a>}
                      <label className="block text-xs font-semibold">Description de la preuve et des conditions vérifiées<textarea value={rightsEvidenceDescription} onChange={(event) => setRightsEvidenceDescription(event.target.value)} placeholder="La preuve sera préparée après l’analyse automatique ; vérifiez le document, les auteurs et les exceptions avant d’enregistrer…" className="mt-1.5 min-h-32 w-full rounded-lg border bg-background p-3 font-normal leading-5" maxLength={2000} /></label>
                      <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-950">
                        <p className="font-semibold">Confirmer les droits</p>
                        <label className="flex items-start gap-2"><input type="checkbox" checked={rightsCommercial} onChange={(event) => setRightsCommercial(event.target.checked)} className="mt-0.5" /><span>J’ai vérifié que l’utilisation commerciale est autorisée.</span></label>
                        <label className="flex items-start gap-2"><input type="checkbox" checked={rightsDerivative} onChange={(event) => setRightsDerivative(event.target.checked)} className="mt-0.5" /><span>J’ai vérifié que les adaptations et transformations nécessaires sont autorisées.</span></label>
                      </div>
                      <Button onClick={() => void submitRightsReview()} disabled={rightsBusy || !rightsSelectedId} className="w-full min-w-0 whitespace-normal break-words text-center leading-5 sm:w-auto">{rightsBusy ? "Enregistrement…" : rightsDecision === "approved" ? "Approuver et enregistrer les droits" : "Enregistrer la décision humaine"}</Button>
                      {rightsSaveStatus && rightsMessage && <div role={rightsSaveStatus === "error" ? "alert" : "status"} aria-live="polite" className={"w-full min-w-0 break-words rounded-lg border p-3 text-xs leading-5 " + (rightsSaveStatus === "success" ? "border-green-200 bg-green-50 text-green-900" : rightsSaveStatus === "error" ? "border-red-200 bg-red-50 text-red-900" : "border-blue-200 bg-blue-50 text-blue-900")}>{rightsSaveStatus === "success" ? "✓ " : rightsSaveStatus === "error" ? "⚠ " : "… "}{rightsMessage}</div>}
                    </div>
                  </details>
                )}
                <details hidden={workflowStep !== 3} open={hasHumanApprovedRights(rightsCandidates.find((item) => item.candidateId === rightsSelectedId))} className="group overflow-hidden rounded-xl border">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-3 py-3.5 [&::-webkit-details-marker]:hidden">
                      <div><p className="text-sm font-semibold">3. Télécharger et conserver le document</p></div>
                      <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span>
                    </summary>
                    <div className="space-y-3 border-t bg-slate-50/50 p-3 sm:p-4">
                      
                      <div className="min-w-0 space-y-2">
                        <Button type="button" variant="outline" onClick={() => void downloadSelectedSourceDocument()} disabled={sourceDownloadBusy || !rightsSelectedId || !hasHumanApprovedRights(rightsCandidates.find((item) => item.candidateId === rightsSelectedId))} className="flex h-auto min-h-11 w-full max-w-full whitespace-normal break-words px-3 py-3 text-center leading-5">
                          {sourceDownloadBusy ? <><LoaderCircle className="mr-2 size-4 shrink-0 animate-spin" />Récupération…</> : <><FileText className="mr-2 size-4 shrink-0" />Télécharger directement le document</>}
                        </Button>
                        {rightsSelectedId && !hasHumanApprovedRights(rightsCandidates.find((item) => item.candidateId === rightsSelectedId)) && <p className="break-words text-xs leading-5 text-amber-800">Téléchargement disponible après approbation humaine des droits de cette source.</p>}
                        {downloadFallbackUrl && <p className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">Le serveur de l’éditeur ne permet pas le transfert automatique de cette ressource.</p>}
                        {downloadReady && <div className="w-full min-w-0 space-y-2 rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-slate-800" role="status"><p className="break-all font-semibold">Document prêt : {downloadReady.name}</p><a href={downloadReady.url} download={downloadReady.name} onClick={() => setQuarantineMessage("Téléchargement demandé : " + downloadReady.name)} className="flex min-h-12 w-full min-w-0 items-center justify-center rounded-lg bg-slate-900 px-3 py-3 text-center font-semibold leading-5 text-white hover:bg-slate-700">Enregistrer le fichier sur mon téléphone</a><a href={downloadReady.url} target="_blank" rel="noopener noreferrer" className="block break-words text-center font-medium text-slate-700 underline underline-offset-2">Ouvrir le document si l’enregistrement est bloqué</a><p className="break-words text-[11px] leading-4 text-slate-600">Le document est aussi préparé pour la quarantaine privée. Le navigateur peut demander de confirmer l’enregistrement.</p></div>}
                      </div>
                      <label className="block text-xs font-semibold">Format du document
                        <select value={quarantineContentType} onChange={(event) => { setQuarantineContentType(event.target.value); setQuarantinePdfFile(null); }} className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal">
                          <option value="application/pdf">PDF avec texte sélectionnable (recommandé)</option><option value="application/vnd.openxmlformats-officedocument.wordprocessingml.document">Document Word (.docx)</option><option value="image/png">Image PNG (OCR de secours)</option><option value="image/jpeg">Image JPEG (OCR de secours)</option><option value="text/html">HTML</option><option value="application/xml">XML scientifique (JATS/TEI)</option><option value="text/plain">Texte brut</option>
                        </select>
                      </label>
                      {["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/png", "image/jpeg"].includes(quarantineContentType) ? (
                        <label className="block rounded-lg border border-dashed bg-background p-4 text-xs font-medium">Sélectionner le fichier numérique original
                          <input type="file" accept={quarantineContentType === "application/pdf" ? "application/pdf,.pdf" : quarantineContentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" : quarantineContentType === "image/png" ? "image/png,.png" : "image/jpeg,.jpg,.jpeg"} onChange={(event) => setQuarantinePdfFile(event.target.files?.[0] ?? null)} className="mt-2 block w-full text-xs font-normal" />
                          {quarantinePdfFile && <span className="mt-2 block break-all text-muted-foreground">{quarantinePdfFile.name} · {(quarantinePdfFile.size / 1024 / 1024).toFixed(2)} Mio</span>}
                          <span className="mt-2 block text-[11px] leading-4 text-muted-foreground">Privilégiez un PDF dont le texte est sélectionnable ou un fichier Word DOCX. Les images et PDF scannés ne passent par OCR qu’en solution de secours.</span>
                        </label>
                      ) : <label className="block text-xs font-semibold">Contenu intégral du document<textarea value={quarantineContent} onChange={(event) => setQuarantineContent(event.target.value)} placeholder="Collez le contenu intégral de la source autorisée…" className="mt-1.5 min-h-36 w-full rounded-lg border bg-background p-3 text-xs font-normal leading-5" maxLength={10 * 1024 * 1024} /></label>}
                      <Button onClick={() => void quarantineSelectedDocument()} disabled={quarantineBusy || !rightsSelectedId || !hasHumanApprovedRights(rightsCandidates.find((item) => item.candidateId === rightsSelectedId)) || (["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/png", "image/jpeg"].includes(quarantineContentType) ? !quarantinePdfFile : !quarantineContent.trim())} className="w-full sm:w-auto">
                        {quarantineBusy ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Conservation en cours…</> : <><FileText className="mr-2 size-4" />Ajouter le document téléchargé à la quarantaine privée</>}
                      </Button>
                      {quarantineMessage && <p className="rounded-lg bg-background p-3 text-xs leading-5" role="status">{quarantineMessage}</p>}
                    </div>
                  </details>
                {rightsCandidates.length === 0 && workflowStep === 3 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">Pour déposer un document dans la quarantaine, commencez par charger une source à l’étape 1, puis enregistrez une validation humaine de ses droits à l’étape 2. Le dépôt direct reste bloqué tant que ces contrôles ne sont pas effectués.</p>}
                {rightsCandidates.length > 0 && (
                  <details hidden={workflowStep !== 4} onToggle={(event) => { if (event.currentTarget.open) void loadQuarantinedDocuments(); }} className="group overflow-hidden rounded-xl border">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-3 py-3.5 [&::-webkit-details-marker]:hidden">
                      <div><p className="text-sm font-semibold">4. Registre de quarantaine et contrôle qualité</p></div>
                      <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span>
                    </summary>
                    <div className="space-y-3 border-t p-3 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Les documents conservés restent privés et exclus de l’entraînement.</p><Button size="sm" variant="outline" onClick={() => void loadQuarantinedDocuments()} disabled={quarantineListBusy}>{quarantineListBusy ? "Lecture…" : "Actualiser la liste"}</Button></div>
                      {quarantineDocuments.map((document) => (
                        <div key={document.document_id} className="space-y-1 rounded-lg border bg-slate-50 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{document.extracted_characters.toLocaleString()} caractères · {document.extraction_status}</span><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void openQuarantinedDocument(document.document_id)} disabled={quarantinePreviewBusy}>{quarantinePreviewBusy ? "Ouverture…" : "Consulter le texte"}</Button><Button size="sm" variant="outline" onClick={() => void downloadQuarantinedOriginal(document.document_id)} disabled={!document.original_storage_path}>Télécharger l’original</Button></div></div>
                          <p className="text-[10px] text-muted-foreground">Extraction : {document.extraction_method === "ocr" ? "OCR · " + (document.ocr_pages_scanned ?? 0) + " page(s)" + (document.ocr_partial ? " · partielle" : "") : "native"} · Original : {document.original_storage_path ? "conservé" : "ancien enregistrement sans original"}</p>
                          <p className="break-all text-[10px] text-muted-foreground">SHA-256 du texte : {document.sha256}</p><p className="break-all text-[10px] text-muted-foreground">ID de quarantaine : {document.document_id}</p><p className="text-[10px] text-muted-foreground">Enregistré : {new Date(document.created_at).toLocaleString()} · Entraînement : non autorisé à ce stade</p>
                        </div>
                      ))}
                      {!quarantineDocuments.length && <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">Aucun document affiché. Utilisez « Actualiser la liste » pour vérifier le dossier sélectionné.</p>}
                      {quarantinePreview && <div className="space-y-2 rounded-lg border bg-background p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">Aperçu du document privé</p><Button size="sm" variant="outline" onClick={() => downloadQuarantinedText()}>Télécharger le texte extrait</Button></div>{downloadReady && <a href={downloadReady.url} download={downloadReady.name} className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border bg-white px-3 text-xs font-semibold underline sm:w-auto">Enregistrer : {downloadReady.name}</a>}<p className="break-all text-[10px] text-muted-foreground">SHA-256 : {quarantinePreview.document.sha256}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs leading-5">{quarantinePreview.content.slice(0, 20000)}</pre><p className="text-[10px] text-muted-foreground">Aperçu limité à 20 000 caractères. Le document complet reste privé.</p></div>}
                    </div>
                  </details>
                )}
              </div>
              <div className="flex flex-col gap-3 border-t bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-1.5" aria-label="Progression du formulaire">
                  {[1,2,3,4,5].map((step) => <span key={step} className={"h-2 flex-1 rounded-full " + (workflowStep >= step ? "bg-emerald-600" : "bg-slate-200")} />)}
                  <span className="ml-2 whitespace-nowrap text-xs font-semibold text-slate-600">Étape {workflowStep}/5</span>
                </div>
                <div className="flex gap-2">
                  <Button type="button" onClick={() => setWorkflowStep((step) => Math.max(1, step - 1))} disabled={workflowStep === 1 || sourceDownloadBusy || quarantineBusy || rightsBusy || rightsInspectBusy} className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700 sm:flex-none">Précédent</Button>
                  <Button type="button" onClick={() => void advanceWorkflowStep()} disabled={workflowStep === 5 || !canAdvanceWorkflow || sourceDownloadBusy || quarantineBusy || rightsBusy || rightsInspectBusy || quarantineListBusy} className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none">Suivante</Button>
                </div>
              </div>
            </section>

            <details hidden={workflowStep !== 5} className="group overflow-hidden rounded-2xl border bg-background shadow-sm">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4 [&::-webkit-details-marker]:hidden sm:px-5">
                <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700"><Database className="size-5" /></div>
                <div className="min-w-0 flex-1"><h3 className="text-sm font-bold">5. Admission contrôlée du corpus dans Supabase</h3></div>
                <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span>
              </summary>
              <div className="space-y-3 border-t bg-slate-50/50 p-4 sm:p-5">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">L’import vérifie le texte intégral, l’URL, l’empreinte du fichier privé et une validation des droits actuelle et traçable. Il ne lance aucun entraînement. Ne renseignez « includeInTraining=true » que lorsque tous les contrôles requis sont réunis.</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold">Dossier<select value={corpusDossier} onChange={(event) => { setCorpusDossier(event.target.value); setRightsCandidates([]); setRightsSelectedId(""); setRightsMessage(""); }} className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal"><option value="general">Général</option><option value="education">Éducation</option><option value="science">Sciences</option><option value="mathematics">Mathématiques</option><option value="law-governance">Droit et gouvernance</option><option value="history-culture">Histoire et culture</option><option value="technology">Technologie</option><option value="economy-development">Économie et développement</option><option value="health">Santé</option><option value="environment">Environnement</option></select></label>
                  <label className="text-xs font-semibold">Identifiant commun du corpus<input value={corpusId} onChange={(event) => setCorpusId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 font-normal" maxLength={80} /></label>
                </div>
                <label className="block rounded-lg border border-dashed bg-background p-3 text-xs font-semibold">Fichier JSONL · maximum 5 Mio<input type="file" accept=".jsonl,application/x-ndjson,application/json" onChange={(event) => setCorpusFile(event.target.files?.[0] ?? null)} className="mt-2 block w-full font-normal" />{corpusFile && <span className="mt-1 block break-all text-muted-foreground">{corpusFile.name} · {(corpusFile.size / 1024 / 1024).toFixed(2)} Mio</span>}</label>
                <p className="text-[11px] leading-5 text-muted-foreground">Chaque ligne doit contenir le texte intégral exact, sourceUrl, candidateId, quarantineDocumentId, attribution, authorization et includeInTraining. Le même identifiant réunit les dossiers d’une même version de corpus.</p>
                <Button onClick={() => void importReviewedCorpus()} disabled={!corpusFile || corpusBusy || !corpusId.trim()} className="w-full sm:w-auto">{corpusBusy ? "Import en cours…" : "Vérifier et importer dans Supabase"}</Button>
                {corpusMessage && <p className="rounded-lg bg-background p-3 text-xs leading-5" role="status">{corpusMessage}</p>}
              </div>
            </details>
            </fieldset>
          </>
        )}

        <details className="group overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">Fonctionnalités complémentaires et formats pris en charge <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span></summary>
          <div className="border-t p-2 sm:p-3">
        <section aria-labelledby="bersa-lm-features" className="overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-sm">
          <div className="border-b border-indigo-50 px-4 py-4 sm:px-5">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-600">Interface retenue · version mobile et ordinateur</p>
            <h3 id="bersa-lm-features" className="mt-1 text-base font-bold text-slate-900">Toutes les fonctionnalités BERSA-LM</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">Recherche, droits, preuve, téléchargement, quarantaine et admission.</p>
          </div>
          <div className="grid grid-cols-1 gap-px bg-slate-100 sm:grid-cols-2 lg:grid-cols-3">
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-indigo-700"><Search className="size-4" /><h4 className="text-sm font-semibold text-slate-900">1. Recherche des sources</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Dix domaines scientifiques : général, éducation, sciences, mathématiques, droit et gouvernance, histoire et culture, technologie, économie et développement, santé, environnement.</p>
              <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">Disponible dans le parcours</span>
            </article>
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-indigo-700"><ShieldCheck className="size-4" /><h4 className="text-sm font-semibold text-slate-900">2. Analyse des licences et restrictions</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Analyse individuelle ou groupée, détection des mentions de droits, restrictions, métadonnées, images et médias intégrés. OCR des mentions imprimées pour l’examen des droits.</p>
              <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">Automatisation assistée</span>
            </article>
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-violet-700"><FileText className="size-4" /><h4 className="text-sm font-semibold text-slate-900">3. Licence et preuve juridique</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Espaces distincts « Voir la licence » et « Voir la preuve », URL et description préremplies lorsque détectées, vérification des auteurs, conditions, usage commercial et adaptations.</p>
              <span className="mt-3 inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">Décision finale humaine</span>
            </article>
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-indigo-700"><FileText className="size-4" /><h4 className="text-sm font-semibold text-slate-900">4. Téléchargement du document</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Récupération depuis le lien officiel, enregistrement sur l’appareil et lien de secours vers la source lorsque le serveur distant bloque le transfert.</p>
              <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">PDF et contenus web pris en charge</span>
            </article>
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-indigo-700"><Database className="size-4" /><h4 className="text-sm font-semibold text-slate-900">5. Quarantaine et contrôle qualité</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Conservation privée du fichier original et du texte extrait, empreinte SHA-256, aperçu, récupération de l’original et suivi de la méthode OCR/native.</p>
              <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">Traçabilité et stockage privé</span>
            </article>
            <article className="min-w-0 bg-white p-4">
              <div className="flex items-center gap-2 text-indigo-700"><CheckCircle2 className="size-4" /><h4 className="text-sm font-semibold text-slate-900">6. Admission contrôlée du corpus</h4></div>
              <p className="mt-2 text-xs leading-5 text-slate-600">Préparation et import JSONL, contrôle des droits actuels, attribution et identité du document. Aucun entraînement n’est déclenché automatiquement.</p>
              <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">Import protégé</span>
            </article>
          </div>
          <div className="flex flex-col gap-2 border-t bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-5 text-slate-600"><strong>Formats actuellement pris en charge :</strong> PDF à texte natif, Word DOCX, HTML, XML, texte brut et images PNG/JPEG via OCR. L’OCR de secours porte sur les 8 premières pages PDF (limite de 8 Mio) et signale les extractions partielles. Les PDF à texte sélectionnable et les DOCX sont extraits sans OCR. ODT, XLSX et PPTX ne sont pas encore pris en charge pour l’admission complète.</p>
            <p className="shrink-0 text-[10px] font-semibold text-slate-500">Original conservé · droits vérifiés · entraînement séparé</p>
          </div>
        </section>
          </div>
        </details>

        <details className="group overflow-hidden rounded-2xl border bg-background shadow-sm">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4 [&::-webkit-details-marker]:hidden sm:px-5">
            <div className="rounded-xl bg-sky-50 p-2.5 text-sky-700"><Activity className="size-5" /></div>
            <div className="min-w-0 flex-1"><h3 className="text-sm font-bold">Outils de diagnostic technique</h3><p className="mt-1 text-xs text-muted-foreground">Appareil, stockage, recherche publique et moteur local.</p></div>
            <span className="text-xs text-muted-foreground group-open:rotate-180">⌄</span>
          </summary>
          <div className="space-y-4 border-t p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2"><Button size="sm" onClick={() => void runDeviceTests()} disabled={running}><Activity className="mr-1 size-4" />{running ? "Vérification…" : "Tester l'appareil et le stockage"}</Button>{!engineReady && <Button size="sm" variant="outline" onClick={onActivateEngine}><Play className="mr-1 size-4" />Activer le moteur local</Button>}<span className="text-xs text-muted-foreground">{engineReady ? "Moteur local actif" : "Moteur local non activé"}</span></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border p-3"><p className="text-sm font-semibold">Recherche publique et bibliothèque</p><input value={researchQuery} onChange={(event) => setResearchQuery(event.target.value)} className="h-10 w-full rounded-lg border bg-background px-3 text-xs" placeholder="Sujet à rechercher" /><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void runResearchTest()} disabled={!researchQuery.trim()}>Tester Internet</Button><Button size="sm" variant="outline" onClick={() => void runLibraryTest()} disabled={!items.length}>Tester les documents</Button></div></div>
              <div className="space-y-2 rounded-xl border p-3"><p className="text-sm font-semibold">Réponse du moteur local</p><input value={modelPrompt} onChange={(event) => setModelPrompt(event.target.value)} className="h-10 w-full rounded-lg border bg-background px-3 text-xs" /><Button size="sm" variant="outline" onClick={() => void runModelTest()} disabled={!engineReady || !modelPrompt.trim()}>Lancer le test du modèle</Button></div>
            </div>
            {modelAnswer && <div className="max-h-48 overflow-auto rounded-xl border bg-muted/30 p-3 text-xs leading-5"><strong>Réponse du test :</strong><p className="mt-1 whitespace-pre-wrap">{modelAnswer}</p></div>}
            {results.length > 0 && <div className="space-y-2 rounded-xl border p-3">{results.map((result) => <div key={result.id} className="flex items-start gap-2 border-b pb-2 last:border-0 last:pb-0"><StatusIcon status={result.status} /><div className="min-w-0"><p className="text-xs font-semibold">{result.label}</p><p className="text-xs leading-5 text-muted-foreground">{result.detail}</p></div></div>)}</div>}
            <p className="text-[11px] leading-5 text-muted-foreground">Les tests Internet nécessitent une connexion. Le test du modèle utilise le moteur déjà activé. Le test de stockage crée puis supprime une donnée temporaire.</p>
          </div>
        </details>

        <footer className="rounded-xl border bg-white px-4 py-3 text-[11px] leading-5 text-muted-foreground">
          <p className="font-semibold text-foreground">Principe de sécurité BERSA-LM</p>
          <p>La découverte d’une source, l’examen de ses droits, la conservation en quarantaine et l’admission au corpus sont des opérations distinctes. Aucun document n’est utilisé pour l’entraînement sans les contrôles prévus.</p>
          <p className="mt-1">Les tests techniques sont indépendants de l’atelier de rédaction et ne rédigent ni ne modifient vos documents.</p>
        </footer>
      </div>
    </section>
  );
}