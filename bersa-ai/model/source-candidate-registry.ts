/**
 * Durable candidate registry for BERSA-LM's ten research dossiers.
 *
 * Stores discovery metadata only. It does not fetch documents, decide rights,
 * or admit material to training. A single writer per dossier is required:
 * BersaArtifactStore deliberately exposes no compare-and-swap transaction.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaSourceCandidate } from "./dossier-source-discovery";

export type BersaCandidateRegistryStatus =
  | "discovered" | "verification_pending" | "rights_review_pending"
  | "approved" | "rejected" | "unavailable";

export interface BersaRegisteredCandidate {
  readonly candidateId: string;
  readonly dossierId: string;
  readonly title: string;
  readonly canonicalUrl: string;
  readonly provider: BersaSourceCandidate["provider"];
  readonly excerpt: string;
  readonly publishedAt?: string;
  readonly firstDiscoveredAt: string;
  readonly lastDiscoveredAt: string;
  readonly discoveryCount: number;
  readonly status: BersaCandidateRegistryStatus;
  readonly trainingEligible: false;
}

interface RegistryDocument {
  readonly format: "BERSA-CANDIDATE-REGISTRY";
  readonly version: 1;
  readonly dossierId: string;
  readonly updatedAt: string;
  readonly candidates: readonly BersaRegisteredCandidate[];
}

export interface BersaCandidateRegistryOptions {
  /** Safe storage prefix, e.g. "corpus/candidate-registry". */
  readonly prefix: string;
  readonly maximumCandidatesPerDossier?: number;
  readonly now?: () => Date;
}

export interface BersaCandidateRegistryImportResult {
  readonly dossierId: string;
  readonly inserted: number;
  readonly refreshed: number;
  readonly total: number;
  readonly candidates: readonly BersaRegisteredCandidate[];
}

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

function safeSegment(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value) || value.includes("..")) {
    throw new Error("Invalid BERSA candidate-registry path segment.");
  }
  return value;
}

function canonicalize(raw: string): string {
  const url = new URL(raw);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Candidate registry accepts public HTTP(S) URLs only.");
  }
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  url.searchParams.sort();
  return url.toString();
}

async function candidateId(dossierId: string, url: string): Promise<string> {
  const input = new TextEncoder().encode(dossierId + "\n" + url);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validateDocument(value: unknown, dossierId: string): RegistryDocument {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA candidate registry.");
  const doc = value as RegistryDocument;
  if (doc.format !== "BERSA-CANDIDATE-REGISTRY" || doc.version !== 1
    || doc.dossierId !== dossierId || !Number.isFinite(Date.parse(doc.updatedAt))
    || !Array.isArray(doc.candidates)) {
    throw new Error("BERSA candidate registry failed integrity checks.");
  }
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const item of doc.candidates) {
    if (!item || item.dossierId !== dossierId || item.trainingEligible !== false
      || !/^[a-f0-9]{64}$/.test(item.candidateId)
      || ids.has(item.candidateId) || urls.has(item.canonicalUrl)
      || !Number.isSafeInteger(item.discoveryCount) || item.discoveryCount < 1
      || !Number.isFinite(Date.parse(item.firstDiscoveredAt))
      || !Number.isFinite(Date.parse(item.lastDiscoveredAt))
      || !["discovered", "verification_pending", "rights_review_pending", "approved", "rejected", "unavailable"].includes(item.status)) {
      throw new Error("Invalid or duplicate BERSA candidate registry entry.");
    }
    ids.add(item.candidateId);
    urls.add(item.canonicalUrl);
  }
  return doc;
}

function registryKey(prefix: string, dossierId: string): string {
  const normalized = prefix.replace(/^\/+|\/+$/g, "");
  const segments = normalized.split("/");
  if (!normalized || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Invalid BERSA candidate-registry path segment or prefix.");
  }
  return segments.map(safeSegment).join("/") + "/" + safeSegment(dossierId) + ".json";
}

/** Read the current dossier registry; a missing key is an empty registry. */
export async function readBersaCandidateRegistry(
  store: BersaArtifactStore,
  options: BersaCandidateRegistryOptions,
  dossierId: string,
): Promise<readonly BersaRegisteredCandidate[]> {
  if (!DOSSIERS.has(dossierId)) throw new Error("Unknown BERSA training dossier.");
  const bytes = await store.get(registryKey(options.prefix, dossierId));
  if (!bytes) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("BERSA candidate registry is not valid JSON."); }
  return validateDocument(parsed, dossierId).candidates;
}

/**
 * Merge one discovery batch idempotently by canonical URL. Existing review
 * status is preserved; a new discovery never resets an approval/rejection.
 * Calls for a given dossier must be serialized by the caller.
 */
export async function registerBersaDiscoveredCandidates(
  store: BersaArtifactStore,
  options: BersaCandidateRegistryOptions,
  dossierId: string,
  discovered: readonly BersaSourceCandidate[],
): Promise<BersaCandidateRegistryImportResult> {
  if (!DOSSIERS.has(dossierId)) throw new Error("Unknown BERSA training dossier.");
  const maximum = options.maximumCandidatesPerDossier ?? 50_000;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 250_000) {
    throw new Error("maximumCandidatesPerDossier must be between 1 and 250000.");
  }
  const key = registryKey(options.prefix, dossierId);
  const existingBytes = await store.get(key);
  let existing: BersaRegisteredCandidate[] = [];
  if (existingBytes) {
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder().decode(existingBytes)); }
    catch { throw new Error("BERSA candidate registry is not valid JSON."); }
    existing = [...validateDocument(parsed, dossierId).candidates];
  }
  const byUrl = new Map(existing.map((item) => [item.canonicalUrl, item]));
  let inserted = 0;
  let refreshed = 0;
  const now = (options.now?.() ?? new Date()).toISOString();

  for (const candidate of discovered) {
    if (candidate.dossierId !== dossierId || candidate.trainingEligible !== false
      || candidate.discoveryStatus !== "candidate_only") {
      throw new Error("Only quarantined candidates belonging to this dossier may be registered.");
    }
    const url = canonicalize(candidate.url);
    const id = await candidateId(dossierId, url);
    const previous = byUrl.get(url);
    if (previous) {
      if (previous.candidateId !== id) throw new Error("BERSA candidate identity collision detected.");
      byUrl.set(url, {
        ...previous,
        title: candidate.title.slice(0, 300) || previous.title,
        provider: candidate.provider,
        excerpt: candidate.excerpt.slice(0, 2000),
        ...(candidate.publishedAt ? { publishedAt: candidate.publishedAt } : {}),
        lastDiscoveredAt: now,
        discoveryCount: previous.discoveryCount + 1,
      });
      refreshed += 1;
    } else {
      byUrl.set(url, {
        candidateId: id, dossierId, title: candidate.title.slice(0, 300),
        canonicalUrl: url, provider: candidate.provider,
        excerpt: candidate.excerpt.slice(0, 2000),
        ...(candidate.publishedAt ? { publishedAt: candidate.publishedAt } : {}),
        firstDiscoveredAt: now, lastDiscoveredAt: now, discoveryCount: 1,
        status: "discovered", trainingEligible: false,
      });
      inserted += 1;
    }
  }
  if (byUrl.size > maximum) throw new Error("BERSA candidate registry capacity exceeded; no data was written.");
  const candidates = [...byUrl.values()].sort((a, b) =>
    a.dossierId.localeCompare(b.dossierId) || a.canonicalUrl.localeCompare(b.canonicalUrl));
  const document: RegistryDocument = {
    format: "BERSA-CANDIDATE-REGISTRY", version: 1, dossierId, updatedAt: now, candidates,
  };
  await store.put(key, new TextEncoder().encode(JSON.stringify(document)), {
    "content-type": "application/json", "bersa-format": "candidate-registry-v1",
    "bersa-mutable": "true",
  });
  return { dossierId, inserted, refreshed, total: candidates.length, candidates };
}
