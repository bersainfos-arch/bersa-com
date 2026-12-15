/**
 * Build leakage-aware next-token datasets from an explicitly prepared corpus.
 * The tokenizer is trained on the training split only; validation and test texts
 * are encoded with that frozen tokenizer.
 */
import type { PreparedCorpusRecord, CorpusSplit } from "../src/corpus-preparation";
import { trainBersaTokenizerFromSource, type BersaTokenizer } from "./tokenizer";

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
  const tokenizer = trainBersaTokenizerFromSource(\n    function* () { for (const record of trainingRecords) yield record.text; },\n    vocabularySize,\n  );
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
