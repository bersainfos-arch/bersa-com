// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { extractBersaDocumentText } from "../../../bersa-ai/model/dossier-document-extraction";
import { classifyBersaSourceDossier } from "../../../bersa-ai/model/dossier-source-discovery";
import { syncBersaDiscoveredSourcesWithServer } from "../../../bersa-ai/model/source-candidate-discovery.server";
import { extractBersaPdfText } from "../../../bersa-ai/model/dossier-pdf-extraction";
import { isAllowedTrustedDocumentRedirect, isSafeBersaPublicHttpsUrl } from "../../../bersa-ai/model/document-source-url";

const BUCKET = "bersa-lm-storage";
const MAX_BODY_BYTES = 14 * 1024 * 1024;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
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
      if (!document || typeof document.storagePath !== "string" || document.trainingEligible !== false) {
        return Response.json({ error: "Document de quarantaine introuvable ou non conforme." }, { status: 404 });
      }
      if (url.searchParams.get("original") === "1") {
        const originalPathParts = typeof document.originalStoragePath === "string" ? document.originalStoragePath.split("/") : [];
        if (originalPathParts.length !== 4 || originalPathParts[0] !== "original" || originalPathParts[1] !== document.dossierId || originalPathParts[2] !== document.candidateId || !/^[a-f0-9]{64}\.bin$/.test(originalPathParts[3])) {
          return Response.json({ error: "Le fichier original n’est pas disponible pour cet ancien enregistrement." }, { status: 404 });
        }
        const { data: original, error: originalError } = await supabaseAdmin.storage.from(BUCKET).download(document.originalStoragePath);
        if (originalError || !original) throw new Error("Téléchargement du fichier original privé impossible.");
        const extension = document.mediaType === "application/pdf" ? "pdf"
          : document.mediaType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? "docx"
          : document.mediaType === "text/plain" ? "txt"
          : document.mediaType.includes("xml") ? "xml" : document.mediaType === "image/png" ? "png" : document.mediaType === "image/jpeg" ? "jpg" : "html";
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
      if (content.length > 1_000_000) throw new Error("Le document dépasse la limite de consultation.");
      return Response.json({ document, content, trainingEligible: false }, {
        headers: { "cache-control": "no-store" },
      });
    }
    if (!DOSSIERS.has(dossierId)) {
      return Response.json({ error: "Précisez un dossier BERSA valide." }, { status: 400 });
    }
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || "50")));
    const { data, error } = await supabaseAdmin.rpc("bersa_list_extracted_documents", {
      p_dossier_id: dossierId, p_limit: limit,
    });
    if (error) throw new Error(error.message);
    return Response.json({ dossierId, documents: Array.isArray(data) ? data : [], trainingEligible: false }, {
      headers: { "cache-control": "no-store" },
    });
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
  } else if (current.count >= 3) {
    return Response.json({ error: "Limite de traitement atteinte. Réessayez dans une minute." }, { status: 429 });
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
      return Response.json({ error: "Document trop volumineux : maximum 10 Mio." }, { status: 413 });
    }
    return Response.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const sourceDossierId = typeof payload.dossierId === "string" ? payload.dossierId : "";
  let dossierId = sourceDossierId;
  let candidateId = typeof payload.candidateId === "string" ? payload.candidateId : "";
  const sourceContent = typeof payload.sourceContent === "string" ? payload.sourceContent : "";
  const sourceEncoding = payload.sourceEncoding === "base64" ? "base64" : "text";
  const contentType = typeof payload.contentType === "string" ? payload.contentType.toLowerCase().split(";")[0].trim() : "";
  if (!DOSSIERS.has(sourceDossierId) || !/^[a-f0-9]{64}$/.test(candidateId)) {
    return Response.json({ error: "Dossier ou identifiant de source invalide." }, { status: 400 });
  }
  const isPdf = contentType === "application/pdf";
  const isImage = contentType === "image/png" || contentType === "image/jpeg";
  const isDocx = contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (!["base64", "text"].includes(sourceEncoding)) {
    return Response.json({ error: "Encodage du fichier non pris en charge." }, { status: 415 });
  }
  if (!isPdf && !isImage && !isDocx && !["text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain", "text/csv", "text/markdown", "text/tab-separated-values"].includes(contentType)) {
    return Response.json({ error: "Formats acceptés : PDF à texte natif, Word DOCX, HTML, XML scientifique, texte brut et images PNG/JPEG." }, { status: 415 });
  }
  let sourceBytes: Uint8Array;
  if (sourceEncoding === "base64") {
    if (!sourceContent || sourceContent.length > Math.ceil(MAX_SOURCE_BYTES / 3) * 4 + 8
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(sourceContent) || sourceContent.length % 4 !== 0) {
      return Response.json({ error: "Encodage PDF invalide ou fichier supérieur à 10 Mio." }, { status: 413 });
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
  const sourceText = isPdf ? "" : new TextDecoder("utf-8", { fatal: false }).decode(sourceBytes);
  const sourceByteLength = sourceBytes.byteLength;
  if (!sourceContent.trim() || sourceByteLength > MAX_SOURCE_BYTES) {
    return Response.json({ error: "Document vide ou supérieur à la limite de 10 Mio." }, { status: 413 });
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
      return Response.json({ error: "L’URL finale ne correspond pas à un domaine HTTPS d’éditeur autorisé par BERSA." }, { status: 422 });
    }

    const nativeExtraction = isImage
      ? { text: "", characterCount: 0, paragraphCount: 0, extractionStatus: "no_text", warnings: ["Image rasterisée : extraction OCR obligatoire."] }
      : isPdf
      ? await extractBersaPdfText(sourceBytes, {
          maximumBytes: MAX_SOURCE_BYTES,
          maximumPages: 12,
          maximumOutputCharacters: 1_000_000,
          minimumTextCharacters: 200,
        })
      : isDocx
      ? await (async () => {
          const mammoth = await import("mammoth");
          const extractedDocx = await mammoth.extractRawText({ arrayBuffer: sourceBytes.slice().buffer as ArrayBuffer });
          const parsed = extractBersaDocumentText(extractedDocx.value, "text/plain", {
            maximumInputCharacters: MAX_SOURCE_BYTES,
            maximumOutputCharacters: 500_000,
            minimumTextCharacters: 200,
          });
          const warnings = extractedDocx.messages.map((message) => message.message).filter(Boolean);
          return { ...parsed, warnings: [...parsed.warnings, ...warnings.map((warning) => "DOCX : " + warning)] };
        })()
      : extractBersaDocumentText(sourceText, contentType, {
          maximumInputCharacters: MAX_SOURCE_BYTES,
          maximumOutputCharacters: 1_000_000,
          minimumTextCharacters: isPdf || isDocx ? 200 : 1,
        });
    const suppliedOcrText = typeof payload.ocrText === "string" ? payload.ocrText.trim().slice(0, 1_000_000) : "";
    const useOcr = isImage || ((isPdf || isDocx) && (nativeExtraction.extractionStatus !== "extracted" || nativeExtraction.characterCount < 200));
    if (useOcr && isDocx) {
      return Response.json({
        error: "Le fichier Word ne contient pas assez de texte exploitable. Vérifiez le document ou exportez-le en PDF avec texte sélectionnable.",
        extractionStatus: nativeExtraction.extractionStatus,
        warnings: nativeExtraction.warnings,
        ocrRequired: false,
      }, { status: 422 });
    }
    if (useOcr && ((!isPdf && !isImage) || suppliedOcrText.length < 20)) {
      return Response.json({
        error: "Aucun texte natif détecté. Pour ce PDF scanné, lancez l’OCR intégré avant l’admission.",
        extractionStatus: nativeExtraction.extractionStatus,
        warnings: nativeExtraction.warnings,
        ocrRequired: isPdf || isImage,
      }, { status: 422 });
    }
    const extracted = useOcr
      ? { ...nativeExtraction, text: suppliedOcrText, characterCount: suppliedOcrText.length, paragraphCount: suppliedOcrText.split(/\n\s*\n/).filter(Boolean).length, extractionStatus: "extracted", warnings: [...(nativeExtraction.warnings || []), "Texte obtenu par OCR navigateur ; contrôle humain obligatoire."] }
      : nativeExtraction;
    const ocrPagesScanned = useOcr && Number.isSafeInteger(payload.ocrPagesScanned) ? Math.max(1, Math.min(500, payload.ocrPagesScanned)) : 0;
    const ocrPartial = useOcr && payload.ocrPartial === true;

    // Classer après récupération et extraction du document réel.
    dossierId = classifyBersaSourceDossier(extracted.title || candidate.title, extracted.text);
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
      p_extraction_method: useOcr ? "ocr" : "native",
      p_ocr_pages_scanned: ocrPagesScanned,
      p_ocr_partial: ocrPartial,
    });
    if (recordError) {
      // Compensate only a newly-created object. Never delete an object that
      // existed before this request when the content hash was already stored.
      if (!alreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
      if (!originalAlreadyStored) await supabaseAdmin.storage.from(BUCKET).remove([originalStoragePath]).catch(() => undefined);
      throw new Error("Registre de quarantaine impossible : " + recordError.message);
    }

    return Response.json({
      status: "quarantined",
      document: stored,
      title: extracted.title ?? candidate.title,
      authors: extracted.authors,
      characterCount: extracted.characterCount,
      paragraphCount: extracted.paragraphCount,
      trainingEligible: false,
      trainingStarted: false,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Quarantaine du document impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

export async function handleBersaCorpusDocumentQuarantine(request: Request): Promise<Response> {
  if (request.method === "GET" || request.method === "HEAD") return handleOperatorCheck(request);
  return handleQuarantine(request);
}

export const Route = createFileRoute("/api/bersa-corpus-document-quarantine")({
  server: { handlers: {
    GET: async ({ request }) => handleOperatorCheck(request),
    POST: async ({ request }) => handleQuarantine(request),
  } },
});
