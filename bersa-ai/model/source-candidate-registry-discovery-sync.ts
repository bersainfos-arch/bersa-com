/**
 * Persist non-Crossref public-web discovery leads as quarantined metadata.
 * This module never fetches full text or grants training rights.
 */
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import { auditBersaSourceCandidates, type BersaSourceQualityReport } from "./source-candidate-quality";

export interface BersaDiscoverySyncClient {
  rpc(name: string, args: Readonly<Record<string, unknown>>):
    Promise<{ data: unknown; error: { message: string } | null }>;
}
export interface BersaDiscoverySyncReport {
  readonly dossierId: string;
  readonly processed: number;
  readonly total: number;
  readonly trainingEligible: false;
  readonly quality: BersaSourceQualityReport;
}
const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
function canonicalUrl(raw: string): string {
  const url = new URL(raw);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("BERSA discovery URL must be public HTTP(S).");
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
function normalizePublishedAt(value: string | undefined): string | null {
  if (!value) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null;
}
async function candidateId(dossierId: string, url: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + url);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
export async function syncBersaDiscoveredSourcesToSupabase(
  client: BersaDiscoverySyncClient,
  dossierId: string,
  candidates: readonly BersaSourceCandidate[],
  now: () => Date = () => new Date(),
): Promise<BersaDiscoverySyncReport> {
  if (!DOSSIERS.has(dossierId)) throw new Error("Unknown BERSA discovery dossier.");
  const timestamp = now().toISOString();
  const payload = [];
  for (const source of candidates) {
    if (source.dossierId !== dossierId || source.discoveryStatus !== "candidate_only"
      || source.rightsStatus !== "not_assessed" || source.fullTextStatus !== "not_retrieved"
      || source.trainingEligible !== false || !source.provider.trim()) {
      throw new Error("Only unassessed, non-training-eligible discovery metadata may be synchronized.");
    }
    const url = canonicalUrl(source.url);
    payload.push({
      dossierId, candidateId: await candidateId(dossierId, url), canonicalUrl: url,
      title: source.title.slice(0, 300), provider: source.provider.slice(0, 120),
      excerpt: source.excerpt.slice(0, 2000), publishedAt: normalizePublishedAt(source.publishedAt),
      firstDiscoveredAt: timestamp, lastDiscoveredAt: timestamp,
      trainingEligible: false, discoveryStatus: "candidate_only",
    });
  }
  const quality = auditBersaSourceCandidates(payload.map((item) => ({
    dossierId: item.dossierId, candidateId: item.candidateId, canonicalUrl: item.canonicalUrl,
    title: item.title, provider: item.provider, excerpt: item.excerpt,
  })));
  let processed = 0;
  let total = 0;
  const transportChunkSize = 500;
  for (let offset = 0; offset < payload.length; offset += transportChunkSize) {
    const chunk = payload.slice(offset, offset + transportChunkSize);
    const { data, error } = await client.rpc("bersa_sync_source_candidates", {
      p_dossier_id: dossierId, p_candidates: chunk, p_maximum: null,
    });
    if (error) throw new Error("BERSA discovery registry sync failed: " + error.message);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("BERSA discovery registry returned an invalid report.");
    }
    const report = data as Record<string, unknown>;
    if (report["dossierId"] !== dossierId || report["processed"] !== chunk.length
      || !Number.isSafeInteger(report["total"]) || report["trainingEligible"] !== false) {
      throw new Error("BERSA discovery registry report failed integrity checks.");
    }
    processed += Number(report["processed"]);
    total = Number(report["total"]);
  }
  return { dossierId, processed, total, trainingEligible: false, quality };
}
