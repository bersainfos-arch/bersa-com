/**
 * Explicit, manually-triggered BERSA-MICRO pilot runner.
 * Corpus and all training outputs are read/written through private Supabase.
 * This script never activates the resulting candidate.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { assessBersaStoredCorpusAdmission, assertBersaStoredCorpusAdmitted } from "../model/stored-corpus-admission";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { createBersaTokenizerCheckpointAdapter } from "../model/tokenizer-training-checkpoint";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES, BERSA_MICRO_MINIMUM_TEST_EXAMPLES, parseBersaMicroPilotConfig } from "../model/micro-pilot-config";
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

  const storage = { prefix: "corpora", corpusId: pilot.corpusId };
  const store = getBersaServerSupabaseArtifactStore();
  // Discover populated dossiers from the durable manifest, then apply the
  // exact same French/train/validation/test admission gate as corpus preflight.
  const inventory = await assessBersaStoredCorpusAdmission(store, storage, {
    allowSingleDocumentPilot: true,
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 0,
    minimumValidationRecords: 0,
    minimumTestRecords: 0,
  });
  if (!inventory.passed) {
    throw new Error("BERSA corpus admission failed before pilot: " + inventory.failures.join(" "));
  }
  const populatedDossierIds = Object.entries(inventory.dossierCounts)
    .filter(([, count]) => count > 0).map(([dossierId]) => dossierId);
  if (populatedDossierIds.length === 0) {
    throw new Error("BERSA pilot requires at least one populated dossier.");
  }
  const allLanguagesByDossier = Object.fromEntries(
    populatedDossierIds.map((dossierId) => [
      dossierId,
      Object.keys(inventory.languageCountsByDossier[dossierId] ?? {})
        .filter((language) => (inventory.languageCountsByDossier[dossierId]?.[language] ?? 0) > 0),
    ]),
  );
  const requiredDossierIds = required("BERSA_TRAINING_REQUIRED_DOSSIERS").split(",").map((id) => id.trim()).filter(Boolean);
  if (requiredDossierIds.length === 0 || requiredDossierIds.some((id) => !populatedDossierIds.includes(id))) {
    throw new Error("BERSA pilot dossier selection is empty or does not match the admitted corpus.");
  }
  const requiredLanguagesByDossier = Object.fromEntries(requiredDossierIds.map((id) => [id, allLanguagesByDossier[id] ?? []]));
  // The durable manifest may not yet label all three partitions. The dataset
  // builder repairs missing held-out partitions by whole source groups below;
  // admission must therefore validate documents/languages, not stale split labels.
  await assertBersaStoredCorpusAdmitted(store, storage, {
    requiredDossierIds: populatedDossierIds,
    requiredLanguagesByDossier: allLanguagesByDossier,
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 0,
    minimumValidationRecords: 0,
    minimumTestRecords: 0,
  });

  process.stdout.write("[BERSA-MICRO] Corpus admis; préparation du tokenizer et des partitions.\n");
  const result = await trainAndRegisterBersaCandidateOnDedicatedStore({
    storage,
    config: micro.config,
    // Require only dossiers with real training examples; every admitted source remains in the dataset. Independent held-out
    // partitions are created and measured by the dataset builder below.
    // This is not a corpus-size cap; every admitted training example is consumed.
    requiredDossierIds,
    requiredLanguagesByDossier,
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 0,
    minimumValidationRecords: 0,
    minimumTestRecords: 0,
    minimumTrainingExamplesPerDossier: BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER,
    minimumValidationExamples: BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES,
    minimumTestExamples: BERSA_MICRO_MINIMUM_TEST_EXAMPLES,
    minimumFrenchTrainingExamples: 0,
    minimumFrenchValidationExamples: 0,
    minimumFrenchTestExamples: 0,
    maximumTokenizerArtifactBytes: pilot.maximumTokenizerArtifactBytes,
    // Match preflight and independent re-evaluation exactly. Never create
    // overlapping train/validation/test fragments from the same source.
    dataset: {
      sequenceLength: Math.min(micro.config.maximumSequenceLength, 512),
      stride: Math.min(micro.config.maximumSequenceLength, 256),
      // Persist BPE segment statistics and merge checkpoints per immutable candidate.
      // A retry of this exact version resumes tokenizer work instead of rebuilding it.
      tokenizerCheckpoint: createBersaTokenizerCheckpointAdapter(
        store, `training/tokenizers/corpus-${pilot.corpusId}`,
      ),
      singleDocumentPilot: false,
      repairMissingEvaluationSplits: true,
      minimumTrainingSourceGroups: 1,
      minimumValidationSourceGroups: 1,
      minimumTestSourceGroups: 1,
    },
    measureAvailableMemoryBytes: measureBersaNodeAvailableMemoryBytes,
    training: {
      checkpointPrefix: `training/checkpoints/${pilot.corpusId}/${pilot.versionId}`,
      epochs: pilot.epochs,
      onEpochSaved: (metrics, checkpointKey) => {
        process.stdout.write(JSON.stringify({
          event: "epoch-checkpoint-saved",
          epoch: metrics.epoch,
          examplesTrained: metrics.examplesTrained,
          trainingLoss: metrics.trainingLoss,
          validationLoss: metrics.validationLoss,
          optimizerStep: metrics.optimizerStep,
          checkpointKey,
        }) + "\n");
      },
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
    modelConfig: {
      vocabularySize: micro.config.vocabularySize,
      hiddenSize: micro.config.hiddenSize,
      layerCount: micro.config.layerCount,
      feedForwardSize: micro.config.feedForwardSize,
    },
    tokenizerVocabularySize: result.training.tokenizerVocabularySize,
    parameterCount: result.training.parameterCount,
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
