import { createHash } from "node:crypto";
import { BERSA_MICRO_CONFIG, countBersaParameters } from "../model/architecture";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES, BERSA_MICRO_MINIMUM_TEST_EXAMPLES } from "../model/micro-pilot-config";
import { decodeBersaArtifactManifest, verifyBersaArtifactShards } from "../model/artifact-store";
import { createServerBersaModelVersionRegistry } from "../model/model-version-registry.server";
import type { BersaModelValidationReport, BersaModelVersionRecord } from "../model/model-version-registry";
import type { BersaCandidateTrainingReport } from "../model/candidate-training-report";
import { getBersaServerSupabaseArtifactStore } from "../model/supabase-artifact-store.server";
import { decodeBersaTokenizer } from "../model/tokenizer-checkpoint";
import type { BersaTokenizerCheckpointAdapter, BersaTokenizerTrainingCheckpoint } from "../model/tokenizer";
import { decodeBersaTrainingCheckpoint } from "../model/training-checkpoint";
import { GradientTape } from "../model/autograd";
import { prepareBersaStoredCorpusDataset } from "../model/stored-corpus-dataset";
import { assessBersaStoredCorpusAdmission } from "../model/stored-corpus-admission";
import { evaluateBersaAsyncExamplesWithGroups } from "../model/streaming-durable-training";
import { assertBersaGeneratedAsyncExampleCoverage } from "../model/training-example-coverage";
import { assessBersaModelQuality } from "../model/model-quality-gate";
import { parseBersaModelQualityPolicy } from "../model/model-quality-policy-config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing required BERSA validation setting: " + name + ".");
  return value;
}

function parseJson<T>(bytes: Uint8Array, label: string): T {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as T;
  } catch {
    throw new Error("Invalid JSON in persisted BERSA " + label + ".");
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function closeEnough(actual: number, expected: number): boolean {
  return Number.isFinite(actual) && Number.isFinite(expected)
    && Math.abs(actual - expected) <= Math.max(1e-4, Math.abs(expected) * 1e-5);
}

async function requiredBytes(store: ReturnType<typeof getBersaServerSupabaseArtifactStore>, key: string): Promise<Uint8Array> {
  const bytes = await store.get(key);
  if (!bytes) throw new Error("Missing persisted BERSA validation artifact: " + key + ".");
  return bytes;
}

async function main(): Promise<void> {
  required("SUPABASE_URL");
  required("SUPABASE_SERVICE_ROLE_KEY");
  const corpusId = required("BERSA_TRAINING_CORPUS_ID");
  const versionId = process.env["BERSA_TRAINING_VERSION_ID"]?.trim()
    || (process.env["GITHUB_RUN_ID"]
      ? "micro-" + process.env["GITHUB_RUN_ID"] + "-" + (process.env["GITHUB_RUN_ATTEMPT"] || "1")
      : required("BERSA_TRAINING_VERSION_ID"));
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(corpusId)
    || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(versionId)) {
    throw new Error("BERSA corpus and version identifiers are invalid.");
  }

  const store = getBersaServerSupabaseArtifactStore();
  const versionBytes = await requiredBytes(store, "model-versions/" + versionId + "/version.json");
  const version = parseJson<BersaModelVersionRecord>(versionBytes, "model version record");
  const artifactPrefix = "model/artifacts/BERSA-MICRO/" + versionId;
  if (version.format !== "BERSA-MODEL-VERSION" || version.schemaVersion !== 1
    || version.versionId !== versionId || version.modelName !== "BERSA-MICRO"
    || (version.status !== "candidate" && version.status !== "validated") || version.artifactPrefix !== artifactPrefix
    || version.artifactManifestKey !== artifactPrefix + "/manifest.json"
    || version.trainingReportKey !== artifactPrefix + "/training-report.json"
    || !version.trainingReportSha256 || !version.artifactManifestSha256 || !version.tokenizerSha256) {
    throw new Error("BERSA validation accepts only a complete, immutable MICRO candidate.");
  }

  const manifestBytes = await requiredBytes(store, version.artifactManifestKey);
  if (sha256(manifestBytes) !== version.artifactManifestSha256) {
    throw new Error("BERSA artifact manifest checksum changed; independent validation stopped.");
  }
  const manifest = decodeBersaArtifactManifest(manifestBytes);
  const expectedParameters = countBersaParameters(BERSA_MICRO_CONFIG).total;
  if (manifest.modelName !== "BERSA-MICRO" || manifest.totalParameterCount !== expectedParameters) {
    throw new Error(
      "BERSA artifact manifest does not match the current MICRO architecture: model="
      + manifest.modelName + ", parameters=" + manifest.totalParameterCount
      + ", expectedParameters=" + expectedParameters + ".",
    );
  }
  await verifyBersaArtifactShards(store, version.artifactPrefix, manifestBytes);

  const reportBytes = await requiredBytes(store, version.trainingReportKey);
  if (sha256(reportBytes) !== version.trainingReportSha256) {
    throw new Error("BERSA candidate training report checksum changed; independent validation stopped.");
  }
  const trainingReport = parseJson<BersaCandidateTrainingReport>(reportBytes, "candidate training report");
  if (trainingReport.format !== "BERSA-CANDIDATE-TRAINING-REPORT"
    || trainingReport.schemaVersion !== 1
    || trainingReport.evaluationStatus !== "requires-independent-review"
    || trainingReport.modelName !== "BERSA-MICRO"
    || trainingReport.parameterCount !== expectedParameters
    || trainingReport.vocabularySize !== BERSA_MICRO_CONFIG.vocabularySize
    || !/^[a-f0-9]{16}$/.test(trainingReport.corpusFingerprint)
    || !Number.isSafeInteger(trainingReport.completedEpochs) || trainingReport.completedEpochs < 1) {
    throw new Error("BERSA candidate report does not match the MICRO architecture or admitted corpus.");
  }

  const tokenizerKey = artifactPrefix + "/tokenizer.json";
  const tokenizerBytes = await requiredBytes(store, tokenizerKey);
  if (sha256(tokenizerBytes) !== version.tokenizerSha256) {
    throw new Error("BERSA tokenizer checksum changed; independent validation stopped.");
  }
  const tokenizer = decodeBersaTokenizer(tokenizerBytes);
  if (tokenizer.tokens.length !== BERSA_MICRO_CONFIG.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary does not match the MICRO model.");
  }

  const checkpointPrefix = "training/checkpoints/" + corpusId + "/" + versionId + "/" + trainingReport.corpusFingerprint;
  const journalBytes = await requiredBytes(store, checkpointPrefix + "/latest.json");
  const journal = parseJson<{
    format: string;
    version: number;
    completedEpoch: number;
    optimizerStep: number;
    checkpointKey: string;
  }>(journalBytes, "training checkpoint journal");
  if (journal.format !== "BERSA-TRAINING-JOURNAL" || journal.version !== 1
    || journal.completedEpoch !== trainingReport.completedEpochs
    || !Number.isSafeInteger(journal.optimizerStep) || journal.optimizerStep < 1
    || typeof journal.checkpointKey !== "string"
    || !journal.checkpointKey.startsWith(checkpointPrefix + "/epoch-")
    || !journal.checkpointKey.endsWith(".bersackp")) {
    throw new Error("BERSA persisted training journal does not match the candidate report.");
  }
  const checkpointBytes = await requiredBytes(store, journal.checkpointKey);
  if (checkpointBytes.byteLength > 64 * 1024 * 1024) {
    throw new Error("BERSA training checkpoint exceeds the independent validation memory ceiling.");
  }

  const tape = new GradientTape();
  try {
    const restored = decodeBersaTrainingCheckpoint(checkpointBytes, BERSA_MICRO_CONFIG, tape);
    if (restored.completedEpoch !== trainingReport.completedEpochs
      || restored.optimizerState.step !== journal.optimizerStep) {
      throw new Error("BERSA checkpoint weights and training journal are inconsistent.");
    }

    const tokenizerCheckpoint: BersaTokenizerCheckpointAdapter = {
      load: async (): Promise<BersaTokenizerTrainingCheckpoint> => ({
        formatVersion: 1,
        // The tokenizer checkpoint fingerprints the chat-formatted training stream, not the raw corpus manifest.
        corpusFingerprint: trainingReport.corpusFingerprint + ":chat-format-v1",
        vocabularyLimit: BERSA_MICRO_CONFIG.vocabularySize,
        merges: tokenizer.merges,
      }),
      save: async () => undefined,
    };
    const sequenceLength = Math.min(BERSA_MICRO_CONFIG.maximumSequenceLength, 256);
    const storage = { prefix: "corpora", corpusId };
    const inventory = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    if (!inventory.passed) {
      throw new Error("BERSA corpus admission changed or failed before independent validation: " + inventory.failures.join(" "));
    }
    const populatedDossierIds = Object.entries(inventory.dossierCounts)
      .filter(([, count]) => count > 0).map(([dossierId]) => dossierId);
    // Re-evaluation must reproduce the exact held-out groups recorded by this
    // immutable candidate, not a newer corpus-wide pilot selection.
    const requiredDossierIds = trainingReport.finalValidation.dossiers.map((group) => group.id).sort();
    if (requiredDossierIds.length === 0 || requiredDossierIds.some((id) => !populatedDossierIds.includes(id))) {
      throw new Error("BERSA candidate validation dossier selection does not match its admitted corpus.");
    }
    const requiredLanguages = trainingReport.finalValidation.languages.map((group) => group.id);
    const requiredLanguagesByDossier = Object.fromEntries(
      requiredDossierIds.map((dossierId) => [
        dossierId,
        Object.keys(inventory.languageCountsByDossier[dossierId] ?? {})
          .filter((language) => requiredLanguages.includes(language)
            && (inventory.languageCountsByDossier[dossierId]?.[language] ?? 0) > 0),
      ]),
    );
    const dataset = await prepareBersaStoredCorpusDataset(store, storage, {
      requiredDossierIds,
      requiredLanguagesByDossier,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 1,
      // Persisted split labels may be incomplete: the dataset builder below
      // repairs missing held-out partitions by whole canonical source groups.
      // Requiring pre-existing validation/test rows here blocks that repair
      // before it can run and makes the independent validator disagree with
      // the training runner and corpus preflight.
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
      vocabularySize: BERSA_MICRO_CONFIG.vocabularySize,
      sequenceLength,
      stride: sequenceLength,
      tokenizerCheckpoint,
      singleDocumentPilot: false,
      repairMissingEvaluationSplits: true,
      minimumValidationSourceGroups: 1,
      minimumTestSourceGroups: 1,
      minimumTrainingSourceGroups: 1,
    });
    await assertBersaGeneratedAsyncExampleCoverage(
      [dataset.createTrainingExamples], BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, requiredDossierIds,
    );
    if (dataset.manifestFingerprint !== trainingReport.corpusFingerprint) {
      throw new Error("BERSA corpus changed after candidate training; validation refused.");
    }
    if (dataset.tokenizer.tokens.length !== tokenizer.tokens.length
      || dataset.tokenizer.tokens.some((token, index) => token !== tokenizer.tokens[index])
      || JSON.stringify(dataset.tokenizer.merges) !== JSON.stringify(tokenizer.merges)) {
      throw new Error("BERSA tokenizer cannot be reproduced from the admitted training split.");
    }

    const validation = await evaluateBersaAsyncExamplesWithGroups(
      dataset.createValidationExamples(), BERSA_MICRO_CONFIG, restored.weights,
    );
    const test = await evaluateBersaAsyncExamplesWithGroups(
      dataset.createTestExamples(), BERSA_MICRO_CONFIG, restored.weights,
    );
    const validationReportExamples = trainingReport.finalValidation.languages.reduce(
      (total, group) => total + group.examples, 0,
    );
    const validationLanguageIds = trainingReport.finalValidation.languages.map((group) => group.id).sort();
    const validationDossierIds = trainingReport.finalValidation.dossiers.map((group) => group.id).sort();
    const actualLanguageIds = validation.byLanguage.map((group) => group.groupId).sort();
    const actualDossierIds = validation.byDossier.map((group) => group.groupId).sort();
    if (validation.overall.examples !== validationReportExamples
      || validation.overall.examples < BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES
      || test.overall.examples < BERSA_MICRO_MINIMUM_TEST_EXAMPLES
      || validation.overall.perplexity === null
      || test.overall.perplexity === null
      || !closeEnough(validation.overall.loss, trainingReport.finalValidation.loss)
      || !closeEnough(validation.overall.perplexity, trainingReport.finalValidation.perplexity)
      || !closeEnough(test.overall.loss, trainingReport.heldOutTest.loss)
      || !closeEnough(test.overall.perplexity, trainingReport.heldOutTest.perplexity)
      || test.overall.examples !== trainingReport.heldOutTest.examples
      || JSON.stringify(validationLanguageIds) !== JSON.stringify(actualLanguageIds)
      || JSON.stringify(validationDossierIds) !== JSON.stringify(actualDossierIds)) {
      throw new Error(
        "BERSA candidate failed independent evaluation: validation=" + validation.overall.examples
        + " examples / perplexity " + String(validation.overall.perplexity)
        + ", test=" + test.overall.examples + " examples / perplexity " + String(test.overall.perplexity)
        + ". Non-empty held-out partitions and exact reproducibility are required; loss/perplexity are reported as diagnostics without arbitrary quality cutoffs.",
      );
    }

    const qualityPolicy = parseBersaModelQualityPolicy(process.env);
    const qualityAssessment = qualityPolicy ? assessBersaModelQuality({
      overall: {
        loss: validation.overall.loss,
        perplexity: validation.overall.perplexity,
        examplesEvaluated: validation.overall.examples,
        tokenCount: validation.overall.tokens,
      },
      languageMetrics: validation.byLanguage,
      dossierMetrics: validation.byDossier,
      policy: qualityPolicy,
    }) : null;
    const validationReport: BersaModelValidationReport = {
      passed: true,
      promotionEligible: qualityAssessment?.passed === true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: validation.overall.examples,
      validationLoss: validation.overall.loss,
      validationPerplexity: validation.overall.perplexity,
      languageCoverage: actualLanguageIds,
      dossierCoverage: actualDossierIds,
      notes: qualityAssessment?.report.notes
        || "Integrity and reproducibility passed; no research-team model-quality policy was configured.",
    };
    const validated = await createServerBersaModelVersionRegistry(store).validate(versionId, validationReport);
    process.stdout.write(JSON.stringify({
      status: "independent-validation-passed-candidate-not-activated",
      versionId: validated.versionId,
      modelName: validated.modelName,
      candidateStatus: validated.status,
      validationExamples: validation.overall.examples,
      validationPerplexity: validation.overall.perplexity,
      testExamples: test.overall.examples,
      testPerplexity: test.overall.perplexity,
      languageCoverage: actualLanguageIds,
      dossierCoverage: actualDossierIds,
      activationRequired: true,
      promotionEligible: qualityAssessment?.passed === true,
      qualityGate: qualityAssessment ? (qualityAssessment.passed ? "passed" : "failed") : "not-configured",
      qualityGateFailures: qualityAssessment?.failures ?? ["No explicit research-team quality policy configured."],
    }) + "\n");
  } finally {
    tape.release();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown BERSA validation failure.";
  process.stderr.write("BERSA independent MICRO validation blocked/failed: " + message + "\n");
  process.exitCode = 1;
});