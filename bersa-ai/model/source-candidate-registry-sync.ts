/**
 * Server-only writer for Crossref metadata into the Supabase source registry.
 * Candidate rows remain quarantined: trainingEligible is always false.
 */
import type { BersaDiscoveredSource } from "../scripts/crossref-metadata-discovery";
import { auditBersaSourceCandidates, type BersaSourceQualityReport } from "./source-candidate-quality";

export interface BersaSourceCandidateSyncClient {
  rpc(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly data: unknown; readonly error: { readonly message: string } | null }>;
}

export interface BersaSourceCandidateSyncReport {
  readonly dossierId: string;
  readonly processed: number;
  readonly total: number;
  readonly trainingEligible: false;
  readonly quality: BersaSourceQualityReport;
}

function canonicalUrl(raw: string): string {
  const url = new URL(raw);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("BERSA source candidate URL must be a public HTTP(S) URL.");
  }
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  if (url.hostname === "doi.org" || url.hostname === "dx.doi.org") {
    // DOI identifiers are case-insensitive; keep the canonical resolver path stable.
    url.pathname = url.pathname.toLowerCase();
  } else if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  url.searchParams.sort();
  return url.toString();
}

async function stableCandidateId(dossierId: string, url: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + url);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function syncBersaCrossrefCandidatesToSupabase(
  client: BersaSourceCandidateSyncClient,
  dossierId: string,
  candidates: readonly BersaDiscoveredSource[],
  now: () => Date = () => new Date(),
): Promise<BersaSourceCandidateSyncReport> {
  const allowed = new Set([
    "general", "education", "science", "mathematics", "law-governance",
    "history-culture", "technology", "economy-development", "health", "environment",
  ]);
  if (!allowed.has(dossierId)) throw new Error("Unknown BERSA source dossier.");
  const discoveredAt = now().toISOString();
  const payload = [];
  for (const candidate of candidates) {
    if (candidate.dossierId !== dossierId || candidate.provider !== "Crossref"
      || candidate.discoveryStatus !== "candidate_only"
      || candidate.rightsStatus !== "not_assessed"
      || candidate.fullTextStatus !== "not_retrieved"
      || candidate.trainingEligible !== false) {
      throw new Error("Only unassessed Crossref metadata candidates may enter the Supabase registry.");
    }
    const url = canonicalUrl(candidate.url);
    payload.push({
      dossierId,
      candidateId: await stableCandidateId(dossierId, url),
      canonicalUrl: url,
      title: candidate.title.slice(0, 300),
      provider: "Crossref",
      excerpt: candidate.excerpt.slice(0, 2000),
      publishedAt: candidate.publishedAt ?? null,
      firstDiscoveredAt: discoveredAt,
      lastDiscoveredAt: discoveredAt,
      trainingEligible: false,
      discoveryStatus: "candidate_only",
    });
  }
  const quality = auditBersaSourceCandidates(payload.map((item) => ({
    dossierId: item.dossierId, candidateId: item.candidateId, canonicalUrl: item.canonicalUrl,
    title: item.title, provider: item.provider, excerpt: item.excerpt,
  })));
  let total = 0;
  let processed = 0;
  // Bounded transport chunks protect request memory; they are invisible to the
  // user and do not impose a corpus-size or per-operation admission ceiling.
  const transportChunkSize = 500;
  for (let offset = 0; offset < payload.length; offset += transportChunkSize) {
    const chunk = payload.slice(offset, offset + transportChunkSize);
    const { data, error } = await client.rpc("bersa_sync_source_candidates", {
      p_dossier_id: dossierId,
      p_candidates: chunk,
      p_maximum: null,
    });
    if (error) throw new Error("BERSA Supabase metadata registry sync failed: " + error.message);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("BERSA Supabase metadata registry returned an invalid report.");
    }
    const report = data as Record<string, unknown>;
    if (report["dossierId"] !== dossierId || report["processed"] !== chunk.length
      || !Number.isSafeInteger(report["total"]) || report["trainingEligible"] !== false) {
      throw new Error("BERSA Supabase metadata registry report failed integrity checks.");
    }
    processed += Number(report["processed"]);
    total = Number(report["total"]);
  }
  return { dossierId, processed, total, trainingEligible: false, quality };
}

