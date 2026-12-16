/**
 * End-to-end, fail-closed training entrypoint from the durable approved corpus.
 * Documents and token windows are streamed; only the bounded epoch reservoir
 * is retained by the optimizer. No hosted model/provider is used.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaApprovedRightsEvidenceProvider } from "./reviewed-corpus-preparation";
import { assertStoredCorpusRightsCurrent } from "./stored-corpus-training";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { GradientTape } from "./autograd";
import { differentiableBersaForward } from "./autograd-model";
import { tokenCrossEntropy } from "./training";
import {
  trainBersaTokenizerFromAsyncSource,
} from "./tokenizer";
import { writeBersaTokenizerArtifact } from "./tokenizer-checkpoint";
import { createBersaTokenizerCheckpointAdapter } from "./tokenizer-training-checkpoint";
import { fingerprintBersaCorpusManifest, readBersaCorpusStoreManifest } from "./corpus-batch-store";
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

export interface BersaStoredCorpusStreamTrainingOptions
  extends Omit<BersaStreamingTrainingOptions, "store" | "checkpointPrefix" | "beforeEpoch"> {
  readonly store: BersaArtifactStore;
  /** Trusted current PostgreSQL rights-ledger lookup; mandatory for this path. */
  readonly rightsEvidenceProvider: BersaApprovedRightsEvidenceProvider;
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
  readonly testEvaluation: { readonly loss: number; readonly perplexity: number | null; readonly examples: number; readonly tokens: number };
}

function validateArtifactPrefix(value: string, label: string): string {
  const prefix = value.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.length > 110 || prefix.includes("..") || prefix.includes("\\")) {
    throw new Error(`Invalid BERSA ${label} prefix.`);
  }
  return prefix;
}

/**
 * Audits once, trains the tokenizer only on the train partition, persists it,
 * initializes native weights, then feeds repeatable train/validation streams
 * into corpus-fingerprinted checkpoints.
 */
export async function trainBersaFromStoredCorpusStreams(
  config: BersaModelConfig,
  options: BersaStoredCorpusStreamTrainingOptions,
): Promise<BersaStoredCorpusTrainingResult> {
  if (options.corpus.store !== options.store) {
    throw new Error("BERSA corpus audit and model artifacts must use the same durable store instance.");
  }
  const checkpointBase = validateArtifactPrefix(options.checkpointPrefix, "checkpoint");
  const tokenizerBase = validateArtifactPrefix(options.tokenizerPrefix, "tokenizer");
  await assertBersaStoredCorpusAdmitted(
    options.store,
    options.corpus.storage,
    options.corpus,
  );
  await assertStoredCorpusRightsCurrent(
    options.store, options.corpus.storage, options.rightsEvidenceProvider,
  );

  const corpusManifest = await readBersaCorpusStoreManifest(options.store, options.corpus.storage);
  if (!corpusManifest) throw new Error("BERSA persisted corpus manifest is missing.");
  const corpusGenerationFingerprint = fingerprintBersaCorpusManifest(corpusManifest);
  const streamOptions = {
    ...options.corpus,
    auditBeforeEachPass: false,
    expectedManifestFingerprint: corpusGenerationFingerprint,
  };
  const readTrainingRecords = createBersaStoredCorpusRecordReader(streamOptions, "train");
  const readValidationRecords = createBersaStoredCorpusRecordReader(streamOptions, "validation");
  const readTestRecords = createBersaStoredCorpusRecordReader(streamOptions, "test");

  const tokenizer = await trainBersaTokenizerFromAsyncSource(async function* () {
    for await (const record of readTrainingRecords()) yield record.text;
  }, options.vocabularySize ?? config.vocabularySize, 250_000, 500_000,
  createBersaTokenizerCheckpointAdapter(options.store, tokenizerBase + "/training/" + corpusGenerationFingerprint),
  corpusGenerationFingerprint);

  if (tokenizer.tokens.length !== config.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary size does not match the model configuration.");
  }
  const tokenizerArtifactKey = await writeBersaTokenizerArtifact(
    options.store,
    tokenizerBase,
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
      checkpointPrefix: checkpointBase + "/" + corpusGenerationFingerprint,
      epochs: options.epochs,
      maximumTrainingExamplesPerEpoch: options.maximumTrainingExamplesPerEpoch,
      ...(options.shuffleSeed !== undefined ? { shuffleSeed: options.shuffleSeed } : {}),
      ...(options.optimizerConfig ? { optimizerConfig: options.optimizerConfig } : {}),
      ...(options.onEpochSaved ? { onEpochSaved: options.onEpochSaved } : {}),
      beforeEpoch: async () => assertStoredCorpusRightsCurrent(
        options.store, options.corpus.storage, options.rightsEvidenceProvider,
      ),
    },
  );

  // Rights may be revoked immediately after the final epoch; revalidate before opening the held-out test partition.
  await assertStoredCorpusRightsCurrent(
    options.store, options.corpus.storage, options.rightsEvidenceProvider,
  );

  let trainingRecords = 0;
  for await (const _record of readTrainingRecords()) trainingRecords += 1;
  let validationRecords = 0;
  for await (const _record of readValidationRecords()) validationRecords += 1;

  let testLoss = 0;
  let testTokens = 0;
  let testExamples = 0;
  for await (const example of createExamples(readTestRecords)()) {
    const tape = new GradientTape();
    try {
      const logits = differentiableBersaForward(tape, example.inputTokenIds, config, training.weights);
      const result = tokenCrossEntropy(
        logits.value.data, logits.value.rows, logits.value.columns, example.targetTokenIds,
      );
      testLoss += result.loss * example.targetTokenIds.length;
      testTokens += example.targetTokenIds.length;
      testExamples += 1;
    } finally {
      tape.release();
    }
  }
  if (!testTokens) throw new Error("BERSA test partition produced no evaluation sequences.");
  const testEvaluation = {
    loss: testLoss / testTokens,
    perplexity: Math.exp(Math.min(testLoss / testTokens, 80)),
    examples: testExamples,
    tokens: testTokens,
  };

  return {
    ...training,
    tokenizerArtifactKey,
    tokenizerVocabularySize: tokenizer.tokens.length,
    initializationSeed: initialized.seed,
    trainingRecords,
    validationRecords,
    testEvaluation,
  };
}
