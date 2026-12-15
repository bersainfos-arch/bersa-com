/**
 * Build leakage-aware next-token datasets from an explicitly prepared corpus.
 * The tokenizer is trained on the training split only; validation and test texts
 * are encoded with that frozen tokenizer.
 */
import type { PreparedCorpusRecord, CorpusSplit } from "../src/corpus-preparation";
import { trainBersaTokenizerFromSource, trainBersaTokenizerFromAsyncSource, type BersaTokenizer, type BersaTokenizerCheckpointAdapter } from "./tokenizer";
import type { BersaModelConfig } from "./architecture";
import { BERSA_TRAINING_MEMORY_LIMIT_BYTES, planBersaAdafactorSequenceLength, type BersaTrainingMemoryPlan } from "./adafactor-memory-budget";

export interface BersaTrainingExample {
  readonly recordId: string;
  readonly language: string;
  readonly dossierId?: string;
  readonly inputTokenIds: readonly number[];
  readonly targetTokenIds: readonly number[];
}

export interface BersaDatasetSplit {
  readonly examples: readonly BersaTrainingExample[];
  readonly recordCount: number;
}

export interface BersaDatasetBundle {
  readonly tokenizer: BersaTokenizer;
  readonly sequenceLength: number;
  readonly splits: Readonly<Record<CorpusSplit, BersaDatasetSplit>>;
}

/**
 * Lazily encode records into aligned next-token examples.
 * Only one record's token IDs and one sequence window are needed at a time;
 * callers can feed the iterator into bounded batch preparation.
 */
export function* streamBersaDatasetExamples(
  records: Iterable<PreparedCorpusRecord>,
  tokenizer: BersaTokenizer,
  sequenceLength: number,
  stride = sequenceLength,
): Generator<BersaTrainingExample, void, undefined> {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  for (const record of records) {
    const ids = tokenizer.encode(record.text, true);
    for (let offset = 0; offset + sequenceLength < ids.length; offset += stride) {
      yield {
        recordId: record.id,
        language: record.language,
        dossierId: record.dossierId ?? "general",
        inputTokenIds: ids.slice(offset, offset + sequenceLength),
        targetTokenIds: ids.slice(offset + 1, offset + sequenceLength + 1),
      };
    }
  }
}

function createExamples(
  records: readonly PreparedCorpusRecord[],
  tokenizer: BersaTokenizer,
  sequenceLength: number,
  stride: number,
): BersaTrainingExample[] {
  return [...streamBersaDatasetExamples(records, tokenizer, sequenceLength, stride)];
}

export function buildBersaDataset(
  records: readonly PreparedCorpusRecord[],
  vocabularySize = 32_000,
  sequenceLength = 2_048,
  stride = sequenceLength,
): BersaDatasetBundle {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  const trainingRecords = records.filter((record) => record.split === "train");
  if (trainingRecords.length === 0) {
    throw new Error("At least one authorized training-split record is required to train the tokenizer.");
  }
  const tokenizer = trainBersaTokenizerFromSource(
    function* () { for (const record of trainingRecords) yield record.text; },
    vocabularySize,
  );
  const validationRecords = records.filter((record) => record.split === "validation");
  const testRecords = records.filter((record) => record.split === "test");
  const splits: Record<CorpusSplit, BersaDatasetSplit> = {
    train: {
      examples: createExamples(trainingRecords, tokenizer, sequenceLength, stride),
      recordCount: trainingRecords.length,
    },
    validation: {
      examples: createExamples(validationRecords, tokenizer, sequenceLength, stride),
      recordCount: validationRecords.length,
    },
    test: {
      examples: createExamples(testRecords, tokenizer, sequenceLength, stride),
      recordCount: testRecords.length,
    },
  };
  return { tokenizer, sequenceLength, splits };
}

/**
 * Build the corpus windows at the largest sequence length admitted by the
 * configured Adafactor memory preflight. It preserves every token by using
 * overlapping/adjacent windows rather than truncating source documents.
 */
export function buildBersaDatasetForMemoryBudget(
  records: readonly PreparedCorpusRecord[],
  config: BersaModelConfig,
  budgetBytes = BERSA_TRAINING_MEMORY_LIMIT_BYTES,
): BersaDatasetBundle & { readonly memoryPlan: BersaTrainingMemoryPlan } {
  const memoryPlan = planBersaAdafactorSequenceLength(config, budgetBytes);
  if (!memoryPlan.fits) {
    throw new Error("BERSA-LM cannot fit even a one-token sequence within the configured memory budget.");
  }
  const dataset = buildBersaDataset(
    records,
    config.vocabularySize,
    memoryPlan.sequenceLength,
    memoryPlan.sequenceLength,
  );
  return { ...dataset, memoryPlan };
}

export interface BersaDatasetStream {
  readonly tokenizer: BersaTokenizer;
  readonly sequenceLength: number;
  createTrainingExamples(): Generator<BersaTrainingExample, void, undefined>;
  createValidationExamples(): Generator<BersaTrainingExample, void, undefined>;
  createTestExamples(): Generator<BersaTrainingExample, void, undefined>;
}

/**
 * Prepare a repeatable, low-retention dataset source. The callback must return
 * the same authorized corpus snapshot on each call. Tokenizer training reads
 * only train records; each split can then be consumed independently in batches.
 */
export function prepareBersaDatasetStream(
  readRecords: () => Iterable<PreparedCorpusRecord>,
  vocabularySize = 32_000,
  sequenceLength = 2_048,
  stride = sequenceLength,
): BersaDatasetStream {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  const tokenizer = trainBersaTokenizerFromSource(function* () {
    let foundTrainingRecord = false;
    for (const record of readRecords()) {
      if (record.split === "train") {
        foundTrainingRecord = true;
        yield record.text;
      }
    }
    if (!foundTrainingRecord) {
      throw new Error("At least one authorized training-split record is required to train the tokenizer.");
    }
  }, vocabularySize);

  const createSplit = (split: CorpusSplit) => function* () {
    function* selectedRecords() {
      for (const record of readRecords()) if (record.split === split) yield record;
    }
    yield* streamBersaDatasetExamples(selectedRecords(), tokenizer, sequenceLength, stride);
  };

  return {
    tokenizer,
    sequenceLength,
    createTrainingExamples: createSplit("train"),
    createValidationExamples: createSplit("validation"),
    createTestExamples: createSplit("test"),
  };
}


export interface BersaAsyncDatasetStream {
  readonly tokenizer: BersaTokenizer;
  readonly sequenceLength: number;
  createTrainingExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
  createValidationExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
  createTestExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
}

/**
 * Prepare a repeatable async dataset from durable corpus storage.
 * Tokenizer statistics are built exclusively from train records; validation
 * and test records are encoded only after the tokenizer has been frozen.
 */
export async function prepareBersaAsyncDatasetStream(
  readRecords: () => AsyncIterable<PreparedCorpusRecord>,
  options: {
    readonly vocabularySize?: number;
    readonly sequenceLength?: number;
    readonly stride?: number;
    readonly maximumPairCandidates?: number;
    readonly maximumUniqueSegments?: number;
    readonly tokenizerCheckpoint?: BersaTokenizerCheckpointAdapter;
    readonly corpusFingerprint?: string;
  } = {},
): Promise<BersaAsyncDatasetStream> {
  const vocabularySize = options.vocabularySize ?? 32_000;
  const sequenceLength = options.sequenceLength ?? 2_048;
  const stride = options.stride ?? sequenceLength;
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  const tokenizer = await trainBersaTokenizerFromAsyncSource(async function* () {
    let foundTrainingRecord = false;
    for await (const record of readRecords()) {
      if (record.split !== "train") continue;
      foundTrainingRecord = true;
      yield record.text;
    }
    if (!foundTrainingRecord) {
      throw new Error("At least one authorized training-split record is required to train the tokenizer.");
    }
  }, vocabularySize, options.maximumPairCandidates, options.maximumUniqueSegments,
  options.tokenizerCheckpoint, options.corpusFingerprint);

  const createSplit = (split: CorpusSplit) => async function* () {
    async function* selectedRecords() {
      for await (const record of readRecords()) {
        if (record.split === split) yield record;
      }
    }
    yield* streamBersaDatasetExamplesFromAsyncRecords(selectedRecords(), tokenizer, sequenceLength, stride);
  };
  return {
    tokenizer,
    sequenceLength,
    createTrainingExamples: createSplit("train"),
    createValidationExamples: createSplit("validation"),
    createTestExamples: createSplit("test"),
  };
}

/** Async storage adapter: tokenize and yield one record's windows at a time. */
export async function* streamBersaDatasetExamplesFromAsyncRecords(
  records: AsyncIterable<PreparedCorpusRecord>,
  tokenizer: BersaTokenizer,
  sequenceLength: number,
  stride = sequenceLength,
): AsyncGenerator<BersaTrainingExample, void, undefined> {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  for await (const record of records) {
    const ids = tokenizer.encode(record.text, true);
    for (let offset = 0; offset + sequenceLength < ids.length; offset += stride) {
      yield {
        recordId: record.id,
        language: record.language,
        dossierId: record.dossierId ?? "general",
        inputTokenIds: ids.slice(offset, offset + sequenceLength),
        targetTokenIds: ids.slice(offset + 1, offset + sequenceLength + 1),
      };
    }
  }
}

