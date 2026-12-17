/**
 * Read-only, real-corpus gate for the BERSA-MICRO pilot.
 * Audits the persisted manifest, every record and the current PostgreSQL
 * rights ledger, then prepares the MICRO tokenizer and counts actual generated
 * training examples. It never allocates model weights or writes artifacts.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import {
  BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
  BERSA_MIN_TOTAL_TRAINING_EXAMPLES,
  countBersaGeneratedAsyncExamples,
} from "../model/training-example-coverage";
import { prepareBersaStoredCorpusDataset } from "../model/stored-corpus-dataset";
import { assessBersaStoredCorpusAdmission } from "../model/stored-corpus-admission";
import { assertStoredCorpusRightsCurrent } from "../model/stored-corpus-training";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "../model/source-rights-review-registry.server";
import { BERSA_TRAINING_DOSSIERS } from "../model/training-dossiers";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required BERSA corpus preflight setting: ${name}.`);
  return value;
}

async function main(): Promise<void> {
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");
  required("BERSA_AI_STORAGE_BUCKET");
  const corpusId = required("BERSA_TRAINING_CORPUS_ID");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(corpusId)) {
    throw new Error("BERSA_TRAINING_CORPUS_ID must contain 3 to 80 safe characters.");
  }

  const store = getBersaServerSupabaseArtifactStore();
  const storage = { prefix: "corpora", corpusId };
  const admissionOptions = {
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 1,
    minimumValidationRecords: 1,
    minimumTestRecords: 1,
    requiredLanguagesByDossier: Object.fromEntries(
      BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, ["fr"]]),
    ),
  } as const;
  const admission = await assessBersaStoredCorpusAdmission(store, storage, admissionOptions);
  const blockers = [...admission.failures];
  let rightsReviewPassed = false;
  try {
    await assertStoredCorpusRightsCurrent(
      store, storage, getServerBersaSourceRightsReviewRegistry(),
    );
    rightsReviewPassed = true;
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Validation actuelle des droits impossible.");
  }

  const micro = BERSA_CAPACITY_CANDIDATES.find(
    (candidate) => candidate.config.name === "BERSA-MICRO",
  );
  if (!micro) throw new Error("BERSA-MICRO capacity profile is not registered.");

  // Mirror the MICRO runner's vocabulary and context so readiness cannot pass
  // with a corpus that the actual training path will reject for low coverage.
  let generatedExamples = {
    total: 0,
    byDossier: Object.fromEntries(BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, 0])) as Record<string, number>,
  };
  let tokenizerPrepared = false;
  if (admission.passed && rightsReviewPassed) {
    const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
      ...admissionOptions,
      vocabularySize: micro.config.vocabularySize,
      sequenceLength: micro.config.maximumSequenceLength,
    });
    generatedExamples = await countBersaGeneratedAsyncExamples([
      dataset.createTrainingExamples,
    ]);
    tokenizerPrepared = true;
  }
  const coverageReady = tokenizerPrepared
    && generatedExamples.total >= BERSA_MIN_TOTAL_TRAINING_EXAMPLES
    && BERSA_TRAINING_DOSSIERS.every((dossier) =>
      (generatedExamples.byDossier[dossier.id] ?? 0) >= BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
    );
  if (!coverageReady && tokenizerPrepared) blockers.push("Couverture des exemples générés insuffisante pour BERSA-MICRO.");
  if (!tokenizerPrepared) blockers.push("Préparation du tokenizer suspendue : admission et droits non validés.");

  process.stdout.write(JSON.stringify({
    status: coverageReady ? "corpus-ready-for-micro-pilot" : "corpus-audit-blocked",
    corpusId,
    acceptedRecords: admission.acceptedRecords,
    rejectedRecords: admission.rejectedRecords,
    splitCounts: admission.splitCounts,
    dossierCounts: admission.dossierCounts,
    languageCountsByDossier: admission.languageCountsByDossier,
    generatedTrainingExamples: generatedExamples.total,
    generatedTrainingExamplesByDossier: generatedExamples.byDossier,
    requiredTrainingExamplesTotal: BERSA_MIN_TOTAL_TRAINING_EXAMPLES,
    minimumTrainingExamplesPerDossier: BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
    trainingCoverageReady: coverageReady,
    admissionPassed: admission.passed,
    admissionFailures: admission.failures,
    currentRightsLedger: rightsReviewPassed ? "verified-for-every-record" : "not-verified",
    tokenizerPrepared,
    blockers: [...new Set(blockers)],
    modelWeightsAllocated: false,
    trainingStarted: false,
    durableStore: "Supabase Storage",
  }) + "\n");
  if (!coverageReady || !admission.passed || !rightsReviewPassed) {
    process.stderr.write("BERSA training remains blocked: review the JSON blockers before any training attempt.\n");
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA corpus preflight failure.";
  process.stderr.write(`BERSA corpus preflight blocked: ${message}\n`);
  process.exitCode = 1;
});
