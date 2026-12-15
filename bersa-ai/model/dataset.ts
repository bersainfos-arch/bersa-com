/**
 * Build leakage-aware next-token datasets from an explicitly prepared corpus.
 * The tokenizer is trained on the training split only; validation and test texts
 * are encoded with that frozen tokenizer.
 */
import type { PreparedCorpusRecord, CorpusSplit } from "../src/corpus-preparation";
import { trainBersaTokenizer, type BersaTokenizer } from "./tokenizer";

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

function createExamples(
  records: readonly PreparedCorpusRecord[],
  tokenizer: BersaTokenizer,
  sequenceLength: number,
  stride: number,
): BersaTrainingExample[] {
  const examples: BersaTrainingExample[] = [];
  for (const record of records) {
    const ids = tokenizer.encode(record.text, true);
    for (let offset = 0; offset + sequenceLength < ids.length; offset += stride) {
      const inputTokenIds = ids.slice(offset, offset + sequenceLength);
      const targetTokenIds = ids.slice(offset + 1, offset + sequenceLength + 1);
      examples.push({
        recordId: record.id,
        language: record.language,
        dossierId: record.dossierId ?? "general",
        inputTokenIds,
        targetTokenIds,
      });
    }
  }
  return examples;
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
  const tokenizer = trainBersaTokenizer(trainingRecords.map((record) => record.text), vocabularySize);
  const splits: Record<CorpusSplit, BersaDatasetSplit> = {
    train: {
      examples: createExamples(trainingRecords, tokenizer, sequenceLength, stride),
      recordCount: trainingRecords.length,
    },
    validation: {
      examples: createExamples(records.filter((record) => record.split === "validation"), tokenizer, sequenceLength, stride),
      recordCount: records.filter((record) => record.split === "validation").length,
    },
    test: {
      examples: createExamples(records.filter((record) => record.split === "test"), tokenizer, sequenceLength, stride),
      recordCount: records.filter((record) => record.split === "test").length,
    },
  };
  return { tokenizer, sequenceLength, splits };
}
