// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getServerBersaSourceRightsReviewRegistry } from "../../../bersa-ai/model/source-rights-review-registry.server";

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
const requests = new Map<string, { count: number; resetAt: number }>();

function operatorIds(environment) {
  const raw = environment["BERSA_TRAINING_OPERATOR_USER_IDS"];
  return typeof raw === "string"
    ? new Set(raw.split(",").map((value) => value.trim()).filter(Boolean))
    : new Set();
}

function checkOrigin(request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function authorize(request) {
  if (!checkOrigin(request)) {
    return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  }
  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    const status = authentication.reason === "unavailable" ? 503 : 401;
    return { response: Response.json({ error: status === 401 ? "Session non valide." : "Authentification indisponible." }, { status }) };
  }
  if (!operatorIds(environment).has(authentication.identity.userId)) {
    return { response: Response.json({ error: "Compte non autorisé à examiner les sources BERSA." }, { status: 403 }) };
  }
  return { identity: authentication.identity };
}

async function readBoundedReviewBody(request) {
  const maximumBytes = 16 * 1024;
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error("BODY_TOO_LARGE");
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function allowReview(userId) {
  const now = Date.now();
  const current = requests.get(userId);
  if (!current || current.resetAt <= now) {
    if (requests.size > 2_000) {
      for (const [key, value] of requests) if (value.resetAt <= now) requests.delete(key);
    }
    requests.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (current.count >= 12) return false;
  current.count += 1;
  return true;
}

async function handleList(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const dossierId = url.searchParams.get("dossierId") || "";
  const limit = Number(url.searchParams.get("limit") || "100");
  if (!DOSSIERS.has(dossierId) || !Number.isInteger(limit) || limit < 1 || limit > 200) {
    return Response.json({ error: "Dossier ou limite invalide." }, { status: 400 });
  }
  try {
    const { data, error } = await supabaseAdmin.rpc("bersa_list_source_candidates", {
      p_dossier_id: dossierId,
      p_limit: limit,
    });
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("Registre des sources : réponse invalide.");
    const registry = getServerBersaSourceRightsReviewRegistry();
    const candidates = [];
    for (let offset = 0; offset < data.length; offset += 8) {
      const window = data.slice(offset, offset + 8);
      const reviewed = await Promise.all(window.map(async (candidate) => {
        const latestReview = await registry.getLatest(dossierId, candidate.candidateId);
        return { ...candidate, latestReview };
      }));
      candidates.push(...reviewed);
    }
    return Response.json({ dossierId, candidates }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lecture du registre impossible.";
    return Response.json({ error: message.slice(0, 400) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

async function handleReview(request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Le format attendu est application/json." }, { status: 415 });
  }
  if (!allowReview(access.identity.userId)) {
    return Response.json({ error: "Trop de décisions successives. Réessayez dans une minute." }, { status: 429 });
  }
  let payload;
  try {
    payload = JSON.parse(await readBoundedReviewBody(request));
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return Response.json({ error: "Demande trop volumineuse : maximum 16 Kio." }, { status: 413 });
    }
    return Response.json({ error: "Corps JSON invalide." }, { status: 400 });
  }
  try {
    const registry = getServerBersaSourceRightsReviewRegistry();
    const result = await registry.record({
      dossierId: payload.dossierId,
      candidateId: payload.candidateId,
      decision: payload.decision,
      authorization: payload.authorization,
      reviewerId: access.identity.userId,
      evidenceUrl: payload.evidenceUrl,
      evidenceDescription: payload.evidenceDescription,
      commercialUseConfirmed: payload.commercialUseConfirmed,
      derivativeUseConfirmed: payload.derivativeUseConfirmed,
      ...(typeof payload.supersedesReviewId === "string" && payload.supersedesReviewId
        ? { supersedesReviewId: payload.supersedesReviewId } : {}),
    });
    return Response.json({ status: "review-recorded", review: result }, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Décision de droits refusée.";
    return Response.json({ error: message.slice(0, 400) }, { status: 422, headers: { "cache-control": "no-store" } });
  }
}

export const Route = createFileRoute("/api/bersa-corpus-review")({
  server: { handlers: {
    GET: async ({ request }) => handleList(request),
    POST: async ({ request }) => handleReview(request),
  } },
});
