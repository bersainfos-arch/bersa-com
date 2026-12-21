import { BERSA_MAX_DOCUMENT_CHARACTERS } from "./document-limits";
/**
 * Provenance-preserving BERSA corpus import preparation.
 *
 * A source URL and candidate fingerprint protect provenance integrity.
 * No licence classification, human rights review, or rights-ledger lookup is
 * required to import a traceable document into the technical training corpus.
 */
import {
  prepareTrainingCorpus,
  type CorpusInputRecord,
  type CorpusPreparationReport,
} from "../src/corpus-preparation";

export interface BersaCorpusImportInput extends CorpusInputRecord {
  readonly candidateId: string;
}

/** @deprecated Legacy name retained for callers while the import API is migrated. */
export type BersaReviewedCorpusInput = BersaCorpusImportInput;

const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

export function canonicalizeBersaCorpusSourceUrl(raw: string): string {
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("BERSA corpus source must be a public HTTP(S) URL.");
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

export async function createBersaCorpusCandidateId(dossierId: string, canonicalUrl: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + canonicalUrl);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Checks the source identity, then applies content, language, provenance,
 * duplicate and corruption controls. Rights evidence remains optional metadata.
 */
export async function prepareBersaCorpusImport(
  inputs: readonly BersaCorpusImportInput[],
  maximumCharactersPerRecord = BERSA_MAX_DOCUMENT_CHARACTERS,
): Promise<CorpusPreparationReport> {
  if (!Number.isSafeInteger(maximumCharactersPerRecord) || maximumCharactersPerRecord < 40) {
    throw new Error("BERSA corpus maximum record length must be at least 40 characters.");
  }
  const valid: CorpusInputRecord[] = [];
  const rejectedBeforePreparation: Array<{ id: string; reason: string }> = [];

  for (const input of inputs) {
    const id = typeof input.id === "string" ? input.id.trim() : "";
    if (!input.dossierId || !DOSSIERS.has(input.dossierId)
      || typeof input.candidateId !== "string" || !/^[a-f0-9]{64}$/.test(input.candidateId)) {
      rejectedBeforePreparation.push({ id, reason: "Dossier ou identifiant de source BERSA invalide." });
      continue;
    }
    let canonicalUrl: string;
    try {
      canonicalUrl = canonicalizeBersaCorpusSourceUrl(input.sourceUrl ?? "");
    } catch {
      rejectedBeforePreparation.push({ id, reason: "URL source absente ou invalide." });
      continue;
    }
    if (await createBersaCorpusCandidateId(input.dossierId, canonicalUrl) !== input.candidateId) {
      rejectedBeforePreparation.push({ id, reason: "La source ne correspond pas à l'identifiant du candidat enregistré." });
      continue;
    }
    valid.push({ ...input, sourceUrl: canonicalUrl });
  }

  const prepared = prepareTrainingCorpus(valid, maximumCharactersPerRecord);
  return {
    ...prepared,
    rejected: [...rejectedBeforePreparation, ...prepared.rejected],
  };
}

/** @deprecated Use prepareBersaCorpusImport; this alias no longer performs legal review. */
export const prepareBersaReviewedCorpus = prepareBersaCorpusImport;
