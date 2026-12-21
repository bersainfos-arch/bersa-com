/**
 * Read-only, real-corpus gate for the BERSA-MICRO pilot.
 * Audits the persisted manifest, every record and its technical provenance,
 * then prepares the MICRO tokenizer and counts actual generated train,
 * validation and test examples. It never allocates model weights or writes artifacts.
 * Its corpus-scoped tokenizer checkpoint is reused by the following training step.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES, BERSA_MICRO_MINIMUM_TEST_EXAMPLES, hasBersaMicroIndependentEvaluationCoverage, selectBersaMicroPilotDossiers } from "../model/micro-pilot-config";
import { countBersaGeneratedAsyncExamples } from "../model/training-example-coverage";
import { prepareBersaStoredCorpusDataset } from "../model/stored-corpus-dataset";
import { assessBersaStoredCorpusAdmission } from "../model/stored-corpus-admission";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { createBersaTokenizerCheckpointAdapter } from "../model/tokenizer-training-checkpoint";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required BERSA corpus preflight setting: ${name}.`);
  return value;
}

async function main(): Promise<void> {
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");
  const corpusId = required("BERSA_TRAINING_CORPUS_ID");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(corpusId)) {
    throw new Error("BERSA_TRAINING_CORPUS_ID must contain 3 to 80 safe characters.");
  }

  const store = getBersaServerSupabaseArtifactStore();
  const storage = { prefix: "corpora", corpusId };
  // Document admission is independent from pilot readiness. A single technically
  // valid document (or any dossier/group) must remain admitted even when it cannot
  // yet form independent train/validation/test partitions.
  const admissionOptions = {
    allowSingleDocumentPilot: true,
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 0,
    minimumValidationRecords: 0,
    minimumTestRecords: 0,
  } as const;
  const admission = await assessBersaStoredCorpusAdmission(store, storage, admissionOptions);
  // Evaluation partitions have no arbitrary volume quota: one or more examples
  // are enough to calculate diagnostics; every dossier remains included.
  const requiredDossierIds = Object.entries(admission.dossierCounts)
    .filter(([, count]) => count > 0).map(([dossierId]) => dossierId);
  const requiredLanguagesByDossier = Object.fromEntries(
    requiredDossierIds.map((dossierId) => [
      dossierId,
      Object.keys(admission.languageCountsByDossier[dossierId] ?? {})
        .filter((language) => (admission.languageCountsByDossier[dossierId]?.[language] ?? 0) > 0),
    ]),
  );
  const trainingAdmissionOptions = {
    requiredDossierIds,
    requiredLanguagesByDossier,
    minimumRecordsPerDossier: 1,
    // Partition labels in older manifests are not authoritative: the dataset
    // builder below repairs missing held-out splits by whole source groups.
    minimumTrainingRecords: 0,
    minimumValidationRecords: 0,
    minimumTestRecords: 0,
  } as const;
  const trainingAdmission = admission.passed
    ? await assessBersaStoredCorpusAdmission(store, storage, trainingAdmissionOptions)
    : null;
  const trainingDeferrals: string[] = [];
  const warnings: string[] = [];
  for (const diagnostic of admission.rejectionDiagnostics.slice(-5)) {
    const reasons = diagnostic.reasons.map((item) => item.reason + " (" + item.count + ")").join(" ; ");
    warnings.push("Source non admise " + diagnostic.dossierId + " du " + diagnostic.recordedAt + " : " + reasons);
  }
  const micro = BERSA_CAPACITY_CANDIDATES.find(
    (candidate) => candidate.config.name === "BERSA-MICRO",
  );
  if (!micro) throw new Error("BERSA-MICRO capacity profile is not registered.");

  // Mirror the MICRO runner's vocabulary and context so readiness cannot pass
  // with a corpus that the actual training path or independent validator will reject.
  // Every populated dossier participates in training; held-out splits must meet
  // the same independent-example thresholds before CPU weights are allocated.
  let generatedExamples = { total: 0, byDossier: {} as Record<string, number> };
  let validationExamples = 0;
  let testExamples = 0;
  let tokenizerPrepared = false;
  let everyDocumentHasOnePartition = false;
  let partitionAdjustments: readonly import("../model/dataset").BersaDatasetPartitionAdjustment[] = [];
  let datasetPreparationError: string | null = null;
  const evaluationSequenceLength = Math.min(micro.config.maximumSequenceLength, 256);
  if (admission.passed) {
    try {
      const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
        ...admissionOptions,
        requiredDossierIds,
        requiredLanguagesByDossier,
        minimumTrainingRecords: 1,
        minimumValidationRecords: 1,
        minimumTestRecords: 1,
        vocabularySize: micro.config.vocabularySize,
        sequenceLength: evaluationSequenceLength,
        stride: evaluationSequenceLength,
        // Persist the exact tokenizer prepared by this read-only readiness audit.
        // The subsequent training step reuses this corpus-scoped checkpoint.
        tokenizerCheckpoint: createBersaTokenizerCheckpointAdapter(
          store, `training/tokenizers/corpus-${corpusId}`,
        ),
        // Mirror the independent candidate validator: whole source groups are
        // held out; a document is never split across train/validation/test.
        singleDocumentPilot: false,
        repairMissingEvaluationSplits: true,
        minimumTrainingSourceGroups: 1,
        minimumValidationSourceGroups: 1,
        minimumTestSourceGroups: 1,
      });
      partitionAdjustments = dataset.partitionAdjustments;
      generatedExamples = await countBersaGeneratedAsyncExamples([dataset.createTrainingExamples]);
      validationExamples = (await countBersaGeneratedAsyncExamples([dataset.createValidationExamples])).total;
      testExamples = (await countBersaGeneratedAsyncExamples([dataset.createTestExamples])).total;
      const trainByRecord = new Set<string>();
      const validationByRecord = new Set<string>();
      const testByRecord = new Set<string>();
      for await (const example of dataset.createTrainingExamples()) trainByRecord.add(example.recordId);
      for await (const example of dataset.createValidationExamples()) validationByRecord.add(example.recordId);
      for await (const example of dataset.createTestExamples()) testByRecord.add(example.recordId);
      const sourceDocumentIds: string[] = [];
      for await (const record of dataset.readRecords()) sourceDocumentIds.push(record.id);
      everyDocumentHasOnePartition = sourceDocumentIds.length > 0 && sourceDocumentIds.every((id) => {
        const train = trainByRecord.has(id) || trainByRecord.has(id + "::pilot-train");
        const validation = validationByRecord.has(id) || validationByRecord.has(id + "::pilot-validation");
        const test = testByRecord.has(id) || testByRecord.has(id + "::pilot-test");
        // Every source document belongs to exactly one independent split.
        return Number(train) + Number(validation) + Number(test) === 1;
      });
      tokenizerPrepared = true;
    } catch (error) {
      datasetPreparationError = error instanceof Error ? error.message : "Préparation du jeu de données impossible.";
      trainingDeferrals.push("Préparation du jeu de données différée : " + datasetPreparationError);
    }
  }
  if (admission.passed && trainingAdmission && !trainingAdmission.passed) {
    trainingDeferrals.push(...trainingAdmission.failures.map((failure) => "Préparation du pilote différée : " + failure));
  }
  const pilotDossierIds = selectBersaMicroPilotDossiers(requiredDossierIds, generatedExamples.byDossier);
  const coverageReady = tokenizerPrepared
    && trainingAdmission?.passed === true
    && pilotDossierIds.length > 0
    && pilotDossierIds.every((dossierId) =>
      (generatedExamples.byDossier[dossierId] ?? 0) >= BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER)
    && everyDocumentHasOnePartition
    && hasBersaMicroIndependentEvaluationCoverage(validationExamples, testExamples);
  if (tokenizerPrepared) {
    for (const dossierId of requiredDossierIds) {
      if ((generatedExamples.byDossier[dossierId] ?? 0) < BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER) {
        trainingDeferrals.push("Aucun exemple d'entraînement exploitable dans le dossier " + dossierId + ".");
      }
    }
    if (!everyDocumentHasOnePartition) trainingDeferrals.push("Chaque document doit appartenir à une seule partition indépendante sans fuite entre train, validation et test.");
    if (validationExamples < BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES) {
      trainingDeferrals.push("Partition de validation vide : " + validationExamples + " / au moins un exemple.");
    }
    if (testExamples < BERSA_MICRO_MINIMUM_TEST_EXAMPLES) {
      trainingDeferrals.push("Partition de test vide : " + testExamples + " / au moins un exemple.");
    }
  }
  if (!tokenizerPrepared) trainingDeferrals.push("Préparation du tokenizer suspendue : l'admission technique du corpus n'est pas validée.");

  if (process.env['GITHUB_OUTPUT']) {
    const fs = await import("node:fs/promises");
    await fs.appendFile(process.env['GITHUB_OUTPUT'], "admission_passed=" + String(admission.passed) + "\ntraining_ready=" + String(coverageReady) + "\npilot_dossier_ids=" + pilotDossierIds.join(",") + "\n");
  }
  process.stdout.write(JSON.stringify({
    status: !admission.passed ? "corpus-admission-rejected" : coverageReady
      ? "corpus-ready-for-training" : "documents-admitted-training-deferred",
    corpusId,
    acceptedRecords: admission.acceptedRecords,
    rejectedRecords: admission.rejectedRecords,
    splitCounts: admission.splitCounts,
    dossierCounts: admission.dossierCounts,
    languageCountsByDossier: admission.languageCountsByDossier,
    generatedTrainingExamples: generatedExamples.total,
    generatedTrainingExamplesByDossier: generatedExamples.byDossier,
    requiredDossiers: requiredDossierIds,
    requiredTrainingExamplesTotal: pilotDossierIds.length,
    pilotDossiers: pilotDossierIds,
    minimumTrainingExamplesPerDossier: BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER,
    minimumValidationExamples: BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES,
    minimumTestExamples: BERSA_MICRO_MINIMUM_TEST_EXAMPLES,
    generatedValidationExamples: validationExamples,
    generatedTestExamples: testExamples,
    everyDocumentHasOnePartition,
    partitionAdjustments,
    trainingCoverageReady: coverageReady,
    admissionPassed: admission.passed,
    admissionFailures: admission.failures,
    trainingAdmissionFailures: trainingAdmission?.failures ?? [],
    rejectionDiagnostics: admission.rejectionDiagnostics,
    tokenizerPrepared,
    blockers: [...new Set(admission.failures)],
    trainingDeferrals: [...new Set(trainingDeferrals)],
    datasetPreparationError,
    warnings: [...new Set(warnings)],
    modelWeightsAllocated: false,
    trainingStarted: false,
    durableStore: "Supabase Storage",
  }) + "\n");
  if (!admission.passed) {
    process.stderr.write("BERSA corpus admission failed: review the JSON diagnostics.\n");
    process.exitCode = 1;
  } else if (!coverageReady) {
    process.stderr.write("BERSA documents are admitted; pilot training is deferred until sufficient independent coverage exists.\n");
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA corpus preflight failure.";
  process.stderr.write(`BERSA corpus preflight blocked: ${message}\n`);
  process.exitCode = 1;
});
