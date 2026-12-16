/**
 * End-to-end preparation gate for the ten BERSA training dossiers.
 * Parses JSONL, checks provenance/rights, deduplicates and measures coverage.
 * It deliberately does not allocate model weights or start training.
 */
import { prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import {
  assessBersaCorpusCoverage,
  BERSA_TRAINING_DOSSIERS,
  type BersaCorpusCoverageReport,
} from "./training-dossiers";
import {
  importBersaDossierJsonlBatch,
  type BersaJsonlImportIssue,
} from "./dossier-jsonl";

export interface BersaDossierCorpusPreparation {
  readonly dossiers: Readonly<Record<string, readonly CorpusInputRecord[]>>;
  readonly acceptedRecords: number;
  readonly rejectedRecords: number;
  readonly importIssues: readonly {
    readonly dossierId: string;
    readonly issue: BersaJsonlImportIssue;
  }[];
  readonly coverage: BersaCorpusCoverageReport;
  readonly readyForFullTraining: boolean;
}

/**
 * Converts folder JSONL payloads into a rights-screened, deduplicated corpus.
 * A dossier source record is counted only after preparation accepts it.
 * Generated next-token example coverage is enforced separately by the
 * training-example-coverage gate; source-record counts are not example counts.
 */
export function prepareBersaDossierCorpusJsonl(
  sources: Readonly<Record<string, string>>,
  minimumPerDossier?: number,
): BersaDossierCorpusPreparation {
  const imported = importBersaDossierJsonlBatch(sources);
  const dossierInputs: Record<string, CorpusInputRecord[]> = {};
  const allInputs: CorpusInputRecord[] = [];
  const importIssues: Array<{ dossierId: string; issue: BersaJsonlImportIssue }> = [];

  for (const result of imported) {
    dossierInputs[result.dossierId] = [...result.records];
    allInputs.push(...result.records);
    for (const issue of result.issues) importIssues.push({ dossierId: result.dossierId, issue });
  }

  const prepared = prepareTrainingCorpus(allInputs);
  const coverage = assessBersaCorpusCoverage(prepared.records, minimumPerDossier);
  const dossiers = Object.fromEntries(
    BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, dossierInputs[dossier.id] ?? []]),
  );

  return {
    dossiers,
    acceptedRecords: prepared.records.length,
    rejectedRecords: prepared.rejected.length,
    importIssues,
    coverage,
    readyForFullTraining: coverage.ready
      && importIssues.length === 0
      && prepared.rejected.length === 0,
  };
}
