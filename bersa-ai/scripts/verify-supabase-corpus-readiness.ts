/**
 * Read-only, real-corpus gate for the BERSA-MICRO pilot.
 * Audits the persisted manifest, every record and the current PostgreSQL
 * rights ledger, then prepares the MICRO tokenizer and counts actual generated
 * training examples. It never allocates model weights or writes artifacts.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { assertBersaGeneratedAsyncExampleCoverage } from "../model/training-example-coverage";
import { prepareBersaStoredCorpusDataset } from "../model/stored-corpus-dataset";
import { assertBersaStoredCorpusAdmitted } from "../model/stored-corpus-admission";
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
  const admission = await assertBersaStoredCorpusAdmitted(store, storage, admissionOptions);
  await assertStoredCorpusRightsCurrent(
    store, storage, getServerBersaSourceRightsReviewRegistry(),
  );

  const micro = BERSA_CAPACITY_CANDIDATES.find(
    (candidate) => candidate.config.name === "BERSA-MICRO",
  );
  if (!micro) throw new Error("BERSA-MICRO capacity profile is not registered.");

  // Mirror the MICRO runner's vocabulary and context so readiness cannot pass
  // with a corpus that the actual training path will reject for low coverage.
  const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
    ...admissionOptions,
    vocabularySize: micro.config.vocabularySize,
    sequenceLength: micro.config.maximumSequenceLength,
  });
  const generatedExamples = await assertBersaGeneratedAsyncExampleCoverage([
    dataset.createTrainingExamples,
  ]);

  process.stdout.write(JSON.stringify({
    status: "corpus-ready-for-micro-pilot",
    corpusId,
    acceptedRecords: admission.acceptedRecords,
    rejectedRecords: admission.rejectedRecords,
    splitCounts: admission.splitCounts,
    dossierCounts: admission.dossierCounts,
    languageCountsByDossier: admission.languageCountsByDossier,
    generatedTrainingExamples: generatedExamples.total,
    generatedTrainingExamplesByDossier: generatedExamples.byDossier,
    requiredTrainingExamplesTotal: 10_000,
    minimumTrainingExamplesPerDossier: 1_000,
    currentRightsLedger: "verified-for-every-record",
    tokenizerPrepared: true,
    modelWeightsAllocated: false,
    trainingStarted: false,
    durableStore: "Supabase Storage",
  }) + "\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA corpus preflight failure.";
  process.stderr.write(`BERSA corpus preflight blocked: ${message}\n`);
  process.exitCode = 1;
});
