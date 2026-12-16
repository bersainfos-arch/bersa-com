/**
 * Explicit, manually-triggered BERSA-MICRO pilot runner.
 * Corpus and all training outputs are read/written through private Supabase.
 * This script never activates the resulting candidate.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { parseBersaMicroPilotConfig } from "../model/micro-pilot-config";
import { BERSA_TRAINING_DOSSIERS } from "../model/training-dossiers";
import { trainAndRegisterBersaCandidateOnDedicatedStore } from "../model/stored-corpus-training.server";
import { measureBersaNodeAvailableMemoryBytes } from "../src/node-memory-budget.server";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required BERSA pilot setting: ${name}.`);
  return value;
}

async function main(): Promise<void> {
  if (required("BERSA_CONFIRM_RIGHTS_REVIEWED") !== "true") {
    throw new Error("Pilot blocked: an authorized human must confirm that every source has current training rights approval in Supabase.");
  }
  // The Supabase server client validates its own credentials. Check the dedicated
  // bucket setting here so a misconfigured run stops before corpus access.
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");
  required("BERSA_AI_STORAGE_BUCKET");

  const pilot = parseBersaMicroPilotConfig({
    corpusId: required("BERSA_TRAINING_CORPUS_ID"),
    versionId: required("BERSA_TRAINING_VERSION_ID"),
    epochs: Number(required("BERSA_TRAINING_EPOCHS")),
    maximumTrainingExamplesPerEpoch: Number(required("BERSA_TRAINING_MAX_EXAMPLES")),
    maximumTokenizerArtifactBytes: Number(required("BERSA_TRAINING_MAX_TOKENIZER_BYTES")),
  });
  const micro = BERSA_CAPACITY_CANDIDATES.find((candidate) => candidate.config.name === "BERSA-MICRO");
  if (!micro) throw new Error("BERSA-MICRO capacity profile is not registered.");

  const result = await trainAndRegisterBersaCandidateOnDedicatedStore({
    storage: { prefix: "corpora", corpusId: pilot.corpusId },
    config: micro.config,
    // Source-record admission: at least one reviewed French record per dossier.
    // The separate generated-example gate still requires 1,000 TRAIN examples
    // per dossier before any model weights are allocated.
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 1,
    minimumValidationRecords: 1,
    minimumTestRecords: 1,
    requiredLanguagesByDossier: Object.fromEntries(
      BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, ["fr"]]),
    ),
    maximumTokenizerArtifactBytes: pilot.maximumTokenizerArtifactBytes,
    measureAvailableMemoryBytes: measureBersaNodeAvailableMemoryBytes,
    training: {
      checkpointPrefix: `training/checkpoints/${pilot.corpusId}/${pilot.versionId}`,
      epochs: pilot.epochs,
      maximumTrainingExamplesPerEpoch: pilot.maximumTrainingExamplesPerEpoch,
    },
    candidate: {
      versionId: pilot.versionId,
      artifactPrefix: `model/artifacts/BERSA-MICRO/${pilot.versionId}`,
      shardBytes: 4 * 1024 * 1024,
    },
  });

  process.stdout.write(JSON.stringify({
    status: "candidate-registered",
    versionId: result.version.versionId,
    modelName: result.version.modelName,
    candidateStatus: result.version.status,
    completedEpochs: result.training.history.length,
    corpusFingerprint: result.training.corpusFingerprint,
    trainingExamplesPerEpochCap: pilot.maximumTrainingExamplesPerEpoch,
    heldOutTest: result.trainingReport.heldOutTest,
    activationRequired: result.activationRequired,
    persistentStore: "Supabase Storage",
  }) + "\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA pilot failure.";
  process.stderr.write(`BERSA Supabase MICRO pilot blocked/failed: ${message}\n`);
  process.exitCode = 1;
});
