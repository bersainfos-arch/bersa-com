/**
 * Crossref metadata discovery for BERSA-LM.
 * Metadata only: no full-text download, rights decision, or training admission.
 * Output records satisfy the quarantined BersaSourceCandidate contract.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BersaSourceCandidate } from "../model/dossier-source-discovery";

export interface CrossrefWork {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string }>;
  publisher?: string;
  published?: { "date-parts"?: number[][] };
  URL?: string;
  language?: string;
  license?: Array<{ URL?: string }>;
}

export interface BersaDiscoveredSource extends BersaSourceCandidate {
  readonly schemaVersion: 1;
  readonly providerRecordId: string;
  readonly doi: string;
  readonly authors: readonly string[];
  readonly publisher: string | null;
  readonly publicationDate: string | null;
  readonly landingPageUrl: string;
  readonly language: string | null;
  readonly licenseHints: readonly string[];
  readonly rightsStatus: "not_assessed";
  readonly fullTextStatus: "not_retrieved";
}

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

function safeHttpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch { return null; }
}

function publicationDate(work: CrossrefWork): string | null {
  const parts = work.published?.["date-parts"]?.[0];
  if (!parts?.length || parts.length > 3 || !parts.every(Number.isInteger)) return null;
  const [year, month, day] = parts;
  if (!year || year < 1000 || year > 3000) return null;
  if (month !== undefined && (month < 1 || month > 12)) return null;
  if (day !== undefined && (day < 1 || day > 31)) return null;
  if (month !== undefined && day !== undefined) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  }
  return [year, month, day].filter((part) => part !== undefined)
    .map((part, index) => index === 0 ? String(part) : String(part).padStart(2, "0"))
    .join("-");
}

export function mapCrossrefWork(
  work: CrossrefWork,
  discoveredAt: string,
  dossierId: string,
): BersaDiscoveredSource | null {
  if (!DOSSIERS.has(dossierId)) throw new Error("Dossier BERSA inconnu.");
  const doi = work.DOI?.trim().toLowerCase();
  const title = work.title?.find((item) => typeof item === "string" && item.trim())?.trim();
  if (!doi || !/^(10\.\d{4,9})\/[\S]+$/.test(doi) || !title) return null;
  const suppliedLandingPage = safeHttpsUrl(work.URL);
  const suppliedUrl = suppliedLandingPage ? new URL(suppliedLandingPage) : null;
  // DOI identifiers are case-insensitive; emit one stable lowercase resolver URL
  // when Crossref itself supplies a DOI resolver link.
  const landingPageUrl = suppliedUrl
    && (suppliedUrl.hostname.toLowerCase() === "doi.org"
      || suppliedUrl.hostname.toLowerCase() === "dx.doi.org")
    ? `https://doi.org/${doi}`
    : suppliedLandingPage ?? `https://doi.org/${doi}`;
  const authors = (work.author ?? [])
    .map((author) => [author.given, author.family].filter(Boolean).join(" ").trim())
    .filter(Boolean);
  const licenseHints = [...new Set((work.license ?? [])
    .map((item) => safeHttpsUrl(item.URL))
    .filter((item): item is string => item !== null))];
  const publishedAt = publicationDate(work);
  const excerpt = [
    authors.join(", "),
    work.publisher?.trim(),
    publishedAt,
    licenseHints.length ? "Indice de licence : " + licenseHints.join(", ") : "Licence non déterminée.",
  ].filter(Boolean).join(" · ").slice(0, 2000);

  return {
    schemaVersion: 1,
    dossierId,
    title: title.slice(0, 300),
    url: landingPageUrl,
    provider: "Crossref",
    excerpt,
    ...(publishedAt ? { publishedAt } : {}),
    discoveryStatus: "candidate_only",
    rightsStatus: "not_assessed",
    fullTextStatus: "not_retrieved",
    trainingEligible: false,
    providerRecordId: doi,
    doi,
    authors,
    publisher: work.publisher?.trim() || null,
    publicationDate: publishedAt,
    landingPageUrl,
    language: work.language?.trim().toLowerCase() || null,
    licenseHints,
  };
}

export async function discoverCrossrefMetadata(options: {
  query: string;
  dossierId: string;
  rows?: number;
  mailto?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): Promise<BersaDiscoveredSource[]> {
  const query = options.query.trim();
  if (!DOSSIERS.has(options.dossierId)) throw new Error("Dossier BERSA inconnu.");
  if (query.length < 3 || query.length > 200) throw new Error("La requête Crossref doit contenir entre 3 et 200 caractères.");
  const rows = options.rows ?? 20;
  if (!Number.isInteger(rows) || rows < 1 || rows > 50) throw new Error("Le nombre de notices doit être compris entre 1 et 50.");

  const endpoint = new URL("https://api.crossref.org/works");
  endpoint.searchParams.set("query.bibliographic", query);
  endpoint.searchParams.set("rows", String(rows));
  endpoint.searchParams.set("select", "DOI,title,author,publisher,published,URL,language,license");
  if (options.mailto?.trim()) endpoint.searchParams.set("mailto", options.mailto.trim());

  const response = await (options.fetchImpl ?? fetch)(endpoint, {
    headers: { Accept: "application/json", "User-Agent": "BERSA-LM-metadata-discovery/1.0 (metadata only)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Crossref a répondu HTTP ${response.status}.`);
  const payload = await response.json() as { message?: { items?: CrossrefWork[] } };
  if (!Array.isArray(payload.message?.items)) throw new Error("Réponse Crossref invalide : liste de notices absente.");

  const discoveredAt = (options.now?.() ?? new Date()).toISOString();
  const unique = new Map<string, BersaDiscoveredSource>();
  for (const item of payload.message.items) {
    const candidate = mapCrossrefWork(item, discoveredAt, options.dossierId);
    if (candidate && !unique.has(candidate.doi)) unique.set(candidate.doi, candidate);
  }
  return [...unique.values()];
}

async function main(): Promise<void> {
  const query = process.env["BERSA_CROSSREF_QUERY"] ?? "";
  const dossierId = process.env["BERSA_CROSSREF_DOSSIER"] ?? "science";
  const rows = Number(process.env["BERSA_CROSSREF_ROWS"] ?? "20");
  const outputPath = resolve(process.env["BERSA_CROSSREF_OUTPUT"] ?? "bersa-ai/corpus/discovered-crossref.jsonl");
  const mailto = process.env["BERSA_CROSSREF_MAILTO"]?.trim();
  const candidates = await discoverCrossrefMetadata({
    query, dossierId, rows,
    ...(mailto ? { mailto } : {}),
  });
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, candidates.map((item) => JSON.stringify(item)).join("\n") + (candidates.length ? "\n" : ""), "utf8");
  process.stdout.write(JSON.stringify({
    provider: "Crossref", dossierId, candidates: candidates.length,
    rightsPending: candidates.length, fullTextDownloaded: false, admittedToTraining: 0, outputPath,
  }) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error: unknown) => {
    process.stderr.write(`BERSA metadata discovery failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  });
}
