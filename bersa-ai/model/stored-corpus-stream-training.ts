/**
 * End-to-end, fail-closed training entrypoint from the durable approved corpus.
 * Documents and token windows are streamed; only the bounded epoch reservoir
 * is retained by the optimizer. No hosted model/provider is used.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import {
  trainBersaTokenizerFromAsyncSource,
} from "./tokenizer";
import { writeBersaTokenizerArtifact } from "./tokenizer-checkpoint";
import { streamBersaDatasetExamplesFromAsyncRecords } from "./dataset";
import {
  createBersaStoredCorpusRecordReader,
  type BersaStoredCorpusStreamOptions,
} from "./stored-corpus-record-stream";
import {
  assertBersaStoredCorpusAdmitted,
} from "./stored-corpus-admission";
import {
  trainBersaModelFromAsyncStreams,
  type BersaStreamingTrainingOptions,
  type BersaStreamingTrainingResult,
} from "./streaming-durable-training";

export interface BersaStoredCorpusTrainingOptions
  extends Omit<BersaStreamingTrainingOptions, "store" | "checkpointPrefix"> {
  readonly store: BersaArtifactStore;
  readonly checkpointPrefix: string;
  readonly tokenizerPrefix: string;
  readonly corpus: BersaStoredCorpusStreamOptions;
  readonly vocabularySize?: number;
  readonly sequenceLength?: number;
  readonly sequenceStride?: number;
  readonly initializationSeed?: number;
  readonly maxEstimatedTrainingBytes?: number;
}

export interface BersaStoredCorpusTrainingResult extends BersaStreamingTrainingResult {
  readonly tokenizerArtifactKey: string;
  readonly tokenizerVocabularySize: number;
  readonly initializationSeed: number;
  readonly trainingRecords: number;
  readonly validationRecords: number;
}

/**
 * Audits once, trains the tokenizer only on the train partition, persists it,
 * initializes native weights, then feeds repeatable train/validation streams
 * into the checkpointed optimizer.
 */
export async function trainBersaFromStoredCorpusStreams(
  config: BersaModelConfig,
  options: BersaStoredCorpusTrainingOptions,
): Promise<BersaStoredCorpusTrainingResult> {
  if (options.corpus.store !== options.store) {
    throw new Error("BERSA corpus audit and model artifacts must use the same durable store instance.");
  }
  await assertBersaStoredCorpusAdmitted(
    options.store,
    options.corpus.storage,
    options.corpus,
  );

  const streamOptions = { ...options.corpus, auditBeforeEachPass: false };
  const readTrainingRecords = createBersaStoredCorpusRecordReader(streamOptions, "train");
  const readValidationRecords = createBersaStoredCorpusRecordReader(streamOptions, "validation");
  const readTestRecords = createBersaStoredCorpusRecordReader(streamOptions, "test");

  const tokenizer = await trainBersaTokenizerFromAsyncSource(async function* () {
    for await (const record of readTrainingRecords()) yield record.text;
  }, options.vocabularySize ?? config.vocabularySize);

  if (tokenizer.tokens.length !== config.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary size does not match the model configuration.");
  }
  const tokenizerArtifactKey = await writeBersaTokenizerArtifact(
    options.store,
    options.tokenizerPrefix,
    tokenizer,
  );

  const sequenceLength = options.sequenceLength ?? config.maximumSequenceLength;
  const stride = options.sequenceStride ?? sequenceLength;
  const createExamples = (reader: typeof readTrainingRecords) => () =>
    streamBersaDatasetExamplesFromAsyncRecords(reader(), tokenizer, sequenceLength, stride);

  // Verify that the independent test partition is present and encodable before
  // training; it is intentionally not used for optimization or model selection.
  let testRecords = 0;
  for await (const _record of readTestRecords()) testRecords += 1;
  if (!testRecords) throw new Error("BERSA test partition is empty; training is blocked.");

  const initialized = initializeBersaModelWeights(config, {
    ...(options.initializationSeed !== undefined ? { seed: options.initializationSeed } : {}),
    ...(options.maxEstimatedTrainingBytes !== undefined
      ? { maxEstimatedTrainingBytes: options.maxEstimatedTrainingBytes } : {}),
  });
  const training = await trainBersaModelFromAsyncStreams(
    createExamples(readTrainingRecords),
    createExamples(readValidationRecords),
    config,
    initialized.weights,
    {
      store: options.store,
      checkpointPrefix: options.checkpointPrefix,
      epochs: options.epochs,
      maximumTrainingExamplesPerEpoch: options.maximumTrainingExamplesPerEpoch,
      ...(options.shuffleSeed !== undefined ? { shuffleSeed: options.shuffleSeed } : {}),
      ...(options.optimizerConfig ? { optimizerConfig: options.optimizerConfig } : {}),
      ...(options.onEpochSaved ? { onEpochSaved: options.onEpochSaved } : {}),
    },
  );

  let trainingRecords = 0;
  for await (const _record of readTrainingRecords()) trainingRecords += 1;
  let validationRecords = 0;
  for await (const _record of readValidationRecords()) validationRecords += 1;

  return {
    ...training,
    tokenizerArtifactKey,
    tokenizerVocabularySize: tokenizer.tokens.length,
    initializationSeed: initialized.seed,
    trainingRecords,
    validationRecords,
  };
}
