/**
 * Human-readable, per-dossier progress report based on persisted corpus payloads.
 * Counts are derived from the full storage audit, never from discovery candidates.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  assessBersaStoredCorpusAdmission,
  type BersaStoredCorpusAdmissionOptions,
} from "./stored-corpus-admission";
import { readBersaCorpusStoreManifest, type BersaCorpusStoreOptions } from "./corpus-batch-store";
import { BERSA_MIN_RECORDS_PER_DOSSIER, BERSA_TRAINING_DOSSIERS } from "./training-dossiers";

export interface BersaDossierStoredProgress {
  readonly dossierId: string;
  readonly folder: string;
  readonly title: string;
  readonly accepted: number;
  readonly rejected: number;
  readonly target: number;
  readonly remaining: number;
  readonly completionPercent: number;
  readonly ready: boolean;
  readonly languages: Readonly<Record<string, number>>;
  readonly languageTargets: Readonly<Record<string, number>>;
  readonly languageShortages: Readonly<Record<string, number>>;
}

export interface BersaStoredCorpusProgressReport {
  readonly corpusId: string;
  readonly auditedAt: string;
  readonly acceptedTotal: number;
  readonly rejectedTotal: number;
  readonly targetTotal: number;
  readonly remainingTotal: number;
  readonly completionPercent: number;
  readonly ready: boolean;
  readonly splitCounts: Readonly<{train:number;validation:number;test:number}>;
  readonly dossiers: readonly BersaDossierStoredProgress[];
  readonly auditFailures: readonly string[];
}

/** Audit every stored payload and summarize real progress for all ten dossiers. */
export async function getBersaStoredCorpusProgress(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  options: BersaStoredCorpusAdmissionOptions = {},
): Promise<BersaStoredCorpusProgressReport> {
  const target = options.minimumRecordsPerDossier ?? BERSA_MIN_RECORDS_PER_DOSSIER;
  if (!Number.isSafeInteger(target) || target < 1) throw new Error("Invalid BERSA dossier corpus target.");
  const [audit, manifest] = await Promise.all([
    assessBersaStoredCorpusAdmission(store, storage, options),
    readBersaCorpusStoreManifest(store, storage),
  ]);
  const dossiers = BERSA_TRAINING_DOSSIERS.map((dossier): BersaDossierStoredProgress => {
    const accepted = audit.dossierCounts[dossier.id] ?? 0;
    const rejected = manifest?.batches
      .filter((batch) => batch.dossierId === dossier.id)
      .reduce((sum, batch) => sum + batch.rejectedCount, 0) ?? 0;
    const remaining = Math.max(0, target - accepted);
    const languageTargets = options.minimumRecordsByLanguageByDossier?.[dossier.id] ?? {};
    const languages = audit.languageCountsByDossier[dossier.id] ?? {};
    const languageShortages = Object.fromEntries(Object.entries(languageTargets).map(([language, required]) => [
      language, Math.max(0, required - (languages[language] ?? 0)),
    ]));
    return {
      dossierId: dossier.id,
      folder: dossier.folder,
      title: dossier.title,
      accepted,
      rejected,
      target,
      remaining,
      completionPercent: Math.min(100, Math.round((accepted / target) * 10000) / 100),
      // A dossier is complete only when both its record quota and every
      // explicitly configured language quota are satisfied.
      ready: remaining === 0 && Object.values(languageShortages).every((shortage) => shortage === 0),
      languages,
      languageTargets,
      languageShortages,
    };
  });
  const acceptedTotal = dossiers.reduce((sum, dossier) => sum + dossier.accepted, 0);
  const rejectedTotal = dossiers.reduce((sum, dossier) => sum + dossier.rejected, 0);
  const targetTotal = target * dossiers.length;
  const remainingTotal = dossiers.reduce((sum, dossier) => sum + dossier.remaining, 0);
  return {
    corpusId: storage.corpusId,
    auditedAt: new Date().toISOString(),
    acceptedTotal,
    rejectedTotal,
    targetTotal,
    remainingTotal,
    completionPercent: Math.min(100, Math.round((acceptedTotal / targetTotal) * 10000) / 100),
    ready: audit.passed && dossiers.every((dossier) => dossier.ready),
    splitCounts: audit.splitCounts,
    dossiers,
    auditFailures: audit.failures,
  };
}
