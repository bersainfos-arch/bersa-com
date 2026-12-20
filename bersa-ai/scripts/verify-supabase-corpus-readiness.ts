/**
 * Read-only, real-corpus gate for the BERSA-MICRO pilot.
 * Audits the persisted manifest, every record and its technical provenance,
 * then prepares the MICRO tokenizer and counts actual generated train,
 * validation and test examples. It never allocates model weights or writes artifacts.
 */
import { BERSA_CAPACITY_CANDIDATES } from "../model/capacity-planner";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER } from "../model/micro-pilot-config";
import { countBersaGeneratedAsyncExamples } from "../model/training-example-coverage";
import { prepareBersaStoredCorpusDataset } from "../model/stored-corpus-dataset";
import { assessBersaStoredCorpusAdmission } from "../model/stored-corpus-admission";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";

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
  // These separate thresholds mirror the actual MICRO runner. Failure here
  // defers training but never reverses the successful document admission.
  const trainingAdmissionOptions = {
    requiredDossierIds: Object.entries(admission.dossierCounts)
      .filter(([, count]) => count > 0).map(([dossierId]) => dossierId),
    minimumRecordsPerDossier: 1,
    minimumTrainingRecords: 1,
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
  // with a corpus that the actual training path will reject for low coverage.
  // Match the incremental MICRO runner: training coverage is required for general.
  // Other admitted dossiers remain included in held-out evaluation and partition checks.
  const requiredDossierIds = Object.entries(admission.dossierCounts)
    .filter(([, count]) => count > 0).map(([dossierId]) => dossierId);
  let generatedExamples = { total: 0, byDossier: {} as Record<string, number> };
  let validationExamples = 0;
  let testExamples = 0;
  let tokenizerPrepared = false;
  let everyDocumentHasOnePartition = false;
  let partitionAdjustments: readonly import("../model/dataset").BersaDatasetPartitionAdjustment[] = [];
  let datasetPreparationError: string | null = null;
  if (admission.passed) {
    try {
      const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
        ...admissionOptions,
        vocabularySize: micro.config.vocabularySize,
        sequenceLength: Math.min(micro.config.maximumSequenceLength, 64),
        stride: 8,
        // Internal, non-overlapping segments let a small corpus run a genuine
        // MICRO experiment without pretending it has independent source coverage.
        singleDocumentPilot: true,
        repairMissingEvaluationSplits: false,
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
        const validation = validationByRecord.has(id + "::pilot-validation");
        const test = testByRecord.has(id + "::pilot-test");
        // Long documents contribute three disjoint segments; short documents
        // remain train-only and are not copied into validation/test.
        return (train && validation && test) || (train && !validation && !test);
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
  const coverageReady = tokenizerPrepared
    && requiredDossierIds.length > 0
    && requiredDossierIds.every((dossierId) =>
      (generatedExamples.byDossier[dossierId] ?? 0) >= BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER)
    && validationExamples >= 1
    && testExamples >= 1
    && everyDocumentHasOnePartition;
  if (tokenizerPrepared) {
    for (const dossierId of requiredDossierIds) {
      if ((generatedExamples.byDossier[dossierId] ?? 0) < BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER) {
        trainingDeferrals.push("Aucun exemple d'entraînement exploitable dans le dossier " + dossierId + ".");
      }
    }
    if (validationExamples < 1) trainingDeferrals.push("Aucun exemple réel disponible pour la validation indépendante.");
    if (testExamples < 1) trainingDeferrals.push("Aucun exemple réel disponible pour le test indépendant.");
    if (!everyDocumentHasOnePartition) trainingDeferrals.push("Chaque document doit appartenir à une seule partition sans fuite entre train, validation et test.");
  }
  if (!tokenizerPrepared) trainingDeferrals.push("Préparation du tokenizer suspendue : l'admission technique du corpus n'est pas validée.");

  if (process.env['GITHUB_OUTPUT']) {
    const fs = await import("node:fs/promises");
    await fs.appendFile(process.env['GITHUB_OUTPUT'], "admission_passed=" + String(admission.passed) + "\ntraining_ready=" + String(coverageReady) + "\n");
  }
  process.stdout.write(JSON.stringify({
    status: !admission.passed ? "corpus-admission-rejected" : coverageReady
      ? "corpus-ready-for-incremental-micro-pilot" : "documents-admitted-training-deferred",
    corpusId,
    acceptedRecords: admission.acceptedRecords,
    rejectedRecords: admission.rejectedRecords,
    splitCounts: admission.splitCounts,
    dossierCounts: admission.dossierCounts,
    languageCountsByDossier: admission.languageCountsByDossier,
    generatedTrainingExamples: generatedExamples.total,
    generatedTrainingExamplesByDossier: generatedExamples.byDossier,
    requiredDossiers: requiredDossierIds,
    requiredTrainingExamplesTotal: requiredDossierIds.length,
    minimumTrainingExamplesPerDossier: BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER,
    minimumValidationExamples: 1,
    minimumTestExamples: 1,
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
