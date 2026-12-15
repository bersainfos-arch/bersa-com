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
import { trainBersaModelFromAsyncStreams, resumeBersaStreamingTrainingFromLatestCheckpoint, evaluateBersaAsyncExamples, type BersaStreamingTrainingOptions, type BersaStreamingTrainingResult } from "./streaming-durable-training";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";

export interface BersaStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly training: BersaFromCorpusOptions;
}

/**
 * Trains only from persisted, fully audited dossier batches.
 * This current trainer materializes authorized text in memory; it is not the
 * bounded-memory streaming trainer. Refuse ambiguous consent provenance.
 */
export async function trainBersaFromStoredCorpus(
  options: BersaStoredCorpusTrainingOptions,
): Promise<BersaFromCorpusResult> {
  // Mandatory global gate occurs before loading text, building a tokenizer,
  // allocating model weights, or starting gradient updates.
  await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  const manifest = await readBersaCorpusStoreManifest(options.store, options.storage);
  if (!manifest) throw new Error("BERSA training blocked: persisted corpus manifest is missing.");

  const inputs: CorpusInputRecord[] = [];
  for (const batch of manifest.batches) {
    const records = await readBersaPreparedCorpusBatch(options.store, batch.contentKey);
    for (const record of records) {
      if (record.authorization === "user-authorized") {
        throw new Error("BERSA training blocked: user-consent evidence is not retained in the prepared corpus record.");
      }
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
        ...(record.dossierId ? { dossierId: record.dossierId } : {}),
        includeInTraining: true,
      });
    }
  }
  if (inputs.length !== manifest.acceptedRecords) {
    throw new Error("BERSA training blocked: persisted record count changed after admission audit.");
  }
  return trainBersaFromAuthorizedCorpus(inputs, options.config, options.training);
}


export interface BersaStreamingStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly training: Omit<BersaStreamingTrainingOptions, "store" | "checkpointPrefix"> & {
    readonly checkpointPrefix: string;
  };
  readonly initializationSeed?: number;
  readonly maxEstimatedTrainingBytes?: number;
}

export interface BersaStreamingStoredCorpusTrainingResult extends BersaStreamingTrainingResult {
  readonly weights: DifferentiableBersaModelWeights;
  readonly testEvaluation: Awaited<ReturnType<typeof evaluateBersaAsyncExamples>>;
  readonly corpusFingerprint: string;
  readonly tokenizerVocabularySize: number;
  readonly parameterCount: number;
  readonly estimatedTrainingBytes: number;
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
  const datasetOptions: BersaStoredDatasetOptions = {
    ...options,
    ...(options.dataset ?? {}),
    vocabularySize: options.dataset?.vocabularySize ?? options.config.vocabularySize,
    sequenceLength: options.dataset?.sequenceLength ?? options.config.maximumSequenceLength,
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
  const initialized = initializeBersaModelWeights(options.config, {
    ...(options.initializationSeed !== undefined ? { seed: options.initializationSeed } : {}),
    ...(options.maxEstimatedTrainingBytes !== undefined
      ? { maxEstimatedTrainingBytes: options.maxEstimatedTrainingBytes } : {}),
  });
  const basePrefix = options.training.checkpointPrefix.replace(/^\\/+|\\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\\\")) {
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
  const testEvaluation = await evaluateBersaAsyncExamples(
    dataset.createTestExamples(), options.config, initialized.weights,
  );
  return {
    ...training,
    weights: initialized.weights,
    testEvaluation,
    corpusFingerprint: dataset.manifestFingerprint,
    tokenizerVocabularySize: dataset.tokenizer.vocabulary.length,
    parameterCount: initialized.parameterCount,
    estimatedTrainingBytes: initialized.estimatedTrainingBytes,
  };
}


export interface BersaStreamingStoredCorpusResumeOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly training: Omit<BersaStreamingTrainingOptions,
    "store" | "checkpointPrefix" | "optimizerState" | "startingEpoch"> & {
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
  const dataset = await prepareBersaStoredCorpusDataset(options.store, options.storage, datasetOptions);
  const basePrefix = options.training.checkpointPrefix.replace(/^\\/+|\\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\\\")) {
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
    tokenizerVocabularySize: dataset.tokenizer.vocabulary.length,
    parameterCount: countBersaParameters(options.config).total,
    estimatedTrainingBytes: estimateBersaTrainingMemory(options.config).totalBytes,
  };
}
