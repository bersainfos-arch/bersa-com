/**
 * Final, fail-closed training entrypoint for the persisted BERSA corpus.
 * The durable corpus audit must pass before any tokenizer/dataset/model allocation.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  readBersaCorpusStoreManifest,
  readBersaPreparedCorpusBatch,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  assertBersaStoredCorpusAdmitted,
  type BersaStoredCorpusAdmissionOptions,
} from "./stored-corpus-admission";
import {
  trainBersaFromAuthorizedCorpus,
  type BersaFromCorpusOptions,
  type BersaFromCorpusResult,
} from "./train-from-corpus";
import { countBersaParameters, type BersaModelConfig } from "./architecture";
import { estimateBersaTrainingMemory } from "./initialize";
import { initializeBersaModelWeights } from "./initialize";
import { prepareBersaStoredCorpusDataset, type BersaStoredDatasetOptions } from "./stored-corpus-dataset";
import type { BersaDatasetPartitionAdjustment } from "./dataset";
import { trainBersaModelFromAsyncStreams, resumeBersaStreamingTrainingFromLatestCheckpoint, evaluateBersaAsyncExamples, type BersaStreamingTrainingOptions, type BersaStreamingTrainingResult } from "./streaming-durable-training";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";
import { encodeBersaTokenizer } from "./tokenizer-checkpoint";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { assertBersaGeneratedAsyncExampleCoverage, assertBersaHeldOutExampleCoverage } from "./training-example-coverage";

export interface BersaStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly training: BersaFromCorpusOptions;
}

/**
 * Trains only from persisted, fully audited dossier batches.
 * This current trainer materializes traceable text in memory; it is not the
 * bounded-memory streaming trainer. Provenance and content integrity are checked.
 */
export async function trainBersaFromStoredCorpus(
  options: BersaStoredCorpusTrainingOptions,
): Promise<BersaFromCorpusResult> {
  // Mandatory global gate occurs before loading text, building a tokenizer,
  // allocating model weights, or starting gradient updates.
  const admission = await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  const manifest = await readBersaCorpusStoreManifest(options.store, options.storage);
  if (!manifest) throw new Error("BERSA training blocked: persisted corpus manifest is missing.");

  const inputs: CorpusInputRecord[] = [];
  const removedRecordIds = new Set(manifest.removedRecordIds ?? []);
  for (const batch of manifest.batches) {
    const records = await readBersaPreparedCorpusBatch(options.store, batch.contentKey);
    for (const record of records) {
      if (removedRecordIds.has(record.id)) continue;
      if (!record.sourceUrl?.trim() || !record.attribution?.trim()) {
        throw new Error("BERSA training blocked: a persisted record has incomplete provenance.");
      }
      const authorization = record.authorization as CorpusAuthorization;
      inputs.push({
        id: record.id,
        title: record.title,
        text: record.text,
        language: record.language,
        authorization,
        sourceUrl: record.sourceUrl,
        attribution: record.attribution,
        ...(record.sourceMetadata ? { sourceMetadata: record.sourceMetadata } : {}),
        ...(record.dossierId ? { dossierId: record.dossierId } : {}),
        ...(record.rightsReview ? { rightsReview: record.rightsReview } : {}),
        includeInTraining: true,
      });
    }
  }
  if (inputs.length !== admission.acceptedRecords) {
    throw new Error("BERSA training blocked: persisted record count changed after admission audit.");
  }
  return trainBersaFromAuthorizedCorpus(inputs, options.config, {
    ...options.training,
    minimumGeneratedExamplesPerDossier: options.training.minimumGeneratedExamplesPerDossier ?? 1_000,
    requiredDossierIds: options.training.requiredDossierIds ?? BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
  });
}



export interface BersaStreamingStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly training: Omit<BersaStreamingTrainingOptions, "store" | "checkpointPrefix" | "beforeEpoch"> & {
    readonly checkpointPrefix: string;
  };
  readonly initializationSeed?: number;
  readonly maxEstimatedTrainingBytes?: number;
  /** Conservative upper bound checked against the actual serialized tokenizer before weights are allocated. */
  readonly maximumTokenizerArtifactBytes?: number;
  /** Minimum generated train examples for each required dossier (default: 1,000). */
  readonly minimumTrainingExamplesPerDossier?: number;
  /** Minimum independently held-out next-token examples in each evaluation split. */
  readonly minimumValidationExamples?: number;
  readonly minimumTestExamples?: number;
  /** Minimum French next-token examples required in each split before allocating model weights. */
  readonly minimumFrenchTrainingExamples?: number;
  readonly minimumFrenchValidationExamples?: number;
  readonly minimumFrenchTestExamples?: number;
  /** Dossiers required for the current training batch; pilot mode infers its sole dossier. */
  readonly requiredDossierIds?: readonly string[];
  /** Optional live host sampler, called after tokenizer construction and before weight allocation. */
  readonly measureAvailableMemoryBytes?: () => Promise<number>;
  readonly runtimeMemoryReserveBytes?: number;
}

export interface BersaStreamingStoredCorpusTrainingResult extends BersaStreamingTrainingResult {
  readonly weights: DifferentiableBersaModelWeights;
  readonly testEvaluation: Awaited<ReturnType<typeof evaluateBersaAsyncExamples>>;
  readonly corpusFingerprint: string;
  readonly tokenizerVocabularySize: number;
  readonly tokenizerArtifactBytes: Uint8Array;
  readonly parameterCount: number;
  readonly estimatedTrainingBytes: number;
  readonly partitionAdjustments: readonly BersaDatasetPartitionAdjustment[];
}

/**
 * Bounded-memory end-to-end path: admit persisted corpus, prepare tokenizer
 * and split streams, initialize native weights, train from train only,
 * validate on validation only, then report final test-only metrics.
 * The checkpoint namespace is tied to the admitted manifest fingerprint.
 */
export async function trainBersaStreamingFromStoredCorpus(
  options: BersaStreamingStoredCorpusTrainingOptions,
): Promise<BersaStreamingStoredCorpusTrainingResult> {
  const admission = await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  const requiredDossierIds = options.requiredDossierIds
    ?? (options.allowSingleDocumentPilot
      ? Object.entries(admission.dossierCounts).filter(([, count]) => count > 0).map(([id]) => id)
      : BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id));
  const datasetOptions: BersaStoredDatasetOptions = {
    ...options,
    ...(options.dataset ?? {}),
    vocabularySize: options.dataset?.vocabularySize ?? options.config.vocabularySize,
    sequenceLength: options.dataset?.sequenceLength ?? options.config.maximumSequenceLength,
    singleDocumentPilot: options.dataset?.singleDocumentPilot ?? options.allowSingleDocumentPilot ?? false,
  };
  if (datasetOptions.vocabularySize !== options.config.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary size must match the model vocabulary size.");
  }
  if ((datasetOptions.sequenceLength ?? options.config.maximumSequenceLength) > options.config.maximumSequenceLength) {
    throw new Error("BERSA dataset sequence length exceeds the model context window.");
  }
  const dataset = await prepareBersaStoredCorpusDataset(
    options.store, options.storage, datasetOptions,
  );
  // The 10,000-example target applies to actual training examples only.
  // Validation and test examples remain held out and cannot satisfy this gate.
  await assertBersaGeneratedAsyncExampleCoverage(
    [dataset.createTrainingExamples],
    options.minimumTrainingExamplesPerDossier ?? 1_000,
    requiredDossierIds,
  );
  const countByRecord = async (
    source: () => AsyncIterable<import("./dataset").BersaTrainingExample>,
  ) => {
    const counts = new Map<string, number>();
    for await (const example of source()) {
      counts.set(example.recordId, (counts.get(example.recordId) ?? 0) + 1);
    }
    return counts;
  };
  const validationCounts = await countByRecord(dataset.createValidationExamples);
  const testCounts = await countByRecord(dataset.createTestExamples);
  const validationExampleCount = [...validationCounts.values()].reduce((total, count) => total + count, 0);
  const testExampleCount = [...testCounts.values()].reduce((total, count) => total + count, 0);
  assertBersaHeldOutExampleCoverage(
    validationExampleCount,
    testExampleCount,
    options.minimumValidationExamples ?? 1,
    options.minimumTestExamples ?? 1,
  );

  // Language coverage is a hard training gate, not a post-hoc report.
  // A corpus tagged only "und" cannot produce a French BERSA candidate.
  const countFrenchExamples = async (
    source: () => AsyncIterable<import("./dataset").BersaTrainingExample>,
  ): Promise<number> => {
    let count = 0;
    for await (const example of source()) {
      if (example.language.trim().toLowerCase() === "fr") count += 1;
    }
    return count;
  };
  const [frenchTrainingExamples, frenchValidationExamples, frenchTestExamples] = await Promise.all([
    countFrenchExamples(dataset.createTrainingExamples),
    countFrenchExamples(dataset.createValidationExamples),
    countFrenchExamples(dataset.createTestExamples),
  ]);
  const minimumFrenchTrainingExamples = options.minimumFrenchTrainingExamples ?? 1_000;
  const minimumFrenchValidationExamples = options.minimumFrenchValidationExamples ?? 100;
  const minimumFrenchTestExamples = options.minimumFrenchTestExamples ?? 100;
  if (frenchTrainingExamples < minimumFrenchTrainingExamples
    || frenchValidationExamples < minimumFrenchValidationExamples
    || frenchTestExamples < minimumFrenchTestExamples) {
    throw new Error(
      "BERSA training blocked: French-language coverage is insufficient. "
      + "French train/validation/test examples="
      + frenchTrainingExamples + "/" + frenchValidationExamples + "/" + frenchTestExamples
      + "; required="
      + minimumFrenchTrainingExamples + "/" + minimumFrenchValidationExamples + "/" + minimumFrenchTestExamples
      + ". Reclassify the source documents from their actual extracted text and rebuild the corpus before training.",
    );
  }
  if (datasetOptions.singleDocumentPilot) {
    const sourceDocumentIds: string[] = [];
    for await (const record of dataset.readRecords()) sourceDocumentIds.push(record.id);
    const missingSplits = sourceDocumentIds.filter((id) =>
      !validationCounts.has(`${id}::pilot-validation`)
      || !testCounts.has(`${id}::pilot-test`));
    const trainingCounts = await countByRecord(dataset.createTrainingExamples);
    const missingTraining = sourceDocumentIds.filter((id) => !trainingCounts.has(`${id}::pilot-train`));
    if (missingSplits.length || missingTraining.length) {
      throw new Error(
        "BERSA training blocked before weight allocation: every included document must yield at least one independent train, validation and test example. Insufficient documents: "
        + [...new Set([...missingTraining, ...missingSplits])].join(", "),
      );
    }
  }
  const tokenizerArtifactBytes = encodeBersaTokenizer(dataset.tokenizer);
  if (options.maximumTokenizerArtifactBytes !== undefined) {
    if (!Number.isSafeInteger(options.maximumTokenizerArtifactBytes)
      || options.maximumTokenizerArtifactBytes <= 0) {
      throw new Error("BERSA maximum tokenizer artifact size must be a positive safe integer.");
    }
    if (tokenizerArtifactBytes.byteLength > options.maximumTokenizerArtifactBytes) {
      throw new Error("BERSA training blocked: the trained tokenizer exceeds the preflight artifact-size bound.");
    }
  }
  let maxEstimatedTrainingBytes = options.maxEstimatedTrainingBytes;
  if (options.measureAvailableMemoryBytes) {
    const availableAfterTokenizer = await options.measureAvailableMemoryBytes();
    const runtimeMemoryReserveBytes = options.runtimeMemoryReserveBytes ?? 64 * 1024 * 1024;
    if (!Number.isSafeInteger(availableAfterTokenizer) || availableAfterTokenizer <= 0
      || !Number.isSafeInteger(runtimeMemoryReserveBytes) || runtimeMemoryReserveBytes <= 0) {
      throw new Error("BERSA training blocked: post-tokenizer host memory measurement or runtime reserve is invalid.");
    }
    const remainingForWeights = availableAfterTokenizer - runtimeMemoryReserveBytes;
    if (remainingForWeights <= 0) {
      throw new Error("BERSA training blocked: tokenizer construction left no safe memory budget for model weights.");
    }
    maxEstimatedTrainingBytes = Math.min(
      maxEstimatedTrainingBytes ?? remainingForWeights,
      remainingForWeights,
    );
  }
  const initialized = initializeBersaModelWeights(options.config, {
    ...(options.initializationSeed !== undefined ? { seed: options.initializationSeed } : {}),
    ...(maxEstimatedTrainingBytes !== undefined
      ? { maxEstimatedTrainingBytes } : {}),
  });
  const basePrefix = options.training.checkpointPrefix.replace(/^\/+|\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\")) {
    throw new Error("Invalid BERSA stored-corpus checkpoint prefix.");
  }
  const training = await trainBersaModelFromAsyncStreams(
    dataset.createTrainingExamples,
    dataset.createValidationExamples,
    options.config,
    initialized.weights,
    {
      ...options.training,
      store: options.store,
      checkpointPrefix: `${basePrefix}/${dataset.manifestFingerprint}`,
    },
  );
  // Revalidate current permissions after the last epoch and before reading held-out test data.
  const testEvaluation = await evaluateBersaAsyncExamples(
    dataset.createTestExamples(), options.config, training.weights,
  );
  return {
    ...training,
    testEvaluation,
    corpusFingerprint: dataset.manifestFingerprint,
    tokenizerVocabularySize: dataset.tokenizer.tokens.length,
    tokenizerArtifactBytes,
    parameterCount: initialized.parameterCount,
    estimatedTrainingBytes: initialized.estimatedTrainingBytes,
    partitionAdjustments: dataset.partitionAdjustments,
  };
}


export interface BersaStreamingStoredCorpusResumeOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly minimumTrainingExamplesPerDossier?: number;
  readonly requiredDossierIds?: readonly string[];
  readonly training: Omit<BersaStreamingTrainingOptions,
    "store" | "checkpointPrefix" | "optimizerState" | "startingEpoch" | "beforeEpoch"> & {
      readonly checkpointPrefix: string;
    };
}

/** Re-admits the exact stored snapshot before restoring and resuming its checkpoint. */
export async function resumeBersaStreamingFromStoredCorpus(
  options: BersaStreamingStoredCorpusResumeOptions,
): Promise<BersaStreamingStoredCorpusTrainingResult & { readonly resumedFromEpoch: number }> {
  const datasetOptions: BersaStoredDatasetOptions = {
    ...options,
    ...(options.dataset ?? {}),
    vocabularySize: options.dataset?.vocabularySize ?? options.config.vocabularySize,
    sequenceLength: options.dataset?.sequenceLength ?? options.config.maximumSequenceLength,
  };
  if (datasetOptions.vocabularySize !== options.config.vocabularySize
    || (datasetOptions.sequenceLength ?? options.config.maximumSequenceLength) > options.config.maximumSequenceLength) {
    throw new Error("BERSA resume dataset vocabulary or sequence length is incompatible with the model.");
  }
  const admission = await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  const requiredDossierIds = options.requiredDossierIds
    ?? (options.allowSingleDocumentPilot
      ? Object.entries(admission.dossierCounts).filter(([, count]) => count > 0).map(([id]) => id)
      : BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id));
  const dataset = await prepareBersaStoredCorpusDataset(options.store, options.storage, {
    ...datasetOptions,
    singleDocumentPilot: options.dataset?.singleDocumentPilot ?? options.allowSingleDocumentPilot ?? false,
  });
  await assertBersaGeneratedAsyncExampleCoverage(
    [dataset.createTrainingExamples],
    options.minimumTrainingExamplesPerDossier ?? 1_000,
    requiredDossierIds,
  );
  for (const [label, source] of [
    ["validation", dataset.createValidationExamples],
    ["test", dataset.createTestExamples],
  ] as const) {
    let count = 0;
    for await (const _example of source()) count += 1;
    if (count < 1) throw new Error(`BERSA resume blocked: held-out ${label} examples are missing.`);
  }
  const basePrefix = options.training.checkpointPrefix.replace(/^\/+|\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\")) {
    throw new Error("Invalid BERSA stored-corpus checkpoint prefix.");
  }
  const resumed = await resumeBersaStreamingTrainingFromLatestCheckpoint(
    dataset.createTrainingExamples,
    dataset.createValidationExamples,
    options.config,
    {
      ...options.training,
      store: options.store,
      checkpointPrefix: `${basePrefix}/${dataset.manifestFingerprint}`,
    },
  );
  const testEvaluation = await evaluateBersaAsyncExamples(
    dataset.createTestExamples(), options.config, resumed.weights,
  );
  return {
    ...resumed,
    testEvaluation,
    corpusFingerprint: dataset.manifestFingerprint,
    tokenizerVocabularySize: dataset.tokenizer.tokens.length,
    tokenizerArtifactBytes: encodeBersaTokenizer(dataset.tokenizer),
    parameterCount: countBersaParameters(options.config).total,
    estimatedTrainingBytes: estimateBersaTrainingMemory(options.config).totalBytes,
    partitionAdjustments: dataset.partitionAdjustments,
  };
}
