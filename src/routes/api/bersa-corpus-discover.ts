// @ts-nocheck
import { createFileRoute } from "@tanstack/react-router";
import { authenticateBersaWorkerRequest } from "@/lib/bersa-worker-auth";
import { readRuntimeEnvironment } from "@/lib/runtime-env.server";
import { classifyBersaSourceDossier, discoverBersaDossierSources } from "../../../bersa-ai/model/dossier-source-discovery";
import { syncBersaDiscoveredSourcesWithServer } from "../../../bersa-ai/model/source-candidate-discovery.server";

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
const requests = new Map();
function canonicalSourceUrl(raw: string) {
  const url = new URL(raw);
  url.hash = "";
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  url.searchParams.sort();
  return url.toString();
}

async function authorize(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { response: Response.json({ error: "Origine non autorisée." }, { status: 403 }) };
  }
  const environment = await readRuntimeEnvironment();
  const authentication = await authenticateBersaWorkerRequest(request, environment);
  if (!authentication.authenticated) {
    return { response: Response.json({ error: "Session opérateur requise." }, { status: authentication.reason === "unavailable" ? 503 : 401 }) };
  }
  const ids = new Set(["f54939e1-c2fa-4c4e-9286-210c5ad4f9cd"]);
  const configured = environment["BERSA_TRAINING_OPERATOR_USER_IDS"];
  if (typeof configured === "string") {
    for (const id of configured.split(",").map((value) => value.trim()).filter(Boolean)) ids.add(id);
  }
  if (!ids.has(authentication.identity.userId)) {
    return { response: Response.json({ error: "Compte non autorisé à rechercher les documents BERSA." }, { status: 403 }) };
  }
  return { identity: authentication.identity };
}

async function readBody(request: Request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > 4096) throw new Error("BODY_TOO_LARGE");
  const text = await request.text();
  if (text.length > 4096) throw new Error("BODY_TOO_LARGE");
  try { return JSON.parse(text); } catch { throw new Error("INVALID_JSON"); }
}

async function handleDiscovery(request: Request) {
  const access = await authorize(request);
  if (access.response) return access.response;
  if (request.method !== "POST") return Response.json({ error: "Méthode non autorisée." }, { status: 405, headers: { Allow: "POST" } });
  const now = Date.now();
  const current = requests.get(access.identity.userId);
  if (current && current > now) {
    return Response.json({ error: "Une recherche est déjà en cours. Réessayez dans quelques secondes." }, { status: 429 });
  }
  requests.set(access.identity.userId, now + 20_000);
  try {
    const payload = await readBody(request);
    const query = typeof payload.query === "string" ? payload.query.trim() : "";
    if (query.length > 300) return Response.json({ error: "La recherche est trop longue (300 caractères maximum)." }, { status: 400 });
    if (query.length < 3) return Response.json({ error: "La recherche doit contenir au moins trois caractères." }, { status: 400 });
    // Recherche multi-variantes bornée : les doublons sont fusionnés avant classement.
    const discovered = await discoverBersaDossierSources("general", { maximumCandidates: 300, query });
    const grouped = new Map();
    for (const source of discovered.candidates) {
      const dossierId = classifyBersaSourceDossier(source.title, source.excerpt);
      const candidate = { ...source, dossierId };
      if (!grouped.has(dossierId)) grouped.set(dossierId, []);
      grouped.get(dossierId).push(candidate);
    }
    const sourceUrlsByDossier = {};
    const warnings = [...discovered.warnings];
    const syncJobs = [];
    for (const dossierId of DOSSIERS) {
      const candidates = grouped.get(dossierId) || [];
      if (!candidates.length) continue;
      // Publish links immediately in the response model. Registry synchronization
      // is independent per dossier and runs concurrently, never serially.
      sourceUrlsByDossier[dossierId] = candidates.map((source) => canonicalSourceUrl(source.url));
      syncJobs.push(syncBersaDiscoveredSourcesWithServer(dossierId, candidates)
        .then((report) => ({ dossierId, report }))
        .catch((error) => ({ dossierId, error })));
    }
    const syncResults = await Promise.all(syncJobs);
    for (const result of syncResults) {
      if ("error" in result) {
        const detail = result.error instanceof Error ? result.error.message : "erreur inconnue";
        warnings.push("Indexation du dossier " + result.dossierId + " différée : " + detail.slice(0, 180));
      }
    }
    const reports = syncResults.flatMap((result) => "report" in result ? [result.report] : []);
    return Response.json({
      status: "discovery-complete",
      found: discovered.candidates.length,
      sourceUrlsByDossier,
      processed: reports.reduce((total, report) => total + report.processed, 0),
      total: reports.reduce((total, report) => total + report.total, 0),
      warnings: warnings.slice(0, 20),
      trainingEligible: false,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recherche documentaire impossible.";
    const status = message === "BODY_TOO_LARGE" ? 413 : message === "INVALID_JSON" ? 400 : 503;
    return Response.json({ error: message.slice(0, 400) }, { status, headers: { "cache-control": "no-store" } });
  } finally {
    requests.delete(access.identity.userId);
  }
}

export const Route = createFileRoute("/api/bersa-corpus-discover")({
  server: {
    handlers: {
      GET: async () => Response.json({ error: "Authentification requise." }, { status: 401, headers: { "cache-control": "no-store" } }),
      POST: async ({ request }) => handleDiscovery(request),
    },
  },
});
