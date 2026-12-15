/**
 * Bridge from the trusted PostgreSQL rights ledger into corpus preparation.
 * A caller cannot supply rightsReview: it is loaded from the server registry.
 */
import {
  prepareTrainingCorpus,
  type CorpusInputRecord,
  type CorpusPreparationReport,
} from "../src/corpus-preparation";

export interface BersaApprovedRightsEvidenceProvider {
  getApprovedCorpusEvidence(
    dossierId: string, candidateId: string,
  ): Promise<NonNullable<CorpusInputRecord["rightsReview"]>>;
}
export interface BersaReviewedCorpusInput extends Omit<CorpusInputRecord, "rightsReview"> {
  readonly candidateId: string;
}
const DOSSIERS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);
function canonicalSourceUrl(raw: string): string {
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
async function expectedCandidateId(dossierId: string, canonicalUrl: string): Promise<string> {
  const bytes = new TextEncoder().encode(dossierId + "\n" + canonicalUrl);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function prepareBersaReviewedCorpus(
  inputs: readonly BersaReviewedCorpusInput[],
  evidenceProvider: BersaApprovedRightsEvidenceProvider,
  maximumCharactersPerRecord = 100_000,
): Promise<CorpusPreparationReport> {
  const verified: CorpusInputRecord[] = [];
  const rejectedBeforePreparation: Array<{ id: string; reason: string }> = [];
  for (const input of inputs) {
    const id = input.id.trim();
    if (!input.dossierId || !DOSSIERS.has(input.dossierId) || !/^[a-f0-9]{64}$/.test(input.candidateId)) {
      rejectedBeforePreparation.push({ id, reason: "Dossier ou identifiant de source BERSA invalide." });
      continue;
    }
    let canonicalUrl: string;
    try {
      canonicalUrl = canonicalSourceUrl(input.sourceUrl ?? "");
    } catch {
      rejectedBeforePreparation.push({ id, reason: "URL source absente ou invalide." });
      continue;
    }
    if (await expectedCandidateId(input.dossierId, canonicalUrl) !== input.candidateId) {
      rejectedBeforePreparation.push({ id, reason: "La source ne correspond pas à l'identifiant du candidat enregistré." });
      continue;
    }
    try {
      const rightsReview = await evidenceProvider.getApprovedCorpusEvidence(
        input.dossierId, input.candidateId,
      );
      if (rightsReview.authorization !== input.authorization) {
        rejectedBeforePreparation.push({ id, reason: "L'autorisation du document ne correspond pas à la décision humaine enregistrée." });
        continue;
      }
      verified.push({ ...input, sourceUrl: canonicalUrl, rightsReview });
    } catch (error) {
      rejectedBeforePreparation.push({
        id,
        reason: error instanceof Error ? error.message : "Aucune validation humaine vérifiable.",
      });
    }
  }
  const prepared = prepareTrainingCorpus(verified, maximumCharactersPerRecord);
  return {
    ...prepared,
    rejected: [...rejectedBeforePreparation, ...prepared.rejected],
  };
}
