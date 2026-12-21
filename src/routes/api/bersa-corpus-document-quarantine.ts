// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ingestBersaDossierJsonlToDedicatedStore } from "../../../bersa-ai/model/dossier-jsonl-ingestion.server";
import { extractBersaDocumentText } from "../../../bersa-ai/model/dossier-document-extraction";
import { decodeBersaDocumentBytes } from "../../../bersa-ai/model/document-byte-decoding";
import { classifyBersaSourceDossier } from "../../../bersa-ai/model/dossier-source-discovery";
import { syncBersaDiscoveredSourcesWithServer } from "../../../bersa-ai/model/source-candidate-discovery.server";
import { canonicalizeBersaCorpusSourceUrl, createBersaCorpusCandidateId } from "../../../bersa-ai/model/reviewed-corpus-preparation";
import { detectBersaDocumentLanguage } from "../../../bersa-ai/src/corpus-preparation";
import { extractBersaPdfText } from "../../../bersa-ai/model/dossier-pdf-extraction";
import { extractBersaOfficeArchiveText, extractBersaRtfText } from "../../../bersa-ai/model/office-archive-extraction";
import { getBersaServerSupabaseArtifactStore } from "../../../bersa-ai/model/supabase-artifact-store.server";
import { markBersaCorpusRecordsRemoved, readBersaCorpusStoreManifest } from "../../../bersa-ai/model/corpus-batch-store";
import { isAllowedTrustedDocumentRedirect, isSafeBersaPublicHttpsUrl } from "../../../bersa-ai/model/document-source-url";
import { BERSA_MAX_DOCUMENT_CHARACTERS, BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS, isWithinBersaDocumentCharacterLimit } from "../../../bersa-ai/model/document-limits";

const BUCKET = "bersa-lm-storage";
const MAX_BODY_BYTES = 80 * 1024 * 1024;
const MAX_SOURCE_BYTES = 47 * 1024 * 1024;
const requests = new Map();
const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

function operatorIds(environment) {
  // Compte opérateur principal confirmé par son identité Supabase.
  const ids = new Set(["f54939e1-c2fa-4c4e-9286-210c5ad4f9cd"]);
  const raw = environment["BERSA_TRAINING_OPERATOR_USER_IDS"];
  if (typeof raw === "string") {
    for (const value of raw.split(",")) {
      const id = value.trim();
      if (id) ids.add(id);
    }
  }
  return ids;
}

async function authorize(request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  }
  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    const status = authentication.reason === "unavailable" ? 503 : 401;
    return { response: Response.json({ error: "Authentification requise." }, { status }) };
  }
  if (!operatorIds(environment).has(authentication.identity.userId)) {
    return { response: Response.json({ error: "Compte non autorisé à examiner les documents BERSA." }, { status: 403 }) };
  }
  return { identity: authentication.identity };
}

async function handleOperatorCheck(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const documentId = url.searchParams.get("documentId");
  const dossierId = url.searchParams.get("dossierId") || "";
  try {
    if (documentId) {
      if (!/^[0-9a-f-]{36}$/i.test(documentId)) {
        return Response.json({ error: "Identifiant de document invalide." }, { status: 400 });
      }
      const { data: document, error } = await supabaseAdmin.rpc("bersa_get_extracted_document", {
        p_document_id: documentId,
      });
      if (error) throw new Error(error.message);
      if (!document || typeof document.storagePath !== "string" || typeof document.trainingEligible !== "boolean"
        || document.extractionStatus !== "quarantined"
        || document.storageBucket !== BUCKET
        || typeof document.dossierId !== "string" || !DOSSIERS.has(document.dossierId)
        || typeof document.candidateId !== "string" || !/^[a-f0-9]{64}$/.test(document.candidateId)
        || !document.storagePath.startsWith("quarantine/" + document.dossierId + "/" + document.candidateId + "/")
        || typeof document.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(document.sha256)
        || typeof document.requestedUrl !== "string" || typeof document.finalUrl !== "string"
        || typeof document.mediaType !== "string") {
        return Response.json({ error: "Métadonnées de quarantaine incomplètes ou incohérentes." }, { status: 409 });
      }
      if (url.searchParams.get("original") === "1") {
        const originalPathParts = typeof document.originalStoragePath === "string" ? document.originalStoragePath.split("/") : [];
        if (originalPathParts.length !== 4 || originalPathParts[0] !== "original" || originalPathParts[1] !== document.dossierId || originalPathParts[2] !== document.candidateId || !/^[a-f0-9]{64}\.bin$/.test(originalPathParts[3])) {
          return Response.json({ error: "Le fichier original n’est pas disponible pour cet ancien enregistrement." }, { status: 404 });
        }
        const { data: original, error: originalError } = await supabaseAdmin.storage.from(BUCKET).download(document.originalStoragePath);
        if (originalError || !original) throw new Error("Téléchargement du fichier original privé impossible.");
        const originalBytes = new Uint8Array(await original.arrayBuffer());
        const originalDigest = await sha256Hex(originalBytes);
        if (originalPathParts[3] !== originalDigest + ".bin" || originalBytes.byteLength !== Number(document.sourceByteLength)) {
          return Response.json({ error: "Le fichier original conservé ne correspond pas à son empreinte ou à sa taille enregistrée." }, { status: 409 });
        }
        const extensionByMediaType = {
          "application/pdf": "pdf",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
          "application/vnd.oasis.opendocument.text": "odt",
          "application/vnd.oasis.opendocument.spreadsheet": "ods",
          "application/vnd.oasis.opendocument.presentation": "odp",
          "application/epub+zip": "epub",
          "application/rtf": "rtf", "text/rtf": "rtf",
          "text/plain": "txt", "text/csv": "csv", "text/markdown": "md",
          "text/tab-separated-values": "tsv", "application/json": "json",
          "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
          "image/gif": "gif", "image/bmp": "bmp", "image/tiff": "tiff", "image/svg+xml": "svg",
        };
        const extension = extensionByMediaType[document.mediaType]
          || (typeof document.originalFileName === "string" && /\.[a-z0-9]{1,10}$/i.test(document.originalFileName)
            ? document.originalFileName.split(".").pop().toLowerCase() : "bin");
        return new Response(original, { headers: {
          "content-type": document.mediaType || "application/octet-stream",
          "content-disposition": 'attachment; filename="bersa-source-original.' + extension + '"',
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        } });
      }
      const { data: file, error: downloadError } = await supabaseAdmin.storage
        .from(BUCKET).download(document.storagePath);
      if (downloadError || !file) throw new Error("Lecture du fichier privé impossible.");
      const content = await file.text();
      if (new TextEncoder().encode(content).byteLength > 47_000_000) throw new Error("Le document dépasse la capacité de consultation de 47 Mo.");
      const contentBytes = new TextEncoder().encode(content);
      const actualSha256 = await sha256Hex(contentBytes);
      if (actualSha256 !== document.sha256 || contentBytes.byteLength > 47_000_000
        || content.length !== Number(document.extractedCharacters)) {
        return Response.json({ error: "Le texte extrait ne correspond pas à son empreinte, sa taille ou ses métadonnées." }, { status: 409 });
      }
      let originalIntegrityVerified = false;
      const originalPathParts = typeof document.originalStoragePath === "string" ? document.originalStoragePath.split("/") : [];
      const originalPathValid = originalPathParts.length === 4 && originalPathParts[0] === "original"
        && originalPathParts[1] === document.dossierId && originalPathParts[2] === document.candidateId
        && /^[a-f0-9]{64}\.bin$/.test(originalPathParts[3]);
      if (originalPathValid) {
        const { data: originalFile, error: originalError } = await supabaseAdmin.storage.from(BUCKET).download(document.originalStoragePath);
        if (!originalError && originalFile) {
          const originalBytes = new Uint8Array(await originalFile.arrayBuffer());
          const originalDigest = await sha256Hex(originalBytes);
          originalIntegrityVerified = originalPathParts[3] === originalDigest + ".bin"
            && originalBytes.byteLength === Number(document.sourceByteLength);
        }
      }
      let extractionWarnings = [];
      const metadataPath = "metadata/" + document.dossierId + "/" + document.candidateId + "/" + document.sha256 + ".json";
      try {
        const { data: metadataFile } = await supabaseAdmin.storage.from(BUCKET).download(metadataPath);
        if (metadataFile) {
          const metadata = JSON.parse(await metadataFile.text());
          extractionWarnings = Array.isArray(metadata?.extractionWarnings)
            ? metadata.extractionWarnings.filter((warning) => typeof warning === "string").slice(0, 50)
            : [];
        }
      } catch {
        // Older records may not have a metadata sidecar; their durable OCR flags remain authoritative.
      }
      const extractionComplete = document.extractionPending !== true
        && document.extractionIncomplete !== true
        && document.ocrPartial !== true
        && !hasIncompleteExtractionWarnings(extractionWarnings);
      return Response.json({
        document, content, integrityVerified: true, originalIntegrityVerified,
        trainingEligible: document.trainingEligible === true && extractionComplete,
        extractionComplete, extractionWarnings,
      }, { headers: { "cache-control": "no-store" } });
    }
    if (url.searchParams.get("corpusStatus") === "1") {
      const corpusId = url.searchParams.get("corpusId") || "bersa-general-20261216";
      if (!/^bersa-[a-z0-9][a-z0-9._-]{1,78}[a-z0-9]$/.test(corpusId)) {
        return Response.json({ error: "Identifiant du corpus invalide." }, { status: 400 });
      }
      const { data: completedData, error: completedError } = await supabaseAdmin.rpc(
        "bersa_list_training_completed_documents", { p_corpus_id: corpusId },
      );
      if (completedError) throw new Error(completedError.message);
      const completedDocuments = Array.isArray(completedData) ? completedData : [];
      const manifest = await readBersaCorpusStoreManifest(
        getBersaServerSupabaseArtifactStore(BUCKET),
        { prefix: "corpora", corpusId },
      );
      const trainingCorpusTotalRecords = Math.max(
        0, (manifest?.acceptedRecords ?? 0) - (manifest?.removedRecordIds?.length ?? 0),
      );
      const documents = completedDocuments.map((document) => ({
        documentId: String(document.documentId || ""),
        dossierId: String(document.dossierId || "general"),
        title: "Document BERSA " + String(document.documentId || "").slice(0, 8),
      })).filter((document) => /^[0-9a-f-]{36}$/i.test(document.documentId) && DOSSIERS.has(document.dossierId));
      return Response.json({
        corpusId,
        trainingPreparedCount: documents.length,
        trainingCorpusTotalRecords,
        documents,
      }, { headers: { "cache-control": "no-store" } });
    }
    if (!DOSSIERS.has(dossierId)) {
      return Response.json({ error: "Précisez un dossier BERSA valide." }, { status: 400 });
    }
    const requestedLimit = Number(url.searchParams.get("limit") || "100");
    const requestedOffset = Number(url.searchParams.get("offset") || "0");
    const limit = Number.isSafeInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 100;
    const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
    const { data, error } = await supabaseAdmin.rpc("bersa_list_extracted_documents", {
      p_dossier_id: dossierId, p_limit: limit, p_offset: offset,
    });
    if (error) throw new Error(error.message);
    const listedDocuments = Array.isArray(data) ? data : [];
    // Listing is intentionally read-only and lightweight. Integrity checks are
    // performed only for the document the operator explicitly validates; hashing
    // every original and extracted file on each dossier refresh made quarantine
    // navigation scale with the entire corpus and blocked rapid additions.
    const documents = await Promise.all(listedDocuments.map(async (document) => {
      const ocrCapableSource = document.media_type === "application/pdf"
        || String(document.media_type).startsWith("image/");
      // An earlier OCR attempt can deliberately set extraction_pending=false
      // after it has exhausted its automatic retry. That must stop background
      // retry loops, but it must NOT hide the operator's manual recovery action.
      // Also include legacy rows marked incomplete even when ocr_partial=false:
      // native extraction can be truncated without the browser OCR flag.
      // Any incomplete extraction can be retried from its preserved original:
      // PDF/images use browser OCR; DOCX/RTF/EPUB/text use native extraction.
      // Only the OCR-partial flag itself is restricted to OCR-capable sources.
      const incompleteExtractionNeedsRetry = document.extraction_incomplete === true
        || (document.ocr_partial === true && ocrCapableSource);
      const nativeExtractionNeedsOcr = document.extraction_pending !== false
        && document.training_eligible !== true
        && Number(document.extracted_characters) < 1
        && document.extraction_method === "native"
        && ocrCapableSource;

      // Older manual PDF uploads could persist the literal placeholder
      // "OCR EN ATTENTE" with extraction_pending=false/null. Its 14 characters
      // made the old zero-length test miss it forever. Inspect only these tiny
      // manual PDF records, then resume OCR from the preserved original bytes.
      let storedOcrPlaceholder = false;
      if (document.media_type === "application/pdf"
        && document.acquisition_method === "manual_file_upload"
        && document.extraction_method === "native"
        && Number(document.extracted_characters) <= 20
        && document.training_eligible !== true) {
        try {
          const { data: fullDocument } = await supabaseAdmin.rpc("bersa_get_extracted_document", {
            p_document_id: document.document_id,
          });
          if (typeof fullDocument?.storagePath === "string") {
            const { data: extractedFile } = await supabaseAdmin.storage.from(BUCKET).download(fullDocument.storagePath);
            if (extractedFile) {
              storedOcrPlaceholder = (await extractedFile.text()).trim().toUpperCase() === "OCR EN ATTENTE";
            }
          }
        } catch {
          // A failed optional probe must not block quarantine listing.
        }
      }
      return {
        ...document,
        // Keep legacy placeholders and partial OCR jobs resumable after reload.
        extraction_pending: document.extraction_pending === true
          || incompleteExtractionNeedsRetry
          || nativeExtractionNeedsOcr
          || storedOcrPlaceholder,
      };
    }));
    return Response.json({
      dossierId,
      documents,
      trainingEligible: documents.length > 0 && documents.every((document) => document.training_eligible === true),
      validatedCount: documents.filter((document) => document.training_eligible === true).length,
      pendingValidationCount: documents.filter((document) => document.training_eligible !== true).length,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Consultation de la quarantaine impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

async function readBoundedBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let output = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      output += decoder.decode(value, { stream: true });
    }
    return output + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A capped, partial or low-confidence extraction must never enter training as complete text. */
function hasIncompleteExtractionWarnings(warnings) {
  return Array.isArray(warnings) && warnings.some((warning) =>
    typeof warning === "string" && /limité au plafond|limité à(?:u|ux)?\s*\d+|peut être incomplet|ocr partiel|ocr requis|confiance OCR faible|confiance faible|interrompu/i.test(warning));
}

/** Reject access-control interstitials masquerading as document text. */
function isAccessChallengeContent(content, sourceUrl = "") {
  let urlPath = "";
  try {
    const parsed = new URL(sourceUrl);
    urlPath = (parsed.pathname + parsed.search).toLowerCase();
  } catch { /* invalid URLs are rejected by the caller's URL validation */ }
  if (/verify[_-]?human|captcha|challenge|access[-_]?denied|\/login(?:\/|$)/i.test(urlPath)) return true;
  const sample = String(content || "").slice(0, 20_000).toLowerCase();
  const markers = [
    "verify you are human", "prove you are human", "checking your browser",
    "enable javascript and cookies", "unusual traffic from your computer",
    "complete the security check", "please verify that you are not a robot",
    "captcha challenge", "human verification required", "access to this page has been denied",
  ];
  return markers.some((marker) => sample.includes(marker));
}

async function* jsonlRecordChunks(records) {
  for (const record of records) yield JSON.stringify(record) + "\n";
}

async function archiveQuarantinedDocuments(payload, operatorUserId) {
  if (typeof operatorUserId !== "string" || !operatorUserId) {
    return Response.json({ error: "Authentification requise avant l’indexation." }, { status: 401 });
  }
  const collectionId = typeof payload.collectionId === "string" ? payload.collectionId.trim() : "";
  const documentIds = Array.isArray(payload.documentIds) ? payload.documentIds : [];
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(collectionId) || collectionId.includes("..")) {
    return Response.json({ error: "Identifiant de corpus invalide." }, { status: 400 });
  }
  if (!documentIds.length
    || documentIds.length > 1
    || documentIds.some((id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
    || new Set(documentIds).size !== documentIds.length) {
    return Response.json({ error: "Sélection invalide : l’indexation traite automatiquement un document maximum par opération pour respecter la capacité du Worker." }, { status: 400 });
  }
  const archived = [];
  const alreadyArchived = [];
  const trainingRecordsByDossier = new Map();
  for (const documentId of documentIds) {
    const { data: document, error } = await supabaseAdmin.rpc("bersa_get_extracted_document", {
      p_document_id: documentId,
    });
    if (error) throw new Error("Lecture du document " + documentId + " impossible : " + error.message);
    if (!document || typeof document.trainingEligible !== "boolean" || document.extractionStatus !== "quarantined"
      || document.storageBucket !== BUCKET || typeof document.storagePath !== "string"
      || typeof document.dossierId !== "string" || typeof document.requestedUrl !== "string"
      || !DOSSIERS.has(document.dossierId)
      || !document.storagePath.startsWith("quarantine/" + document.dossierId + "/" + document.candidateId + "/") || !/^[a-f0-9]{64}$/.test(document.candidateId || "")
      || !/^[a-f0-9]{64}$/.test(document.sha256 || "")) {
      throw new Error("Document absent ou non conforme à la quarantaine BERSA : " + documentId);
    }

    // L’indexation technique est indépendante de l’admission au corpus d’entraînement.
    const { data: file, error: fileError } = await supabaseAdmin.storage.from(BUCKET).download(document.storagePath);
    if (fileError || !file) throw new Error("Texte extrait introuvable pour le document " + documentId);
    const content = await file.text();
    if (new TextEncoder().encode(content).byteLength > 47_000_000
      || await sha256Hex(new TextEncoder().encode(content)) !== document.sha256
      || content.length !== Number(document.extractedCharacters)) {
      throw new Error("Le texte conservé doit être non vide et son empreinte doit correspondre au document " + documentId + ".");
    }

    // Recheck the preserved original at archive time as well. A document must
    // never enter the searchable corpus solely because its extracted text matches.
    const originalPathParts = typeof document.originalStoragePath === "string"
      ? document.originalStoragePath.split("/") : [];
    if (document.originalStoragePath && (originalPathParts.length !== 4 || originalPathParts[0] !== "original"
      || originalPathParts[1] !== document.dossierId
      || originalPathParts[2] !== document.candidateId
      || !/^[a-f0-9]{64}\.bin$/.test(originalPathParts[3]))) {
      throw new Error("Le chemin du fichier original du document " + documentId + " est invalide.");
    }
    if (document.originalStoragePath) {
      const { data: originalFile, error: originalError } = await supabaseAdmin.storage
        .from(BUCKET).download(document.originalStoragePath);
      if (originalError || !originalFile) {
        throw new Error("Le fichier original du document " + documentId + " est introuvable.");
      }
      const originalBytes = new Uint8Array(await originalFile.arrayBuffer());
      const originalDigest = await sha256Hex(originalBytes);
      if (originalDigest !== originalPathParts[3].slice(0, -4)
        || originalBytes.byteLength !== Number(document.sourceByteLength)) {
        throw new Error("L’intégrité du fichier original du document " + documentId + " n’est plus vérifiée.");
      }
    }

    // Fetch only the exact source candidate. Listing up to 5,000 candidates
    // for a single document inflated response payloads and consumed Worker
    // subrequest budget without adding validation value.
    const { data: exactCandidates, error: exactCandidateError } = await supabaseAdmin.rpc("bersa_get_source_candidates_by_ids", {
      p_dossier_id: document.dossierId,
      p_candidate_ids: [document.candidateId],
    });
    if (exactCandidateError || !Array.isArray(exactCandidates) || exactCandidates.length > 1) {
      throw new Error("Source documentaire introuvable dans le registre : " + documentId);
    }
    const candidate = exactCandidates[0];
    const metadataPath = `metadata/${document.dossierId}/${document.candidateId}/${document.sha256}.json`;
    let documentMetadata = {};
    const { data: metadataFile, error: metadataReadError } = await supabaseAdmin.storage.from(BUCKET).download(metadataPath);
    if (!metadataReadError && metadataFile) {
      try {
        const parsedMetadata = JSON.parse(await metadataFile.text());
        if (parsedMetadata?.schema === "BERSA-LM-DOCUMENT-METADATA"
          && parsedMetadata.sha256 === document.sha256
          && parsedMetadata.candidateId === document.candidateId) documentMetadata = parsedMetadata;
      } catch { /* legacy or malformed sidecar: preserve the indexed text and provenance */ }
    }
    const extractionWarnings = Array.isArray(documentMetadata.extractionWarnings)
      ? documentMetadata.extractionWarnings.filter((item) => typeof item === "string")
      : [];
    if (document.ocrPartial === true || document.extractionPending === true || document.extractionIncomplete === true
      || hasIncompleteExtractionWarnings(extractionWarnings)) {
      throw new Error("Extraction incomplète pour le document " + documentId
        + " : reprenez l'original avant son admission au corpus d'entraînement.");
    }
    const title = typeof documentMetadata.title === "string" && documentMetadata.title.trim()
      ? documentMetadata.title.trim().slice(0, 300)
      : typeof candidate?.title === "string" && candidate.title.trim()
        ? candidate.title.trim().slice(0, 300) : "Document BERSA " + documentId.slice(0, 8);
    // Admission au corpus documentaire et préparation des exemples d'entraînement
    // reposent uniquement sur les contrôles techniques. Aucune analyse de licence,
    // preuve ou décision n'est appelée dans ce parcours.
    // Réparer les anciens identifiants de candidat qui ne correspondent pas
    // à l'URL canonique conservée. Le fichier original et son identifiant de
    // quarantaine restent inchangés ; le corpus reçoit une identité source
    // déterministe et vérifiable pour éviter le rejet d'un import manuel valide.
    const corpusSourceUrl = canonicalizeBersaCorpusSourceUrl(
      typeof candidate?.canonicalUrl === "string" && candidate.canonicalUrl.trim()
        ? candidate.canonicalUrl : document.requestedUrl,
    );
    const corpusCandidateId = await createBersaCorpusCandidateId(document.dossierId, corpusSourceUrl);
    if (corpusCandidateId !== document.candidateId) {
      await syncBersaDiscoveredSourcesWithServer(document.dossierId, [{
        dossierId: document.dossierId,
        title,
        url: corpusSourceUrl,
        provider: typeof candidate?.provider === "string" && candidate.provider.trim()
          ? candidate.provider : "Import BERSA — identité source réconciliée",
        excerpt: typeof candidate?.excerpt === "string" && candidate.excerpt.trim()
          ? candidate.excerpt : "Identité de source recalculée depuis l'URL canonique conservée.",
        ...(typeof candidate?.publishedAt === "string" ? { publishedAt: candidate.publishedAt } : {}),
        discoveryStatus: "candidate_only",
        rightsStatus: "not_assessed",
        fullTextStatus: "not_retrieved",
        trainingEligible: false,
      }]);
    }
    const languageMetadata = typeof documentMetadata.language === "string"
      ? documentMetadata.language : typeof candidate?.language === "string" ? candidate.language : "und";
    const normalizedLanguageMetadata = /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(languageMetadata)
      ? languageMetadata.split("-")[0].toLowerCase() : "und";
    const language = normalizedLanguageMetadata !== "und"
      ? normalizedLanguageMetadata : detectBersaDocumentLanguage(content);
    const records = trainingRecordsByDossier.get(document.dossierId) || [];
    records.push({
      id: "quarantine-" + documentId,
      title,
      text: content.trim().toUpperCase() === "OCR EN ATTENTE" ? "" : content,
      language,
      authorization: "unknown",
      // The candidate fingerprint is derived from canonicalUrl. Use that exact
      // URL for admission; requestedUrl may contain tracking parameters or a
      // redirect alias and would otherwise make a valid candidate fail its
      // own SHA-256 identity check. Keep the originally requested URL in the
      // attribution and index metadata for complete provenance.
      sourceUrl: corpusSourceUrl,
      attribution: title + " — source canonique : " + corpusSourceUrl
        + " — URL initiale : " + document.requestedUrl,
      dossierId: document.dossierId,
      candidateId: corpusCandidateId,
      quarantineDocumentId: documentId,
      sourceMetadata: {
        originalTitle: typeof documentMetadata.title === "string" ? documentMetadata.title : undefined,
        language,
        authors: Array.isArray(documentMetadata.authors) ? documentMetadata.authors.slice(0, 30).map((author) => String(author).slice(0, 300)) : [],
        publicationDate: typeof documentMetadata.publicationDate === "string" ? documentMetadata.publicationDate : undefined,
        doi: typeof documentMetadata.doi === "string" ? documentMetadata.doi : undefined,
        abstract: typeof documentMetadata.abstract === "string" ? documentMetadata.abstract.slice(0, 5000) : undefined,
        metadataText: typeof documentMetadata.metadataText === "string" ? documentMetadata.metadataText.slice(0, 8000) : undefined,
        provider: typeof documentMetadata.provider === "string" ? documentMetadata.provider : typeof candidate?.provider === "string" ? candidate.provider : undefined,
        sourceExcerpt: typeof documentMetadata.sourceExcerpt === "string" ? documentMetadata.sourceExcerpt.slice(0, 4000) : typeof candidate?.excerpt === "string" ? candidate.excerpt.slice(0, 4000) : undefined,
        originalFileName: typeof documentMetadata.originalFileName === "string" ? documentMetadata.originalFileName : undefined,
        documentId,
        candidateId: corpusCandidateId,
        quarantineCandidateId: document.candidateId,
        quarantineDocumentId: documentId,
        publisher: typeof documentMetadata.publisher === "string" ? documentMetadata.publisher : undefined,
        finalUrl: typeof document.finalUrl === "string" ? document.finalUrl : undefined,
        mediaType: typeof document.mediaType === "string" ? document.mediaType : undefined,
        sourceEncoding: typeof documentMetadata.sourceEncoding === "string" ? documentMetadata.sourceEncoding : undefined,
        sourceUrlKind: typeof documentMetadata.sourceUrlKind === "string" ? documentMetadata.sourceUrlKind : undefined,
        format: typeof documentMetadata.format === "string" ? documentMetadata.format : undefined,
        pageCount: Number.isSafeInteger(documentMetadata.pageCount) ? documentMetadata.pageCount : undefined,
        wordCount: Number.isSafeInteger(documentMetadata.wordCount) ? documentMetadata.wordCount : undefined,
        paragraphCount: Number.isSafeInteger(documentMetadata.paragraphCount) ? documentMetadata.paragraphCount : undefined,
        extractedCharacters: Number.isSafeInteger(documentMetadata.extractedCharacters) ? documentMetadata.extractedCharacters : content.length,
        extractionMethod: typeof documentMetadata.extractionMethod === "string" ? documentMetadata.extractionMethod : undefined,
        extractionPending: documentMetadata.extractionPending === true,
        ocrPagesScanned: Number.isSafeInteger(documentMetadata.ocrPagesScanned) ? documentMetadata.ocrPagesScanned : undefined,
        ocrPartial: documentMetadata.ocrPartial === true,
        extractionWarnings: Array.isArray(documentMetadata.extractionWarnings)
          ? documentMetadata.extractionWarnings.filter((item) => typeof item === "string").slice(0, 50)
          : [],
        sourceByteLength: Number.isSafeInteger(documentMetadata.sourceByteLength) ? documentMetadata.sourceByteLength : Number(document.sourceByteLength),
        sha256: typeof document.sha256 === "string" ? document.sha256 : undefined,
        originalSha256: typeof documentMetadata.originalSha256 === "string" ? documentMetadata.originalSha256 : undefined,
        acquisitionMethod: typeof documentMetadata.acquisitionMethod === "string" ? documentMetadata.acquisitionMethod : undefined,
        capturedAt: typeof documentMetadata.capturedAt === "string" ? documentMetadata.capturedAt : undefined,
        requestedUrl: typeof document.requestedUrl === "string" ? document.requestedUrl : undefined,
      },
      includeInTraining: document.trainingEligible === true,
    });
    if (document.trainingEligible === true) trainingRecordsByDossier.set(document.dossierId, records);
    const indexRecord = {
      format: "BERSA-LM-SEARCH-INDEX",
      version: 1,
      collectionId,
      documentId,
      dossierId: document.dossierId,
      candidateId: document.candidateId,
      title: documentMetadata.title || title,
      metadata: documentMetadata,
      sourceUrl: document.requestedUrl,
      finalUrl: document.finalUrl,
      mediaType: document.mediaType,
      sha256: document.sha256,
      extractedCharacters: content.length,
      indexedAt: document.createdAt || document.retrievedAt || new Date().toISOString(),
      trainingEligible: document.trainingEligible === true,
      trainingStatus: document.trainingEligible === true ? "technical-validation"
        : !content.trim() || content.trim().toUpperCase() === "OCR EN ATTENTE"
          ? "awaiting-extraction" : "awaiting-validation",
      text: content,
    };
    const encoded = new TextEncoder().encode(JSON.stringify(indexRecord));
    if (encoded.byteLength > 49_000_000) throw new Error("Document trop volumineux pour l’index BERSA-LM : " + documentId);
    const indexPath = "corpora/" + collectionId + "/index/" + document.dossierId + "/" + documentId + ".json";
    const { error: uploadError } = await supabaseAdmin.storage.from(BUCKET).upload(indexPath, encoded, {
      contentType: "application/json",
      upsert: false,
      cacheControl: "0",
    });
    if (uploadError) {
      if (!/already exists|duplicate|resource already exists/i.test(uploadError.message)) {
        throw new Error("Indexation impossible pour " + documentId + " : " + uploadError.message);
      }
      const { data: existing, error: existingError } = await supabaseAdmin.storage.from(BUCKET).download(indexPath);
      if (existingError || !existing) throw new Error("Index existant introuvable pour " + documentId);
      const existingRecord = JSON.parse(await existing.text());
      if (existingRecord?.sha256 !== document.sha256 || existingRecord?.documentId !== documentId
        || existingRecord?.collectionId !== collectionId) {
        throw new Error("Conflit d’index pour le document " + documentId);
      }
      // Refresh old index records created before automatic validation was enabled.
      // Only after matching the stored identity and SHA-256 do we replace the index.
      const { error: refreshError } = await supabaseAdmin.storage.from(BUCKET).upload(indexPath, encoded, {
        contentType: "application/json", upsert: true, cacheControl: "0",
      });
      if (refreshError) throw new Error("Mise à jour du statut d’index impossible pour " + documentId + " : " + refreshError.message);
      alreadyArchived.push({ documentId, title, dossierId: document.dossierId, sourceUrl: document.requestedUrl, finalUrl: document.finalUrl });
    } else {
      archived.push({ documentId, title, dossierId: document.dossierId, sha256: document.sha256, sourceUrl: document.requestedUrl, finalUrl: document.finalUrl });
    }
  }

  const trainingImports = [];
  const trainingImportErrors = [];
  const completedDocumentIds = new Set<string>();
  for (const [dossierId, records] of trainingRecordsByDossier.entries()) {
    try {
      const report = await ingestBersaDossierJsonlToDedicatedStore(
        dossierId,
        jsonlRecordChunks(records),
        {
          storage: { prefix: "corpora", corpusId: collectionId },
          recordsPerBatch: 25,
          maxLineCharacters: BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS,
          maxTotalRecords: Number.MAX_SAFE_INTEGER,
          maximumCharactersPerRecord: BERSA_MAX_DOCUMENT_CHARACTERS,
          requireSourceUrl: true,
          appendOnly: true,
        },
        BUCKET,
      );
      const quarantineIdsByRecordId = new Map(records.map((record) => [
        record.id,
        typeof record.quarantineDocumentId === "string" ? record.quarantineDocumentId : "",
      ]));
      const completedForThisDossier = report.processedRecordIds
        .map((recordId) => quarantineIdsByRecordId.get(recordId) || "")
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      if (completedForThisDossier.length) {
        const { error: completionError } = await supabaseAdmin
          .from("bersa_ai_extracted_documents")
          .update({ workflow_completed: true, workflow_corpus_id: collectionId })
          .in("document_id", completedForThisDossier)
          .eq("extraction_status", "quarantined");
        if (completionError) {
          throw new Error("Lot durable accepté, mais la sortie des documents admis n’a pas été enregistrée : " + completionError.message);
        }
        for (const id of completedForThisDossier) completedDocumentIds.add(id);
      }
      trainingImports.push({
        dossierId,
        newlyAcceptedRecords: report.newlyAcceptedRecords,
        newlyRejectedRecords: report.newlyRejectedRecords,
        preparationDuplicates: report.preparationDuplicates,
        rejectionReasons: report.rejectionReasons,
        totalAcceptedRecords: Math.max(0, report.manifest.acceptedRecords - (report.manifest.removedRecordIds?.length || 0)),
      });
    } catch (error) {
      // A training-store failure must never roll back or hide successful search indexing.
      trainingImportErrors.push({
        dossierId,
        error: (error instanceof Error ? error.message : "Préparation du corpus d'entraînement impossible.").slice(0, 300),
      });
    }
  }
  const trainingPreparedCount = completedDocumentIds.length;
  const trainingCorpusTotalRecords = trainingImports.reduce((total, item) => total + item.totalAcceptedRecords, 0);
  const dossierCount = new Set([...archived, ...alreadyArchived].map((item) => item.dossierId)).size;
  return Response.json({
    status: "indexed",
    collectionId,
    archivedCount: archived.length,
    alreadyIndexedCount: alreadyArchived.length,
    dossierCount,
    documents: [...archived, ...alreadyArchived],
    trainingPreparedCount,
    trainingCorpusTotalRecords,
    trainingImports,
    trainingImportErrors,
    completedDocumentIds: [...completedDocumentIds],
    trainingCorpusId: collectionId,
    indexed: true,
    // Un corpus déjà importé reste admissible lors d'une réindexation idempotente,
    // même si aucun nouvel enregistrement n'a été ajouté pendant cette requête.
    trainingEligible: trainingCorpusTotalRecords > 0 && trainingImportErrors.length === 0,
    trainingStarted: false,
  }, { headers: { "cache-control": "no-store" } });
}

async function handleQuarantine(request) {
  if (request.method !== "POST") {
    return Response.json({ error: "Méthode non autorisée." }, { status: 405, headers: { Allow: "POST" } });
  }
  const access = await authorize(request);
  if (access.response) return access.response;
  const now = Date.now();
  const current = requests.get(access.identity.userId);
  if (!current || current.resetAt <= now) {
    if (requests.size > 2000) {
      for (const [key, value] of requests) if (value.resetAt <= now) requests.delete(key);
    }
    requests.set(access.identity.userId, { count: 1, resetAt: now + 60_000 });
  } else if (current.count >= 20) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return Response.json(
      { error: "Limite temporaire de 20 opérations par minute atteinte. La reprise automatique est possible." },
      { status: 429, headers: { "retry-after": String(retryAfter), "cache-control": "no-store" } },
    );
  } else {
    current.count += 1;
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Le format attendu est application/json." }, { status: 415 });
  }
  let payload;
  try {
    payload = JSON.parse(await readBoundedBody(request));
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return Response.json({ error: "Document trop volumineux : maximum 47 Mio." }, { status: 413 });
    }
    return Response.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  if (payload?.mode === "archive") {
    try { return await archiveQuarantinedDocuments(payload, access.identity.userId); }
    catch (error) {
      const message = error instanceof Error ? error.message : "Indexation des documents impossible.";
      return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
    }
  }

  const storeOriginalOnly = payload.mode === "store-original";
  const sourceDossierId = typeof payload.dossierId === "string" ? payload.dossierId : "";
  let dossierId = sourceDossierId;
  let candidateId = typeof payload.candidateId === "string" ? payload.candidateId : "";
  const sourceContent = typeof payload.sourceContent === "string" ? payload.sourceContent : "";
  const sourceEncoding = payload.sourceEncoding === "base64" ? "base64" : "text";
  const requestedAcquisitionMethod = typeof payload.acquisitionMethod === "string" ? payload.acquisitionMethod : "";
  const acquisitionMethod = ["automatic_download", "manual_file_upload", "manual_text", "automatic_page_capture"].includes(requestedAcquisitionMethod)
    ? requestedAcquisitionMethod
    : sourceEncoding === "base64" ? "manual_file_upload" : "manual_text";
  const declaredContentType = typeof payload.contentType === "string" ? payload.contentType.toLowerCase().trim() : "";
  const contentType = declaredContentType.split(";")[0].trim();
  const suppliedSourceUrl = typeof payload.sourceUrl === "string" ? payload.sourceUrl.trim() : "";
  const suppliedSourceTitle = typeof payload.sourceTitle === "string" ? payload.sourceTitle.trim().slice(0, 500) : "";
  const suppliedSourceProvider = typeof payload.sourceProvider === "string" ? payload.sourceProvider.trim().slice(0, 160) : "";
  const suppliedSourceExcerpt = typeof payload.sourceExcerpt === "string" ? payload.sourceExcerpt.trim().slice(0, 4000) : "";
  const suppliedSourceFileName = typeof payload.sourceFileName === "string" ? payload.sourceFileName.trim().slice(0, 240) : "";
  if (!DOSSIERS.has(sourceDossierId)) {
    return Response.json({ error: "Dossier documentaire invalide." }, { status: 400 });
  }
  // Les pages découvertes hors registre peuvent être importées après ouverture
  // humaine : créer d'abord leur notice de provenance, sans les rendre éligibles.
  if (!/^[a-f0-9]{64}$/.test(candidateId) && suppliedSourceUrl) {
    try {
      const normalizedSourceUrl = new URL(suppliedSourceUrl);
      if (!isSafeBersaPublicHttpsUrl(normalizedSourceUrl.toString())) throw new Error("Adresse source publique HTTPS invalide.");
      normalizedSourceUrl.hash = "";
      normalizedSourceUrl.hostname = normalizedSourceUrl.hostname.toLowerCase();
      if (normalizedSourceUrl.pathname.length > 1) normalizedSourceUrl.pathname = normalizedSourceUrl.pathname.replace(/\/+$/, "");
      for (const key of [...normalizedSourceUrl.searchParams.keys()]) {
        if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) normalizedSourceUrl.searchParams.delete(key);
      }
      normalizedSourceUrl.searchParams.sort();
      const canonicalUrl = normalizedSourceUrl.toString();
      const digest = await sha256Hex(new TextEncoder().encode(sourceDossierId + "\n" + canonicalUrl));
      await syncBersaDiscoveredSourcesWithServer(sourceDossierId, [{
        dossierId: sourceDossierId, title: suppliedSourceTitle || canonicalUrl.split('/').filter(Boolean).pop() || normalizedSourceUrl.hostname, url: canonicalUrl,
        provider: suppliedSourceProvider || "URL directe", excerpt: suppliedSourceExcerpt || "Source ajoutée après ouverture humaine du site d’origine.",
        discoveryStatus: "candidate_only", rightsStatus: "not_assessed", fullTextStatus: "not_retrieved",
        trainingEligible: false,
      }]);
      candidateId = digest;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Inscription de la source impossible.";
      return Response.json({ error: message.slice(0, 300) }, { status: 422 });
    }
  }
  if (!/^[a-f0-9]{64}$/.test(candidateId) && !suppliedSourceUrl
    && (acquisitionMethod === "manual_file_upload" || acquisitionMethod === "manual_text")) {
    try {
      // Les imports manuels sans URL publique reçoivent une provenance technique
      // BERSA stable, sans inventer un éditeur ni prétendre connaître le site source.
      const fingerprint = await sha256Hex(new TextEncoder().encode(
        sourceDossierId + "\n" + suppliedSourceFileName + "\n" + sourceContent,
      ));
      const manualUrl = new URL("/bersa-lm/manual/" + fingerprint, request.url);
      manualUrl.protocol = "https:";
      const canonicalUrl = manualUrl.toString();
      await syncBersaDiscoveredSourcesWithServer(sourceDossierId, [{
        dossierId: sourceDossierId,
        title: suppliedSourceTitle || suppliedSourceFileName || "Document ajouté manuellement",
        url: canonicalUrl,
        provider: suppliedSourceProvider || "Import manuel BERSA",
        excerpt: suppliedSourceExcerpt || "Fichier ou texte transmis manuellement à BERSA-LM ; URL éditoriale non fournie.",
        discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
        fullTextStatus: "not_retrieved", trainingEligible: false,
      }]);
      candidateId = await sha256Hex(new TextEncoder().encode(sourceDossierId + "\n" + canonicalUrl));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Création de la provenance manuelle impossible.";
      return Response.json({ error: message.slice(0, 300) }, { status: 422 });
    }
  }
  if (!/^[a-f0-9]{64}$/.test(candidateId)) {
    return Response.json({ error: "Identifiant de source invalide." }, { status: 400 });
  }
  const fileExtension = suppliedSourceFileName.split(".").pop()?.toLowerCase() || "";
  const isPdf = contentType === "application/pdf" || fileExtension === "pdf";
  const isImage = contentType.startsWith("image/") && contentType !== "image/svg+xml";
  const isDocx = contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || fileExtension === "docx";
  const isRtf = contentType === "application/rtf" || contentType === "text/rtf" || fileExtension === "rtf";
  const officeArchiveFormat = ((): "odt" | "ods" | "odp" | "xlsx" | "pptx" | "epub" | null => {
    if (contentType === "application/vnd.oasis.opendocument.text" || fileExtension === "odt") return "odt";
    if (contentType === "application/vnd.oasis.opendocument.spreadsheet" || fileExtension === "ods") return "ods";
    if (contentType === "application/vnd.oasis.opendocument.presentation" || fileExtension === "odp") return "odp";
    if (contentType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" || fileExtension === "xlsx") return "xlsx";
    if (contentType === "application/vnd.openxmlformats-officedocument.presentationml.presentation" || fileExtension === "pptx") return "pptx";
    if (contentType === "application/epub+zip" || fileExtension === "epub") return "epub";
    return null;
  })();
  const isBinaryExtraction = isPdf || isImage || isDocx || Boolean(officeArchiveFormat);
  if (["doc", "xls", "ppt"].includes(fileExtension)
    || ["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"].includes(contentType)) {
    return Response.json({
      error: "Ce format Office ancien (.doc, .xls ou .ppt) est un conteneur binaire non extractible de façon fiable ici. Enregistrez-le en DOCX, XLSX, PPTX ou PDF ; le texte ne sera jamais inventé ni déclaré complet.",
      unsupportedFormat: fileExtension || contentType,
    }, { status: 415 });
  }
  if (!["base64", "text"].includes(sourceEncoding)) {
    return Response.json({ error: "Encodage du fichier non pris en charge." }, { status: 415 });
  }
  if (!contentType || contentType.length > 160 || /[\r\n]/.test(contentType)) {
    return Response.json({ error: "Type de fichier manquant ou invalide." }, { status: 415 });
  }
  let sourceBytes: Uint8Array;
  if (sourceEncoding === "base64") {
    if (!sourceContent || sourceContent.length > Math.ceil(MAX_SOURCE_BYTES / 3) * 4 + 8
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(sourceContent) || sourceContent.length % 4 !== 0) {
      return Response.json({ error: "Encodage PDF invalide ou fichier supérieur à 47 Mio." }, { status: 413 });
    }
    try {
      const binary = atob(sourceContent);
      sourceBytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    } catch {
      return Response.json({ error: "Fichier PDF illisible." }, { status: 400 });
    }
  } else {
    sourceBytes = new TextEncoder().encode(sourceContent);
  }
  const decodedSource = isBinaryExtraction
    ? { text: "", encoding: "binary" }
    : (() => {
        try { return decodeBersaDocumentBytes(sourceBytes, declaredContentType || contentType); }
        catch { return { text: "", encoding: "binary-unparsed" }; }
      })();
  const sourceText = decodedSource.text;
  const sourceByteLength = sourceBytes.byteLength;
  if (!sourceContent.trim() || sourceByteLength > MAX_SOURCE_BYTES) {
    return Response.json({ error: "Document vide ou supérieur à la limite de 47 Mio." }, { status: 413 });
  }

  try {
    const { data: rows, error: candidateError } = await supabaseAdmin.rpc("bersa_list_source_candidates", {
      p_dossier_id: sourceDossierId, p_limit: 5000,
    });
    if (candidateError) throw new Error(candidateError.message);
    if (!Array.isArray(rows)) throw new Error("Registre des sources indisponible.");
    const candidate = rows.find((row) => row.candidateId === candidateId);
    if (!candidate || typeof candidate.canonicalUrl !== "string") {
      return Response.json({ error: "Source absente du registre BERSA." }, { status: 404 });
    }
    const requestedUrl = new URL(candidate.canonicalUrl);
    // Keep quarantine validation consistent with the downloader: historical HTTP
    // catalogue entries may be upgraded to HTTPS, but cleartext is never accepted
    // and the original URL remains recorded in the audit metadata.
    if (requestedUrl.protocol === "http:") requestedUrl.protocol = "https:";
    const finalUrl = new URL(typeof payload.sourceUrl === "string" && payload.sourceUrl.trim() ? payload.sourceUrl : requestedUrl.toString());
    if (!isSafeBersaPublicHttpsUrl(requestedUrl.toString()) || !isSafeBersaPublicHttpsUrl(finalUrl.toString())
      || !isAllowedTrustedDocumentRedirect(requestedUrl.toString(), finalUrl.toString())) {
      return Response.json({ error: "La source ou sa redirection ne correspond pas à une adresse HTTPS publique valide." }, { status: 422 });
    }

    const nativeExtraction = isImage
      ? { text: "", characterCount: 0, paragraphCount: 0, extractionStatus: "no_text", warnings: ["Image rasterisée : extraction OCR obligatoire."] }
      : isPdf
      ? await extractBersaPdfText(sourceBytes, {
          maximumBytes: MAX_SOURCE_BYTES,
          maximumPages: 30_000,
          maximumOutputCharacters: 10_000_000,
          minimumTextCharacters: 1,
        })
      : isDocx
      ? await (async () => {
          const mammoth = await import("mammoth");
          const extractedDocx = await mammoth.extractRawText({ buffer: sourceBytes });
          const parsed = extractBersaDocumentText(extractedDocx.value, "text/plain", {
            maximumInputCharacters: MAX_SOURCE_BYTES,
            maximumOutputCharacters: 10_000_000,
            minimumTextCharacters: 1,
          });
          const warnings = extractedDocx.messages.map((message) => message.message).filter(Boolean);
          return { ...parsed, warnings: [...parsed.warnings, ...warnings.map((warning) => "DOCX : " + warning)] };
        })()
      : officeArchiveFormat
      ? await extractBersaOfficeArchiveText(sourceBytes, officeArchiveFormat)
      : isRtf
      ? extractBersaRtfText(sourceText)
      : extractBersaDocumentText(sourceText, contentType, {
          maximumInputCharacters: MAX_SOURCE_BYTES,
          maximumOutputCharacters: 10_000_000,
          minimumTextCharacters: 1,
        });
    // A PDF parser failure is not a reason to reject the source file before
    // the OCR recovery path has a chance to preserve and process it. In
    // particular, malformed-but-recognizable PDFs and scanned PDFs must first
    // enter quarantine as an original-only pending extraction.
    if (nativeExtraction.extractionStatus === "unsupported" && !isPdf && !isImage) {
      return Response.json({
        error: "Format non pris en charge ou fichier illisible. Le texte original n'a pas été altéré ; utilisez PDF, DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB, image ou un format texte.",
        extractionWarnings: nativeExtraction.warnings || [],
      }, { status: 415 });
    }
    const suppliedOcrText = typeof payload.ocrText === "string" ? payload.ocrText.trim() : "";
    const suppliedOcrWarnings = Array.isArray(payload.ocrWarnings)
      ? payload.ocrWarnings.filter((warning) => typeof warning === "string").slice(0, 50).map((warning) => warning.slice(0, 500))
      : [];
    const ocrReportsIncomplete = suppliedOcrWarnings.some((warning) =>
      /limité aux|limité au plafond|peut être incomplet|interrompu/i.test(warning));
    // Quarantine never invokes OCR. For mixed PDFs, keep only the native text layer:
    // photographs, illustrations and other raster elements are ignored. Scanned-only
    // PDFs/images are preserved as originals with extraction pending, never mislabelled as text.
    const requiresTextRecovery = isImage || (isPdf && (nativeExtraction.extractionStatus !== "extracted"
      || hasIncompleteExtractionWarnings(nativeExtraction.warnings)));
    if (requiresTextRecovery && !isWithinBersaDocumentCharacterLimit(suppliedOcrText)) {
      return Response.json({
        error: "Le texte OCR dépasse la limite de 10 000 000 caractères par document.",
        extractedCharacters: suppliedOcrText.length,
        maximumCharacters: BERSA_MAX_DOCUMENT_CHARACTERS,
      }, { status: 413 });
    }
    const pendingOcr = storeOriginalOnly && requiresTextRecovery && suppliedOcrText.length === 0 && (isPdf || isImage);
    if (!pendingOcr && !requiresTextRecovery && !String(nativeExtraction.text || "").trim()) {
      return Response.json({
        error: "Aucun texte exploitable n'a été extrait de ce fichier. L'original n'a pas été admis au corpus ; vérifiez le fichier ou fournissez une version PDF/texte lisible.",
        extractionWarnings: nativeExtraction.warnings || [],
      }, { status: 422 });
    }
    if (requiresTextRecovery && !pendingOcr && ((!isPdf && !isImage) || !suppliedOcrText.trim())) {
      return Response.json({
        error: "Le texte OCR est vide. Le fichier original reste conservé et peut être repris.",
        extractionStatus: nativeExtraction.extractionStatus,
        warnings: nativeExtraction.warnings,
        ocrRequired: isPdf || isImage,
      }, { status: 422 });
    }
    const ocrPagesScanned = requiresTextRecovery && Number.isSafeInteger(payload.ocrPagesScanned) && payload.ocrPagesScanned > 0
      ? Math.min(30_000, payload.ocrPagesScanned) : 0;
    const sourcePdfPages = isPdf && Number.isSafeInteger(nativeExtraction.pageCount)
      ? nativeExtraction.pageCount : 0;
    const reportedOcrTotalPages = Number.isSafeInteger(payload.ocrTotalPages)
      && payload.ocrTotalPages > 0 && payload.ocrTotalPages <= 30_000
      ? payload.ocrTotalPages : 0;
    // Prefer the server's independent page count. If the edge PDF parser cannot
    // expose it, use the browser PDF.js count supplied with the OCR result; when
    // both counts exist they must agree before the extraction can be complete.
    const expectedOcrPages = isPdf ? (sourcePdfPages || reportedOcrTotalPages) : (isImage ? 1 : 0);
    const pageCountMismatch = sourcePdfPages > 0 && reportedOcrTotalPages > 0
      && sourcePdfPages !== reportedOcrTotalPages;
    const ocrPartial = pendingOcr ? false : requiresTextRecovery && (payload.ocrPartial === true || ocrReportsIncomplete
      || ocrPagesScanned === 0 || expectedOcrPages === 0 || ocrPagesScanned < expectedOcrPages || pageCountMismatch);
    const extracted = pendingOcr
      ? {
          ...nativeExtraction,
          text: "OCR EN ATTENTE",
          characterCount: "OCR EN ATTENTE".length,
          paragraphCount: 0,
          extractionStatus: "insufficient_text",
          warnings: [...(nativeExtraction.warnings || []), "Aucune couche textuelle exploitable détectée. Original conservé ; aucune reconnaissance d’image n’est lancée."],
        }
      : requiresTextRecovery
        ? { ...nativeExtraction, text: suppliedOcrText, characterCount: suppliedOcrText.length, paragraphCount: suppliedOcrText.split(/\n\s*\n/).filter(Boolean).length, extractionStatus: "extracted", warnings: [
            ...(nativeExtraction.warnings || []).filter((warning) => !/OCR requis|OCR obligatoire/i.test(warning)),
            ...suppliedOcrWarnings.map((warning) => "OCR : " + warning),
            "Texte obtenu par OCR navigateur ; contrôle technique effectué séparément.",
            ...(ocrPartial ? ["OCR partiel confirmé : " + ocrPagesScanned + " page(s) traitée(s) sur " + (sourcePdfPages || "le nombre total inconnu") + ". Le document reste non éligible à l'entraînement."] : []),
          ] }
        : nativeExtraction;
    // Refuser explicitement toute extraction plafonnée : un texte tronqué ne doit
    // jamais devenir admissible à l'entraînement comme s'il était complet.
    const extractionWarnings = Array.isArray(extracted.warnings) ? extracted.warnings : [];
    const extractionIncomplete = pendingOcr || ocrPartial || hasIncompleteExtractionWarnings(extractionWarnings);
    // Une extraction plafonnée, partielle ou de faible confiance est conservée,
    // mais explicitement exclue de l'admission au corpus jusqu'à reprise.

    // Une reprise OCR doit rester rattachée au dossier et à l'identité
    // du document original. Reclasser le texte reconnu pouvait changer le
    // candidateId/dossierId, empêcher la fusion transactionnelle avec la fiche
    // en attente et laisser indéfiniment « reconnaissance à poursuivre ».
    const isPendingOcrRecovery = typeof payload.completedPendingDocumentId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.completedPendingDocumentId);
    dossierId = pendingOcr || isPendingOcrRecovery
      ? sourceDossierId
      : classifyBersaSourceDossier(extracted.title || candidate.title, extracted.text);
    if (!DOSSIERS.has(dossierId)) dossierId = "general";
    if (dossierId !== sourceDossierId) {
      const targetCandidate = {
        dossierId, title: (extracted.title || candidate.title || "Document sans titre").slice(0, 300),
        url: candidate.canonicalUrl, provider: candidate.provider || "BERSA-LM",
        excerpt: extracted.text.slice(0, 2000), publishedAt: candidate.publishedAt || undefined,
        discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
        fullTextStatus: "not_retrieved", trainingEligible: false,
      };
      await syncBersaDiscoveredSourcesWithServer(dossierId, [targetCandidate]);
      const candidateDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(dossierId + String.fromCharCode(10) + candidate.canonicalUrl));
      candidateId = [...new Uint8Array(candidateDigest)].map((value) => value.toString(16).padStart(2, "0")).join("");
    }

    const bytes = new TextEncoder().encode(extracted.text);
    // The private Storage bucket may inherit the Free-plan 50 MB global ceiling.
    // Keep headroom for provider-side metadata and never store a truncated text.
    if (bytes.byteLength > 47_000_000) {
      return Response.json({
        error: "Le texte extrait dépasse 47 Mo après encodage. Le fichier original reste téléchargeable, mais ce texte doit être traité par lots avant son admission.",
        extractedCharacters: extracted.characterCount,
        extractedBytes: bytes.byteLength,
      }, { status: 413 });
    }
    const sha256 = await sha256Hex(bytes);
    const originalSha256 = await sha256Hex(sourceBytes);
    const storagePath = `quarantine/${dossierId}/${candidateId}/${sha256}.txt`;
    const originalStoragePath = `original/${dossierId}/${candidateId}/${originalSha256}.bin`;
    // Les deux objets indépendants sont envoyés en parallèle : cela évite
    // d'attendre deux allers-retours réseau successifs vers le stockage privé.
    const [originalUpload, extractedUpload] = await Promise.all([
      supabaseAdmin.storage.from(BUCKET).upload(originalStoragePath, sourceBytes, {
        contentType, upsert: false, cacheControl: "0",
      }),
      supabaseAdmin.storage.from(BUCKET).upload(storagePath, bytes, {
        contentType: "text/plain; charset=utf-8", upsert: false, cacheControl: "0",
      }),
    ]);
    const originalUploadError = originalUpload.error;
    const uploadError = extractedUpload.error;
    const originalAlreadyStored = Boolean(originalUploadError && /already exists|duplicate/i.test(originalUploadError.message));
    const alreadyStored = Boolean(uploadError && /already exists|duplicate/i.test(uploadError.message));
    if (originalUploadError && !originalAlreadyStored) {
      if (!alreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
      throw new Error("Conservation du fichier original impossible : " + originalUploadError.message);
    }
    if (uploadError && !alreadyStored) {
      if (!originalAlreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([originalStoragePath]).catch(() => undefined);
      throw new Error("Stockage privé du texte extrait impossible : " + uploadError.message);
    }

    const metadataPath = `metadata/${dossierId}/${candidateId}/${sha256}.json`;
    const metadataRecord = {
      schema: "BERSA-LM-DOCUMENT-METADATA",
      version: 1,
      dossierId,
      candidateId,
      requestedUrl: candidate.canonicalUrl,
      finalUrl: finalUrl.toString(),
      sourceUrlKind: suppliedSourceUrl ? "declared-source" : "bersa-manual-reference",
      mediaType: contentType,
      sourceEncoding: decodedSource.encoding,
      title: (suppliedSourceTitle || extracted.title || candidate.title || suppliedSourceFileName || "Document sans titre").slice(0, 500),
      language: typeof candidate?.language === "string" ? candidate.language : "und",
      publisher: typeof candidate?.publisher === "string" ? candidate.publisher.slice(0, 240) : null,
      authors: Array.isArray(extracted.authors) ? extracted.authors.slice(0, 30) : [],
      publicationDate: extracted.publicationDate || candidate.publishedAt || null,
      doi: extracted.doi || null,
      abstract: extracted.abstract || null,
      metadataText: extracted.metadataText || null,
      format: extracted.format || (isPdf ? "pdf" : isDocx ? "docx" : isImage ? "image-original" : "unknown"),
      pageCount: Number(extracted.pageCount) || (requiresTextRecovery && ocrPagesScanned > 0 ? ocrPagesScanned : (isImage ? 1 : null)),
      wordCount: (extracted.text.match(/\S+/gu) || []).length,
      paragraphCount: Number(extracted.paragraphCount) || 0,
      extractedCharacters: extracted.characterCount,
      extractionMethod: pendingOcr ? "original-only" : requiresTextRecovery ? "text-recovery-required" : "native",
      extractionPending: pendingOcr,
      ocrPagesScanned,
      ocrPartial,
      extractionWarnings: Array.isArray(extracted.warnings) ? extracted.warnings.slice(0, 50) : [],
      sha256,
      originalSha256,
      sourceByteLength,
      acquisitionMethod,
      provider: suppliedSourceProvider || (typeof candidate.provider === "string" ? candidate.provider.slice(0, 160) : "Source non renseignée"),
      sourceExcerpt: suppliedSourceExcerpt || (typeof candidate.excerpt === "string" ? candidate.excerpt.slice(0, 4000) : ""),
      originalFileName: suppliedSourceFileName || null,
      capturedAt: new Date().toISOString(),
    };
    const metadataBytes = new TextEncoder().encode(JSON.stringify(metadataRecord));
    const { error: metadataUploadError } = await supabaseAdmin.storage.from(BUCKET).upload(metadataPath, metadataBytes, {
      contentType: "application/json",
      upsert: true,
      cacheControl: "0",
    });
    const metadataAlreadyStored = Boolean(metadataUploadError && /already exists|duplicate/i.test(metadataUploadError.message));
    if (metadataUploadError && !metadataAlreadyStored) {
      if (!alreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
      if (!originalAlreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([originalStoragePath]).catch(() => undefined);
      throw new Error("Conservation des métadonnées documentaires impossible : " + metadataUploadError.message);
    }

    const { data: stored, error: recordError } = await supabaseAdmin.rpc("bersa_record_extracted_document_v2", {
      p_dossier_id: dossierId,
      p_candidate_id: candidateId,
      p_requested_url: candidate.canonicalUrl,
      p_final_url: finalUrl.toString(),
      p_media_type: contentType,
      p_storage_path: storagePath,
      p_original_storage_path: originalStoragePath,
      p_sha256: sha256,
      p_source_byte_length: sourceByteLength,
      p_extracted_characters: extracted.characterCount,
      p_retrieved_at: new Date().toISOString(),
      p_extraction_method: pendingOcr ? "native" : requiresTextRecovery ? "ocr" : "native",
      p_ocr_pages_scanned: ocrPagesScanned,
      p_ocr_partial: ocrPartial,
    });
    if (recordError) {
      // Compensate only a newly-created object. Never delete an object that
      // existed before this request when the content hash was already stored.
      if (!alreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
      if (!originalAlreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([originalStoragePath]).catch(() => undefined);
      // Compensate the metadata sidecar too, but never remove a pre-existing
      // sidecar shared by an earlier successful admission of the same content.
      if (!metadataAlreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([metadataPath]).catch(() => undefined);
      throw new Error("Registre de quarantaine impossible : " + recordError.message);
    }

    const { data: acquisitionUpdated, error: acquisitionUpdateError } = await supabaseAdmin.rpc(
      "bersa_set_extracted_document_acquisition_method",
      { p_document_id: stored.documentId, p_acquisition_method: acquisitionMethod },
    );
    if (acquisitionUpdateError || acquisitionUpdated !== true) {
      throw new Error("Document conservé, mais son mode d’acquisition n’a pas pu être enregistré : " +
        (acquisitionUpdateError?.message || "registre introuvable"));
    }

    let completedPendingRetry = false;
    if (pendingOcr) {
      const { data: pendingUpdated, error: pendingError } = await supabaseAdmin.rpc(
        "bersa_set_extracted_document_extraction_pending",
        { p_document_id: stored.documentId, p_pending: true },
      );
      if (pendingError || pendingUpdated !== true) {
        throw new Error("Original conservé, mais la reprise OCR n’a pas pu être planifiée : " +
          (pendingError?.message || "document introuvable"));
      }
    } else if (typeof payload.completedPendingDocumentId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.completedPendingDocumentId)) {
      const { data: previousDocument } = await supabaseAdmin.rpc("bersa_get_extracted_document", {
        p_document_id: payload.completedPendingDocumentId,
      });
      const previousNeedsRecovery = previousDocument?.extractionPending === true
        || Number(previousDocument?.extractedCharacters) <= 20
        || previousDocument?.extractionIncomplete === true
        || previousDocument?.ocrPartial === true;
      if (previousDocument?.dossierId === sourceDossierId
        && previousDocument?.candidateId === String(payload.candidateId || "")
        && previousNeedsRecovery) {
        const { error: pendingClearError } = await supabaseAdmin.rpc(
          "bersa_set_extracted_document_extraction_pending",
          { p_document_id: payload.completedPendingDocumentId, p_pending: false },
        );
        if (pendingClearError) {
          throw new Error("OCR enregistré, mais l’état de reprise n’a pas pu être actualisé : " + pendingClearError.message);
        }
        completedPendingRetry = true;
      }
    }
    if (!pendingOcr && ocrPartial) {
      // Une première OCR partielle déclenche une reprise automatique. Si cette
      // reprise échoue encore, on arrête la boucle automatique : le document
      // reste visible et l’opérateur peut relancer manuellement depuis l’aperçu.
      const { data: retryStateUpdated, error: retryStateError } = await supabaseAdmin.rpc(
        "bersa_set_extracted_document_extraction_pending",
        { p_document_id: stored.documentId, p_pending: !completedPendingRetry },
      );
      if (retryStateError || retryStateUpdated !== true) {
        throw new Error("OCR conservé, mais son état de reprise n’a pas pu être enregistré : " +
          (retryStateError?.message || "document introuvable"));
      }
    }
    const { data: completenessSaved, error: completenessError } = await supabaseAdmin.rpc(
      "bersa_set_extracted_document_extraction_incomplete",
      { p_document_id: stored.documentId, p_incomplete: extractionIncomplete },
    );
    if (completenessError || completenessSaved !== true) {
      throw new Error("État de complétude de l'extraction non enregistré : "
        + (completenessError?.message || "document introuvable"));
    }

    // Validation technique indépendante de la longueur extraite et du statut OCR.
    // L'original est contrôlé lorsqu'il existe ; l'empreinte du texte stocké reste obligatoire.
    let trainingEligible = false;
    try {
      const { data: storedExtracted, error: extractedError } = await supabaseAdmin.storage
        .from(BUCKET).download(storagePath);
      if (!extractedError && storedExtracted) {
        const storedExtractedBytes = new Uint8Array(await storedExtracted.arrayBuffer());
        const storedText = new TextDecoder().decode(storedExtractedBytes);
        const extractedMatches = await sha256Hex(storedExtractedBytes) === sha256
          && storedText.length === extracted.characterCount
          && storedText.trim().length >= 200
          && storedText.trim().toUpperCase() !== "OCR EN ATTENTE"
          && payload.extractionPending !== true
          && !extractionIncomplete;
        let originalMatches = true;
        if (originalStoragePath) {
          const { data: storedOriginal, error: originalReadError } = await supabaseAdmin.storage
            .from(BUCKET).download(originalStoragePath);
          if (originalReadError || !storedOriginal) originalMatches = false;
          else {
            const storedOriginalBytes = new Uint8Array(await storedOriginal.arrayBuffer());
            originalMatches = await sha256Hex(storedOriginalBytes) === originalSha256
              && storedOriginalBytes.byteLength === sourceByteLength;
          }
        }
        if (extractedMatches && originalMatches) {
          const { data: validated, error: validationError } = await supabaseAdmin.rpc("bersa_mark_extracted_document_validated", {
            p_document_id: stored.documentId,
          });
          trainingEligible = !validationError && validated?.trainingEligible === true;
        }
      }
    } catch {
      // Le document reste conservé ; l'opérateur peut relancer le contrôle.
    }

    let responseDocument = stored;
    if (completedPendingRetry && typeof payload.completedPendingDocumentId === "string") {
      const { data: merged, error: mergeError } = await supabaseAdmin.rpc(
        "bersa_merge_recovered_quarantine_document",
        {
          p_pending_document_id: payload.completedPendingDocumentId,
          p_replacement_document_id: stored.documentId,
        },
      );
      if (mergeError || merged?.merged !== true || merged?.documentId !== payload.completedPendingDocumentId) {
        throw new Error("Le texte OCR est conservé, mais la fiche initiale n’a pas pu être actualisée : "
          + (mergeError?.message || "liaison de reprise non confirmée"));
      }
      const { data: refreshedDocument, error: refreshedDocumentError } = await supabaseAdmin.rpc(
        "bersa_get_extracted_document",
        { p_document_id: payload.completedPendingDocumentId },
      );
      if (refreshedDocumentError || !refreshedDocument) {
        throw new Error("Le document OCR a été fusionné, mais sa fiche actualisée ne peut pas être relue.");
      }
      responseDocument = refreshedDocument;
    }

    return Response.json({
      status: trainingEligible ? "validated" : "quarantined",
      document: responseDocument,
      title: extracted.title ?? candidate.title,
      authors: extracted.authors,
      characterCount: extracted.characterCount,
      pageCount: Number(extracted.pageCount) || (requiresTextRecovery && ocrPagesScanned > 0 ? ocrPagesScanned : (isImage ? 1 : null)),
      wordCount: (extracted.text.match(/\S+/gu) || []).length,
      paragraphCount: extracted.paragraphCount,
      trainingEligible,
      extractionPending: pendingOcr,
      trainingStarted: false,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quarantaine du document impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

async function handleValidateDocument(request: Request): Promise<Response> {
  const access = await authorize(request);
  if (access.response) return access.response;
  let payload: { documentId?: string } = {};
  try { payload = await request.json() as { documentId?: string }; } catch {
    return Response.json({ error: "Requête de validation invalide." }, { status: 400 });
  }
  const documentId = String(payload.documentId || "");
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) {
    return Response.json({ error: "Identifiant de document invalide." }, { status: 400 });
  }
  const checkUrl = new URL(request.url);
  checkUrl.search = "?documentId=" + encodeURIComponent(documentId);
  const checked = await handleOperatorCheck(new Request(checkUrl, {
    headers: { authorization: request.headers.get("authorization") || "" },
  }));
  const integrity = await checked.json() as {
    integrityVerified?: boolean; originalIntegrityVerified?: boolean; extractionComplete?: boolean;
    extractionWarnings?: string[]; document?: unknown; error?: string;
  };
  if (!checked.ok || integrity.integrityVerified !== true) {
    return Response.json({ error: integrity.error || "Le contrôle du texte conservé n'a pas réussi." }, { status: checked.status || 409 });
  }
  if (integrity.extractionComplete !== true || hasIncompleteExtractionWarnings(integrity.extractionWarnings)) {
    return Response.json({
      error: "Extraction incomplète ou plafonnée : le document reste en quarantaine jusqu'à la reconnaissance intégrale du texte.",
      extractionWarnings: integrity.extractionWarnings || [],
    }, { status: 409 });
  }
  const checkedDocument = integrity.document as {
    dossierId?: string; candidateId?: string; extractedCharacters?: number; ocrPartial?: boolean;
    extractionPending?: boolean; finalUrl?: string; trainingEligible?: boolean;
  } | undefined;
  if (!checkedDocument || typeof (integrity as { content?: string }).content !== "string") {
    return Response.json({ error: "Le contenu extrait n’est pas disponible. Le fichier original reste conservé." }, { status: 409 });
  }
  if (!checkedDocument.dossierId || !checkedDocument.candidateId) {
    return Response.json({ error: "Métadonnées de provenance manquantes : validation suspendue." }, { status: 409 });
  }
  const extractedText = (integrity as { content: string }).content;
  const hasUsableTrainingText = extractedText.trim().length >= 200
    && extractedText.trim().toUpperCase() !== "OCR EN ATTENTE"
    && checkedDocument.extractionPending !== true;
  if (!hasUsableTrainingText) {
    return Response.json({
      status: "quarantined",
      document: integrity.document,
      integrityVerified: true,
      originalIntegrityVerified: integrity.originalIntegrityVerified === true,
      trainingEligible: false,
      error: "Texte trop court : au moins 200 caractères exploitables sont requis pour l’intégration au corpus.",
      trainingStarted: false,
    }, { status: 409, headers: { "cache-control": "no-store" } });
  }
  const { data: marked, error: markError } = await supabaseAdmin.rpc("bersa_mark_extracted_document_validated", {
    p_document_id: documentId,
  });
  if (markError) return Response.json({ error: markError.message }, { status: 409 });
  const trainingEligible = marked?.trainingEligible === true;
  if (!trainingEligible) {
    return Response.json({
      status: "quarantined", document: integrity.document, integrityVerified: true,
      originalIntegrityVerified: integrity.originalIntegrityVerified === true,
      trainingEligible: false,
      error: "Le registre n’a pas confirmé l’admissibilité technique du document.",
      trainingStarted: false,
    }, { status: 409, headers: { "cache-control": "no-store" } });
  }
  return Response.json({
    status: "validated",
    document: integrity.document,
    integrityVerified: true,
    originalIntegrityVerified: integrity.originalIntegrityVerified === true,
    trainingEligible: true,
    trainingStarted: false,
  }, { headers: { "cache-control": "no-store" } });
}


async function handleDeleteDocument(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  let payload = {};
  try { payload = await request.json(); } catch {
    return Response.json({ error: "Requête de suppression invalide." }, { status: 400 });
  }
  const documentId = String(payload.documentId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) {
    return Response.json({ error: "Identifiant de document invalide." }, { status: 400 });
  }
  try {
    const { data: document, error } = await supabaseAdmin.rpc("bersa_get_extracted_document", {
      p_document_id: documentId,
    });
    if (error) throw new Error(error.message);
    if (!document || document.extractionStatus !== "quarantined" || document.storageBucket !== BUCKET
      || !DOSSIERS.has(document.dossierId) || !/^[a-f0-9]{64}$/.test(String(document.candidateId || ""))
      || !/^[a-f0-9]{64}$/.test(String(document.sha256 || ""))) {
      return Response.json({ error: "Document introuvable ou métadonnées de quarantaine incohérentes." }, { status: 404 });
    }
    const extractedPath = String(document.storagePath || "");
    const originalPath = String(document.originalStoragePath || "");
    const expectedExtracted = "quarantine/" + document.dossierId + "/" + document.candidateId + "/" + document.sha256 + ".txt";
    const originalParts = originalPath ? originalPath.split("/") : [];
    if (extractedPath !== expectedExtracted || (originalPath && (originalParts.length !== 4
      || originalParts[0] !== "original" || originalParts[1] !== document.dossierId
      || originalParts[2] !== document.candidateId || !/^[a-f0-9]{64}\.bin$/.test(originalParts[3])))) {
      return Response.json({ error: "Chemins de stockage non conformes : suppression suspendue pour protéger les autres fichiers." }, { status: 409 });
    }
    // A durable JSONL batch is immutable. A deletion therefore publishes a
    // manifest tombstone before removing quarantine files, so future training
    // excludes this document even if its earlier import had lost its status update.
    const removedFromTrainingCorpus = await markBersaCorpusRecordsRemoved(
      getBersaServerSupabaseArtifactStore(),
      { prefix: "corpora", corpusId: "bersa-general-20261216" },
      ["quarantine-" + documentId],
    );
    // Une suppression définitive doit aussi retirer chaque copie de l'index
    // documentaire. On inventorie d'abord les index et on échoue sans toucher
    // à la fiche si l'inventaire est incomplet.
    const corpusCollections = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: page, error: collectionListError } = await supabaseAdmin.storage
        .from(BUCKET).list("corpora", { limit: 1000, offset });
      if (collectionListError) throw new Error("Vérification des corpus indexés impossible : " + collectionListError.message);
      corpusCollections.push(...(page ?? []));
      if (!page || page.length < 1000) break;
    }
    const indexedPaths: string[] = [];
    for (const collection of corpusCollections) {
      if (!collection?.name || collection.id !== null) continue;
      const indexPath = "corpora/" + collection.name + "/index/" + document.dossierId;
      const { data: indexedFiles, error: indexListError } = await supabaseAdmin.storage
        .from(BUCKET).list(indexPath, { search: documentId, limit: 100 });
      if (indexListError) throw new Error("Vérification de l’index documentaire impossible : " + indexListError.message);
      for (const item of indexedFiles ?? []) {
        if (item.name === documentId + ".json") indexedPaths.push(indexPath + "/" + item.name);
      }
    }
    const [otherExtracted, otherOriginal, otherMetadata] = await Promise.all([
      supabaseAdmin.from("bersa_ai_extracted_documents").select("document_id")
        .eq("storage_path", extractedPath).neq("document_id", documentId).limit(1),
      originalPath
        ? supabaseAdmin.from("bersa_ai_extracted_documents").select("document_id")
            .eq("original_storage_path", originalPath).neq("document_id", documentId).limit(1)
        : Promise.resolve({ data: [], error: null }),
      supabaseAdmin.from("bersa_ai_extracted_documents").select("document_id")
        .eq("candidate_id", document.candidateId).eq("sha256", document.sha256)
        .neq("document_id", documentId).limit(1),
    ]);
    for (const result of [otherExtracted, otherOriginal, otherMetadata]) {
      if (result.error) throw new Error("Vérification des fichiers partagés impossible : " + result.error.message);
    }
    const paths = [...indexedPaths];
    if (!otherExtracted.data?.length) paths.push(extractedPath);
    if (originalPath && !otherOriginal.data?.length) paths.push(originalPath);
    if (!otherMetadata.data?.length) paths.push("metadata/" + document.dossierId + "/" + document.candidateId + "/" + document.sha256 + ".json");
    // Nettoyer les objets avant le registre : en cas d'échec, la fiche reste
    // visible et l'opérateur peut relancer la suppression. Les chemins partagés
    // ne sont jamais supprimés.
    if (paths.length) {
      const { error: storageError } = await supabaseAdmin.storage.from(BUCKET).remove(paths);
      if (storageError) throw new Error("Suppression du stockage incomplète : " + storageError.message);
    }
    const { data: deleteResult, error: deleteError } = await supabaseAdmin.rpc("bersa_delete_quarantined_document", {
      p_document_id: documentId,
      p_dossier_id: document.dossierId,
      p_candidate_id: document.candidateId,
    });
    if (deleteError) throw new Error("Fichiers supprimés, mais suppression du registre impossible : " + deleteError.message);
    if (!deleteResult || deleteResult.deleted !== true) {
      return Response.json({ error: "Les fichiers ont été nettoyés, mais la fiche n’est plus disponible dans le registre." }, { status: 404 });
    }
    return Response.json({
      status: "deleted",
      documentId,
      storageCleaned: true,
      removedIndexFiles: indexedPaths.length,
      removedFromTrainingCorpus: removedFromTrainingCorpus > 0,
      candidateMetadataDeleted: deleteResult.candidateDeleted === true,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Suppression du document impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

export async function handleBersaCorpusDocumentQuarantine(request: Request): Promise<Response> {
  if (request.method === "GET" || request.method === "HEAD") return handleOperatorCheck(request);
  if (request.method === "DELETE") return handleDeleteDocument(request);
  if (request.method === "POST" && new URL(request.url).searchParams.get("action") === "validate") return handleValidateDocument(request);
  return handleQuarantine(request);
}

export const Route = createFileRoute("/api/bersa-corpus-document-quarantine")({
  server: { handlers: {
    GET: async ({ request }) => handleOperatorCheck(request),
    POST: async ({ request }) => new URL(request.url).searchParams.get("action") === "validate" ? handleValidateDocument(request) : handleQuarantine(request),
    DELETE: async ({ request }) => handleDeleteDocument(request),
  } },
});
