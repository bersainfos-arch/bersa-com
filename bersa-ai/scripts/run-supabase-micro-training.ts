/**
 * Explicit, manually-triggered BERSA-MICRO pilot runner.
 * Corpus and all training outputs are read/written through private Supabase.
 * This script never activates the resulting candidate.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, parseBersaMicroPilotConfig } from "../model/micro-pilot-config";
import { trainAndRegisterBersaCandidateOnDedicatedStore } from "../model/stored-corpus-training.server";
import { measureBersaNodeAvailableMemoryBytes } from "../src/node-memory-budget.server";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required BERSA pilot setting: ${name}.`);
  return value;
}

async function main(): Promise<void> {
  // The Supabase server client validates its own credentials. The private
  // BERSA-LM bucket defaults to bersa-lm-storage; no bucket secret is needed.
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");

  const pilot = parseBersaMicroPilotConfig({
    corpusId: required("BERSA_TRAINING_CORPUS_ID"),
    versionId: process.env['BERSA_TRAINING_VERSION_ID']?.trim()
      || (process.env['GITHUB_RUN_ID']
        ? `micro-${process.env["GITHUB_RUN_ID"]}-${process.env['GITHUB_RUN_ATTEMPT'] || "1"}`
        : required("BERSA_TRAINING_VERSION_ID")),
    epochs: Number(required("BERSA_TRAINING_EPOCHS")),
    maximumTokenizerArtifactBytes: Number(required("BERSA_TRAINING_MAX_TOKENIZER_BYTES")),
  });
  const micro = BERSA_CAPACITY_CANDIDATES.find((candidate) => candidate.config.name === "BERSA-MICRO");
  if (!micro) throw new Error("BERSA-MICRO capacity profile is not registered.");

  const result = await trainAndRegisterBersaCandidateOnDedicatedStore({
    storage: { prefix: "corpora", corpusId: pilot.corpusId },
    config: micro.config,
    // Incremental pilot: every technically validated source document is included.
    // Each document keeps its preassigned train, validation or test partition;
    // no source is split across partitions and no document-count cap is applied.
    requiredDossierIds: ["general"],
    requiredLanguagesByDossier: { general: [] },
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 1,
    minimumValidationRecords: 0,
    minimumTrainingExamplesPerDossier: BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER,
    minimumValidationExamples: 100,
    minimumTestExamples: 100,
    minimumTestRecords: 0,
    minimumFrenchTrainingExamples: 0,
    minimumFrenchValidationExamples: 0,
    minimumFrenchTestExamples: 0,
    maximumTokenizerArtifactBytes: pilot.maximumTokenizerArtifactBytes,
    // A 256-token training window is a practical first CPU pilot; the model
    // retains the full 2,048-token inference context and shared vocabulary.
    dataset: {
      sequenceLength: Math.min(micro.config.maximumSequenceLength, 256),
      // Use the corpus' real held-out partitions; never split one source across all three.
      singleDocumentPilot: false,
      // When the durable corpus has no held-out partitions, move whole canonical source groups out of train.
      // This keeps every document intact and prevents URL-level leakage between train/validation/test.
      repairMissingEvaluationSplits: true,
      minimumValidationSourceGroups: 1,
      minimumTestSourceGroups: 1,
      minimumTrainingSourceGroups: 1,
    },
    measureAvailableMemoryBytes: measureBersaNodeAvailableMemoryBytes,
    training: {
      checkpointPrefix: `training/checkpoints/${pilot.corpusId}/${pilot.versionId}`,
      epochs: pilot.epochs,
    },
    candidate: {
      versionId: pilot.versionId,
      artifactPrefix: `model/artifacts/BERSA-MICRO/${pilot.versionId}`,
      shardBytes: 4 * 1024 * 1024,
    },
  });

  process.stdout.write(JSON.stringify({
    status: "candidate-registered-source-corpus-retained",
    versionId: result.version.versionId,
    modelName: result.version.modelName,
    candidateStatus: result.version.status,
    completedEpochs: result.training.history.length,
    corpusFingerprint: result.training.corpusFingerprint,
    trainingExamplesPerEpoch: result.training.history.map((item) => item.examplesTrained),
    heldOutTest: result.trainingReport.heldOutTest,
    activationRequired: result.activationRequired,
    persistentStore: "Supabase Storage",
    sourceCorpus: "retained-until-independent-validation-and-activation",
    partitionAdjustments: result.training.partitionAdjustments,
  }) + "\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA pilot failure.";
  process.stderr.write(`BERSA Supabase MICRO pilot blocked/failed: ${message}\n`);
  process.exitCode = 1;
});
