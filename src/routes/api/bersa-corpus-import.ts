// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { BERSA_MAX_DOCUMENT_CHARACTERS, BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS, isWithinBersaDocumentCharacterLimit } from "../../../bersa-ai/model/document-limits";

// Aggregate request limits are transport safeguards; the 10M character limit applies independently to each document.
const MAX_BODY_BYTES = 80 * 1024 * 1024;
const MAX_JSONL_CHARACTERS = 40_000_000;
const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
const requests = new Map<string, { count: number; resetAt: number }>();

type ImportPayload = { dossierId?: unknown; corpusId?: unknown; jsonl?: unknown };

function operatorIds(environment: Record<string, unknown>): Set<string> {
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

function allowImport(userId: string): boolean {
  const now = Date.now();
  const current = requests.get(userId);
  if (!current || current.resetAt <= now) {
    if (requests.size > 2_000) {
      for (const [key, value] of requests) if (value.resetAt <= now) requests.delete(key);
    }
    requests.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (current.count >= 20) return false;
  current.count += 1;
  return true;
}

async function readBoundedBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get("content-length") ?? 0);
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

async function* jsonlChunks(value: string): AsyncGenerator<string> {
  const chunkSize = 64 * 1024;
  for (let offset = 0; offset < value.length; offset += chunkSize) {
    yield value.slice(offset, offset + chunkSize);
  }
}

async function handleOperatorCheck(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ authorized: false }, { status: 403, headers: { "cache-control": "no-store" } });
  }
  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    const status = authentication.reason === "unavailable" ? 503 : 401;
    return Response.json({ authorized: false }, { status, headers: { "cache-control": "no-store" } });
  }
  const configuredOperatorCount = operatorIds(environment).size;
  const authorized = operatorIds(environment).has(authentication.identity.userId);
  return Response.json({
    authorized,
    operatorListConfigured: configuredOperatorCount > 0,
    identityMatched: authorized,
    reason: authorized ? "authorized" : configuredOperatorCount === 0 ? "operator_list_missing" : "identity_not_listed",
  }, {
    status: authorized ? 200 : 403,
    headers: { "cache-control": "no-store" },
  });
}


function canonicalAdmissionUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("URL source HTTPS invalide.");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  url.hostname = url.hostname.toLowerCase();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  url.searchParams.sort();
  return url.toString();
}

/** Require each JSONL record to be an exact copy of its private quarantined source. */
async function verifyQuarantinedJsonl(dossierId: string, jsonl: string): Promise<{
  verified: number;
  rejected: Array<{ documentId: string; reason: string }>;
  sanitizedJsonl: string;
}> {
  const rows = jsonl.split(/\r?\n/).filter((line) => line.trim());
  const seenDocuments = new Set<string>();
  const sanitizedRecords: Record<string, unknown>[] = [];
  const rejected: Array<{ documentId: string; reason: string }> = [];
  for (let offset = 0; offset < rows.length; offset += 8) {
    const results = await Promise.all(rows.slice(offset, offset + 8).map(async (line) => {
      let documentId = "";
      try {
        const parsed: unknown = JSON.parse(line);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("JSONL invalide.");
        const record = parsed as Record<string, unknown>;
        documentId = typeof record.quarantineDocumentId === "string" ? record.quarantineDocumentId : "";
        const candidateId = typeof record.candidateId === "string" ? record.candidateId : "";
        if (!/^[0-9a-f-]{36}$/i.test(documentId) || !/^[a-f0-9]{64}$/.test(candidateId)) {
          throw new Error("Identifiants de document ou de candidat invalides.");
        }
        if (seenDocuments.has(documentId)) throw new Error("Document déjà présent dans cette demande.");
        seenDocuments.add(documentId);
        const { data: document, error } = await supabaseAdmin.rpc("bersa_get_extracted_document", { p_document_id: documentId });
        if (error) throw new Error("Vérification du document privé impossible : " + error.message);
        if (!document || document.dossierId !== dossierId || document.candidateId !== candidateId
          || document.storageBucket !== "bersa-lm-storage" || typeof document.storagePath !== "string"
          || !document.storagePath.startsWith("quarantine/" + dossierId + "/" + candidateId + "/")
          || document.trainingEligible !== true || document.extractionStatus !== "quarantined"
          || typeof document.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(document.sha256)) {
          throw new Error("Document absent, non conforme ou non éligible dans la quarantaine de ce dossier.");
        }
        const { data: file, error: downloadError } = await supabaseAdmin.storage.from("bersa-lm-storage").download(document.storagePath);
        if (downloadError || !file) throw new Error("Fichier privé lié à la source introuvable.");
        const sourceText = await file.text();
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sourceText));
        const actualSha256 = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
        if (actualSha256 !== document.sha256 || record.text !== sourceText
          || sourceText.trim().length < 200 || !isWithinBersaDocumentCharacterLimit(sourceText)) {
          throw new Error("Texte extrait différent de l'original vérifié, trop court ou supérieur à " + BERSA_MAX_DOCUMENT_CHARACTERS.toLocaleString("fr-FR") + " caractères.");
        }
        if (typeof record.sourceUrl !== "string"
          || canonicalAdmissionUrl(record.sourceUrl) !== canonicalAdmissionUrl(document.requestedUrl)) {
          throw new Error("URL de provenance différente de celle enregistrée en quarantaine.");
        }
        if (record.includeInTraining === false) throw new Error("Document explicitement exclu du corpus.");
        const attribution = typeof record.attribution === "string" && record.attribution.trim()
          ? record.attribution.trim().slice(0, 1000)
          : (typeof record.title === "string" && record.title.trim()
            ? record.title.trim().slice(0, 500) + " — " + document.requestedUrl
            : document.requestedUrl);
        return {
          ok: true as const,
          record: {
            ...record,
            dossierId,
            candidateId,
            quarantineDocumentId: documentId,
            sourceUrl: document.requestedUrl,
            text: sourceText,
            authorization: "unknown",
            attribution,
            includeInTraining: true,
          },
        };
      } catch (error) {
        return {
          ok: false as const,
          documentId: documentId || "unknown",
          reason: (error instanceof Error ? error.message : "Vérification impossible.").slice(0, 300),
        };
      }
    }));
    for (const result of results) {
      if (result.ok) sanitizedRecords.push(result.record);
      else rejected.push({ documentId: result.documentId, reason: result.reason });
    }
  }
  return {
    verified: sanitizedRecords.length,
    rejected,
    sanitizedJsonl: sanitizedRecords.map((record) => JSON.stringify(record)).join("\n"),
  };
}

async function handleImport(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "Méthode non autorisée." }, { status: 405, headers: { Allow: "POST" } });
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: "Origine de requête non autorisée." }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Le format attendu est application/json." }, { status: 415 });
  }

  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    const status = authentication.reason === "unavailable" ? 503 : 401;
    return Response.json(
      { error: status === 401 ? "Connectez-vous pour importer un corpus." : "La vérification de session est indisponible." },
      { status, headers: { "cache-control": "no-store" } },
    );
  }
  if (!operatorIds(environment).has(authentication.identity.userId)) {
    return Response.json({ error: "Compte non autorisé à administrer le corpus BERSA." }, { status: 403 });
  }
  if (!allowImport(authentication.identity.userId)) {
    return Response.json({ error: "Limite d'import atteinte. Réessayez dans une minute." }, { status: 429 });
  }

  let payload: ImportPayload;
  try {
    payload = JSON.parse(await readBoundedBody(request)) as ImportPayload;
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return Response.json({ error: "Fichier trop volumineux : maximum 20 Mio par import." }, { status: 413 });
    }
    return Response.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const dossierId = typeof payload.dossierId === "string" ? payload.dossierId : "";
  const corpusId = typeof payload.corpusId === "string" ? payload.corpusId.trim() : "";
  const jsonl = typeof payload.jsonl === "string" ? payload.jsonl : "";
  if (!DOSSIERS.has(dossierId)) {
    return Response.json({ error: "Dossier BERSA inconnu." }, { status: 400 });
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(corpusId)) {
    return Response.json({ error: "Identifiant de corpus invalide (3 à 80 caractères sûrs)." }, { status: 400 });
  }
  if (!jsonl.trim() || jsonl.length > MAX_JSONL_CHARACTERS) {
    return Response.json({ error: "Le fichier JSONL est vide ou dépasse la limite de transport de 40 millions de caractères." }, { status: 413 });
  }

  try {
    const verification = await verifyQuarantinedJsonl(dossierId, jsonl);
    if (verification.verified === 0) {
      return Response.json({
        status: "no-document-admitted",
        corpusId, dossierId,
        verifiedQuarantineDocuments: 0,
        verificationRejectedDocuments: verification.rejected,
        trainingStarted: false,
      }, { status: 422, headers: { "cache-control": "no-store" } });
    }
    const { ingestBersaDossierJsonlToDedicatedStore } = await import("../../../bersa-ai/model/dossier-jsonl-ingestion.server");
    const report = await ingestBersaDossierJsonlToDedicatedStore(
      dossierId,
      jsonlChunks(verification.sanitizedJsonl),
      {
        storage: { prefix: "corpora", corpusId },
        recordsPerBatch: 25,
        maxLineCharacters: BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS,
        maxTotalRecords: Number.MAX_SAFE_INTEGER,
        maximumCharactersPerRecord: BERSA_MAX_DOCUMENT_CHARACTERS,
        requireSourceUrl: true,
        appendOnly: true,
      },
    );
    return Response.json({
      status: "import-reviewed-records",
      corpusId,
      dossierId,
      importedBatches: report.importedBatches,
      documentIndex: report.documentIndex,
      newlyAcceptedRecords: report.newlyAcceptedRecords,
      newlyRejectedRecords: report.newlyRejectedRecords,
      preparationDuplicates: report.preparationDuplicates,
      rejectionReasons: report.rejectionReasons,
      totalAcceptedRecords: Math.max(0, report.manifest.acceptedRecords - (report.manifest.removedRecordIds?.length || 0)),
      totalRejectedRecords: report.manifest.rejectedRecords,
      persistentStore: "Supabase private Storage",
      verifiedQuarantineDocuments: verification.verified,
      verificationRejectedDocuments: verification.rejected,
      trainingStarted: false,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur d'import BERSA.";
    return Response.json({ error: message.slice(0, 500) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

export const Route = createFileRoute("/api/bersa-corpus-import")({
  server: { handlers: {
    GET: async ({ request }) => handleOperatorCheck(request),
    POST: async ({ request }) => handleImport(request),
  } },
});
