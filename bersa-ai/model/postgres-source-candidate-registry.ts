/**
 * PostgreSQL-backed, transactional BERSA source-candidate registry.
 *
 * Only bibliographic metadata is persisted. Candidate eligibility is hard-coded
 * false and review status is controlled by the database, never by discovery.
 */
import type { BersaSourceCandidate } from "./dossier-source-discovery";

export interface BersaSourceCandidateRpcClient {
  rpc(
    functionName: string,
    args: Readonly<Record<string, unknown>>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface BersaPostgresCandidate {
  readonly dossierId: string;
  readonly candidateId: string;
  readonly canonicalUrl: string;
  readonly title: string;
  readonly provider: string;
  readonly excerpt: string;
  readonly publishedAt?: string;
  readonly firstDiscoveredAt: string;
  readonly lastDiscoveredAt: string;
  readonly discoveryCount: number;
  readonly status: string;
  readonly trainingEligible: false;
}

export interface BersaPostgresCandidateSyncResult {
  readonly dossierId: string;
  readonly processed: number;
  readonly total: number;
  readonly trainingEligible: false;
}

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

function canonicalizeCandidateUrl(raw: string): string {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("BERSA registry accepts public HTTP(S) source URLs only.");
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

async function stableCandidateId(dossierId: string, canonicalUrl: string): Promise<string> {
  const input = new TextEncoder().encode(dossierId + "\n" + canonicalUrl);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Supabase returned an invalid BERSA source registry response.");
  }
  return value as Record<string, unknown>;
}

export function createBersaPostgresSourceCandidateRegistry(
  client: BersaSourceCandidateRpcClient,
  options: { readonly maximumCandidatesPerDossier?: number; readonly now?: () => Date } = {},
) {
  const maximum = options.maximumCandidatesPerDossier ?? 50_000;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 250_000) {
    throw new Error("BERSA PostgreSQL registry capacity must be between 1 and 250000.");
  }

  return {
    async sync(
      dossierId: string,
      discovered: readonly BersaSourceCandidate[],
    ): Promise<BersaPostgresCandidateSyncResult> {
      if (!DOSSIERS.has(dossierId)) throw new Error("Unknown BERSA training dossier.");
      if (discovered.length > 1000) throw new Error("A BERSA registry batch cannot exceed 1000 candidates.");
      const now = (options.now?.() ?? new Date()).toISOString();
      const candidates = [];
      const urls = new Set<string>();
      for (const item of discovered) {
        if (item.dossierId !== dossierId || item.discoveryStatus !== "candidate_only"
          || item.rightsStatus !== "not_assessed" || item.fullTextStatus !== "not_retrieved"
          || item.trainingEligible !== false) {
          throw new Error("Only unreviewed, metadata-only BERSA candidates may be synchronized.");
        }
        const canonicalUrl = canonicalizeCandidateUrl(item.url);
        if (urls.has(canonicalUrl)) continue;
        urls.add(canonicalUrl);
        candidates.push({
          dossierId,
          candidateId: await stableCandidateId(dossierId, canonicalUrl),
          canonicalUrl,
          title: item.title.slice(0, 300),
          provider: item.provider,
          excerpt: item.excerpt.slice(0, 2000),
          ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
          firstDiscoveredAt: now,
          lastDiscoveredAt: now,
          trainingEligible: false,
          discoveryStatus: "candidate_only",
        });
      }

      const { data, error } = await client.rpc("bersa_sync_source_candidates", {
        p_dossier_id: dossierId,
        p_candidates: candidates,
        p_maximum: maximum,
      });
      if (error) throw new Error("BERSA PostgreSQL source registry failed: " + error.message);
      const result = objectValue(data);
      if (result["dossierId"] !== dossierId
        || result["trainingEligible"] !== false
        || result["processed"] !== candidates.length
        || !Number.isSafeInteger(result["total"])
        || Number(result["total"]) < 0) {
        throw new Error("Supabase returned an inconsistent BERSA source registry result.");
      }
      return {
        dossierId,
        processed: Number(result["processed"]),
        total: Number(result["total"]),
        trainingEligible: false,
      };
    },

    async list(dossierId: string, limit = 500): Promise<readonly BersaPostgresCandidate[]> {
      if (!DOSSIERS.has(dossierId) || !Number.isSafeInteger(limit) || limit < 1 || limit > 5000) {
        throw new Error("Invalid BERSA PostgreSQL candidate registry read request.");
      }
      const { data, error } = await client.rpc("bersa_list_source_candidates", {
        p_dossier_id: dossierId,
        p_limit: limit,
      });
      if (error) throw new Error("BERSA PostgreSQL source registry read failed: " + error.message);
      if (!Array.isArray(data)) throw new Error("Supabase returned an invalid BERSA candidate list.");
      return data.map((entry) => {
        const item = objectValue(entry);
        if (item["dossierId"] !== dossierId || item["trainingEligible"] !== false
          || typeof item["candidateId"] !== "string"
          || typeof item["canonicalUrl"] !== "string"
          || typeof item["title"] !== "string"
          || typeof item["provider"] !== "string"
          || typeof item["excerpt"] !== "string"
          || typeof item["status"] !== "string") {
          throw new Error("Supabase returned an invalid BERSA candidate record.");
        }
        return item as unknown as BersaPostgresCandidate;
      });
    },
  };
}
