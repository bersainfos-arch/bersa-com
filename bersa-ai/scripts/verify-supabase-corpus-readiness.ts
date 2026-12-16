/**
 * Read-only, real-corpus gate for the BERSA-MICRO pilot.
 * Audits the persisted manifest, every record and the current PostgreSQL
 * rights ledger without creating a tokenizer, allocating model weights or
 * writing checkpoints/artifacts.
 */
import { assertBersaStoredCorpusAdmitted } from "../model/stored-corpus-admission";
import { assertStoredCorpusRightsCurrent } from "../model/stored-corpus-training";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "../model/source-rights-review-registry.server";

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
  const admission = await assertBersaStoredCorpusAdmitted(store, storage, {
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 1,
    minimumValidationRecords: 1,
    minimumTestRecords: 1,
    requiredLanguagesByDossier: {
      general: ["fr"], education: ["fr"], science: ["fr"], mathematics: ["fr"],
      "law-governance": ["fr"], "history-culture": ["fr"], technology: ["fr"],
      "economy-development": ["fr"], health: ["fr"], environment: ["fr"],
    },
  });
  await assertStoredCorpusRightsCurrent(
    store, storage, getServerBersaSourceRightsReviewRegistry(),
  );

  process.stdout.write(JSON.stringify({
    status: "corpus-ready-for-micro-pilot",
    corpusId,
    acceptedRecords: admission.acceptedRecords,
    rejectedRecords: admission.rejectedRecords,
    splitCounts: admission.splitCounts,
    dossierCounts: admission.dossierCounts,
    languageCountsByDossier: admission.languageCountsByDossier,
    currentRightsLedger: "verified-for-every-record",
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
