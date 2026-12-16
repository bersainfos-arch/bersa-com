/**
 * Metadata-only Crossref discovery for BERSA-LM.
 *
 * This tool never downloads article full text and never approves rights.
 * Every result is emitted as rights_pending for human review.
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
  license?: Array<{ URL?: string; start?: { "date-parts"?: number[][] } }>;
  type?: string;
}

export interface BersaDiscoveredSource {
  schemaVersion: 1;
  dossierId: string;
  url: string;
  excerpt: string;
  discoveryStatus: "candidate_only";
  rightsStatus: "not_assessed";
  fullTextStatus: "not_retrieved";
  provider: "Crossref";
  providerRecordId: string;
  doi: string;
  title: string;
  authors: string[];
  publisher: string | null;
  publicationDate: string | null;
  landingPageUrl: string | null;
  language: string | null;
  licenseHints: string[];
  rightsStatus: "rights_pending";
  fullTextDownloaded: false;
  trainingEligible: false;
  discoveredAt: string;
}

function safeHttpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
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

export function mapCrossrefWork(work: CrossrefWork, discoveredAt: string, dossierId: string): BersaDiscoveredSource | null {
  const doi = work.DOI?.trim().toLowerCase();
  const title = work.title?.find((item) => typeof item === "string" && item.trim())?.trim();
  if (!doi || !/^(10\.\d{4,9})\/[\S]+$/.test(doi) || !title) return null;
  const authors = (work.author ?? [])
    .map((author) => [author.given, author.family].filter(Boolean).join(" ").trim())
    .filter(Boolean);
  const licenseHints = [...new Set((work.license ?? [])
    .map((item) => safeHttpsUrl(item.URL))
    .filter((item): item is string => item !== null))];
  return {
    schemaVersion: 1,
    provider: "Crossref",
    providerRecordId: doi,
    doi,
    title,
    authors,
    publisher: work.publisher?.trim() || null,
    publicationDate: publicationDate(work),
    landingPageUrl,
    language: work.language?.trim().toLowerCase() || null,
    licenseHints,
    rightsStatus: "rights_pending",
    fullTextDownloaded: false,
    trainingEligible: false,
    discoveredAt,
  };
}

export async function discoverCrossrefMetadata(options: {
  query: string;
  rows?: number;
  mailto?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): Promise<BersaDiscoveredSource[]> {
  const query = options.query.trim();\n  const dossierIds = new Set(["general", "education", "science", "mathematics", "law-governance", "history-culture", "technology", "economy-development", "health", "environment"]);\n  if (!dossierIds.has(options.dossierId)) throw new Error("Dossier BERSA inconnu.");
  if (query.length < 3 || query.length > 200) throw new Error("La requête Crossref doit contenir entre 3 et 200 caractères.");
  const rows = options.rows ?? 20;
  if (!Number.isInteger(rows) || rows < 1 || rows > 50) throw new Error("Le nombre de notices doit être compris entre 1 et 50.");
  const endpoint = new URL("https://api.crossref.org/works");
  endpoint.searchParams.set("query.bibliographic", query);
  endpoint.searchParams.set("rows", String(rows));
  endpoint.searchParams.set("select", "DOI,title,author,publisher,published,URL,language,license,type");
  const mailto = options.mailto?.trim();
  if (mailto) endpoint.searchParams.set("mailto", mailto);
  const response = await (options.fetchImpl ?? fetch)(endpoint, {
    headers: { Accept: "application/json", "User-Agent": "BERSA-LM-metadata-discovery/1.0 (metadata only)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Crossref a répondu HTTP ${response.status}.`);
  const payload = await response.json() as { message?: { items?: CrossrefWork[] } };
  const items = payload.message?.items;
  if (!Array.isArray(items)) throw new Error("Réponse Crossref invalide : liste de notices absente.");
  const discoveredAt = (options.now?.() ?? new Date()).toISOString();
  const unique = new Map<string, BersaDiscoveredSource>();
  for (const item of items) {
    const candidate = mapCrossrefWork(item, discoveredAt, options.dossierId);
    if (candidate && !unique.has(candidate.doi)) unique.set(candidate.doi, candidate);
  }
  return [...unique.values()];
}

async function main(): Promise<void> {
  const query = process.env["BERSA_CROSSREF_QUERY"] ?? "";
  const rowsRaw = Number(process.env["BERSA_CROSSREF_ROWS"] ?? "20");\n  const dossierId = process.env["BERSA_CROSSREF_DOSSIER"] ?? "science";
  const outputPath = resolve(process.env["BERSA_CROSSREF_OUTPUT"] ?? "bersa-ai/corpus/discovered-crossref.jsonl");
  const candidates = await discoverCrossrefMetadata({
    query,
    rows: rowsRaw,
    mailto: process.env["BERSA_CROSSREF_MAILTO"],
  });
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, candidates.map((item) => JSON.stringify(item)).join("\n") + (candidates.length ? "\n" : ""), "utf8");
  process.stdout.write(JSON.stringify({
    provider: "Crossref",
    candidates: candidates.length,
    outputPath,
    rightsPending: candidates.length,
    fullTextDownloaded: false,
    admittedToTraining: 0,
  }) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error: unknown) => {
    process.stderr.write(`BERSA metadata discovery failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  });
}
