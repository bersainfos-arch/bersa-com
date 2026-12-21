/**
 * Build leakage-aware next-token datasets from an explicitly prepared corpus.
 * The tokenizer is trained on the training split only; validation and test texts
 * are encoded with that frozen tokenizer.
 */
import { corpusFingerprint, corpusSourceGroupFingerprint, type PreparedCorpusRecord, type CorpusSplit } from "../src/corpus-preparation";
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
 * Format an admitted source document as a grounded assistant-training turn.
 * The source wording is preserved verbatim; no synthetic factual answer is
 * created. This aligns causal-language training with the chat role framing
 * used by the private inference endpoint.
 */
export function formatBersaDocumentTrainingConversation(record: PreparedCorpusRecord): string {
  const title = record.title.trim();
  const text = record.text;
  if (!title || !text.trim()) {
    throw new Error("BERSA chat training requires a titled source document with text.");
  }
  return [
    "<| system |>\nTu es BERSA-MICRO. Réponds à partir des informations documentaires apprises et n'invente pas de faits.",
    "<| user |>\nPrésente les informations essentielles du document : " + title,
    "<| assistant |>\n" + text,
  ].join("\n\n");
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
    const ids = tokenizer.encode(formatBersaDocumentTrainingConversation(record), true);
    // Short but technically admissible documents still contribute one
    // variable-length next-token example instead of disappearing below the
    // configured maximum window. The model context remains unchanged.
    const windowLength = Math.min(sequenceLength, ids.length - 1);
    if (windowLength < 1) continue;
    for (let offset = 0; offset + windowLength < ids.length; offset += stride) {
      yield {
        recordId: record.id,
        language: record.language,
        dossierId: record.dossierId ?? "general",
        inputTokenIds: ids.slice(offset, offset + windowLength),
        targetTokenIds: ids.slice(offset + 1, offset + windowLength + 1),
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
    function* () { for (const record of trainingRecords) yield formatBersaDocumentTrainingConversation(record); },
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
        yield formatBersaDocumentTrainingConversation(record);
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


export interface BersaDatasetPartitionAdjustment {
  readonly sourceGroupFingerprint: string;
  readonly from: "train";
  readonly to: "validation" | "test";
  readonly recordIds: readonly string[];
}

export interface BersaAsyncDatasetStream {
  readonly tokenizer: BersaTokenizer;
  readonly sequenceLength: number;
  /** Document-level held-out reassignments, never URL-fragment splits. */
  readonly partitionAdjustments: readonly BersaDatasetPartitionAdjustment[];
  /** One bounded pass over records after whole-source-group partition repair. */
  readPartitionedRecords(): AsyncGenerator<PreparedCorpusRecord, void, undefined>;
  createTrainingExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
  createValidationExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
  createTestExamples(): AsyncGenerator<BersaTrainingExample, void, undefined>;
}

/**
 * Split each fully admitted source document into three contiguous, non-overlapping
 * segments for an incremental MICRO pilot. This is an internal pilot evaluation only;
 * it is not a substitute for independent multi-source validation.
 */
export function splitBersaSingleDocumentPilotRecord(
  record: PreparedCorpusRecord,
  sequenceLength: number,
): readonly PreparedCorpusRecord[] {
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0) {
    throw new Error("BERSA single-document pilot sequence length must be a positive integer.");
  }
  const minimumSegmentCharacters = sequenceLength * 4 + 8;
  const text = record.text;
  if (text.length < minimumSegmentCharacters * 3) {
    // Keep short but valid documents admitted and useful for training. They
    // contribute only to train; they are never duplicated into held-out splits.
    return [{ ...record, split: "train" }];
  }
  const findBoundary = (target: number, minimum: number, maximum: number): number => {
    const lower = Math.max(minimum, target - 160);
    const upper = Math.min(maximum, target + 160);
    for (let distance = 0; distance <= 160; distance += 1) {
      for (const index of [target - distance, target + distance]) {
        if (index >= lower && index <= upper && /\s/u.test(text[index] ?? "")) return index + 1;
      }
    }
    return target;
  };
  const first = findBoundary(Math.floor(text.length / 3), minimumSegmentCharacters,
    text.length - minimumSegmentCharacters * 2);
  const second = findBoundary(Math.floor(text.length * 2 / 3), first + minimumSegmentCharacters,
    text.length - minimumSegmentCharacters);
  const ranges = [
    { split: "train" as const, start: 0, end: first },
    { split: "validation" as const, start: first, end: second },
    { split: "test" as const, start: second, end: text.length },
  ];
  return ranges.map(({ split, start, end }) => {
    const segment = text.slice(start, end);
    if (segment.length < minimumSegmentCharacters) {
      throw new Error("BERSA single-document pilot could not form three sufficiently large independent segments.");
    }
    return {
      ...record,
      id: `${record.id}::pilot-${split}`,
      title: `${record.title} [pilot ${split} segment]`,
      text: segment,
      contentFingerprint: corpusFingerprint(segment),
      split,
      characterCount: segment.length,
    };
  });
}

function bersaRecordSourceGroupFingerprint(record: PreparedCorpusRecord): string {
  return record.sourceUrl
    ? corpusSourceGroupFingerprint(record.sourceUrl)
    : corpusFingerprint(`record:${record.id}`);
}

async function planBersaMissingEvaluationPartitions(
  readRecords: () => AsyncIterable<PreparedCorpusRecord>,
  minimumValidationSourceGroups = 1,
  minimumTestSourceGroups = 1,
  minimumTrainingSourceGroups = 1,
): Promise<{
  readonly overrides: ReadonlyMap<string, "validation" | "test">;
  readonly adjustments: readonly BersaDatasetPartitionAdjustment[];
}> {
  for (const [label, value] of [
    ["minimumValidationSourceGroups", minimumValidationSourceGroups],
    ["minimumTestSourceGroups", minimumTestSourceGroups],
    ["minimumTrainingSourceGroups", minimumTrainingSourceGroups],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 1_000) {
      throw new Error(`${label} must be an integer between 1 and 1000.`);
    }
  }

  const groups = new Map<string, {
    split: CorpusSplit;
    recordIds: string[];
    dossierIds: Set<string>;
    characterCount: number;
  }>();
  for await (const record of readRecords()) {
    const sourceGroupFingerprint = bersaRecordSourceGroupFingerprint(record);
    const existing = groups.get(sourceGroupFingerprint);
    if (existing && existing.split !== record.split) {
      throw new Error("BERSA corpus assigns one canonical source group to multiple dataset partitions.");
    }
    const group = existing ?? {
      split: record.split,
      recordIds: [],
      dossierIds: new Set<string>(),
      characterCount: 0,
    };
    group.recordIds.push(record.id);
    group.dossierIds.add(record.dossierId ?? "general");
    group.characterCount += record.text.length;
    groups.set(sourceGroupFingerprint, group);
  }
  if (groups.size === 0) throw new Error("BERSA corpus has no admitted source groups.");

  const overrides = new Map<string, "validation" | "test">();
  const adjustments: BersaDatasetPartitionAdjustment[] = [];
  for (const target of ["validation", "test"] as const) {
    const requiredGroups = target === "validation"
      ? minimumValidationSourceGroups : minimumTestSourceGroups;
    let existingGroups = [...groups.entries()].filter(([fingerprint, group]) =>
      (overrides.get(fingerprint) ?? group.split) === target,
    ).length;

    while (existingGroups < requiredGroups) {
      const remainingTrainGroupsByDossier = new Map<string, number>();
      for (const [fingerprint, group] of groups) {
        if (group.split !== "train" || overrides.has(fingerprint)) continue;
        for (const dossierId of group.dossierIds) {
          remainingTrainGroupsByDossier.set(
            dossierId,
            (remainingTrainGroupsByDossier.get(dossierId) ?? 0) + 1,
          );
        }
      }
      const candidates = [...groups.entries()].filter(([fingerprint, group]) =>
        group.split === "train" && !overrides.has(fingerprint)
        && [...group.dossierIds].every((dossierId) =>
          (remainingTrainGroupsByDossier.get(dossierId) ?? 0) > 1,
        ),
      );
      candidates.sort((left, right) => {
        // Prefer the largest complete source groups for held-out evaluation.
        // A one-group split containing a tiny document can yield only one
        // next-token example and falsely stall an otherwise useful corpus.
        // Whole canonical groups remain indivisible; this is not text-level
        // sampling and never introduces cross-split source leakage.
        if (left[1].characterCount !== right[1].characterCount) {
          return right[1].characterCount - left[1].characterCount;
        }
        const leftCapacity = Math.min(...[...left[1].dossierIds].map(
          (id) => remainingTrainGroupsByDossier.get(id) ?? 0,
        ));
        const rightCapacity = Math.min(...[...right[1].dossierIds].map(
          (id) => remainingTrainGroupsByDossier.get(id) ?? 0,
        ));
        if (leftCapacity !== rightCapacity) return rightCapacity - leftCapacity;
        if (left[1].dossierIds.size !== right[1].dossierIds.size) {
          return left[1].dossierIds.size - right[1].dossierIds.size;
        }
        return left[0].localeCompare(right[0]);
      });
      const selected = candidates[0];
      if (!selected) {
        throw new Error(
          `BERSA corpus cannot provide ${requiredGroups} source groups for ${target} without removing the last training source from a dossier.`,
        );
      }
      overrides.set(selected[0], target);
      adjustments.push({
        sourceGroupFingerprint: selected[0],
        from: "train",
        to: target,
        recordIds: [...selected[1].recordIds],
      });
      existingGroups += 1;
    }
  }
  const remainingTrainingGroups = [...groups.entries()].filter(([fingerprint, group]) =>
    group.split === "train" && !overrides.has(fingerprint),
  ).length;
  if (remainingTrainingGroups < minimumTrainingSourceGroups) {
    throw new Error(
      "BERSA corpus has only " + remainingTrainingGroups + " independent training source groups; "
      + minimumTrainingSourceGroups + " are required.",
    );
  }
  return { overrides, adjustments };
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
    readonly singleDocumentPilot?: boolean;
    /** Reassign whole source groups from train only when validation/test partitions are absent. */
    readonly repairMissingEvaluationSplits?: boolean;
    readonly minimumValidationSourceGroups?: number;
    readonly minimumTestSourceGroups?: number;
    readonly minimumTrainingSourceGroups?: number;
  } = {},
): Promise<BersaAsyncDatasetStream> {
  const vocabularySize = options.vocabularySize ?? 32_000;
  const sequenceLength = options.sequenceLength ?? 2_048;
  const stride = options.stride ?? sequenceLength;
  if (!Number.isSafeInteger(sequenceLength) || sequenceLength <= 0
    || !Number.isSafeInteger(stride) || stride <= 0) {
    throw new Error("Dataset sequence length and stride must be positive integers.");
  }
  if (options.singleDocumentPilot && options.repairMissingEvaluationSplits) {
    throw new Error("BERSA dataset cannot combine single-document segmentation with document-level partition repair.");
  }
  const partitionRepair = options.repairMissingEvaluationSplits
    ? await planBersaMissingEvaluationPartitions(
      readRecords,
      options.minimumValidationSourceGroups ?? 1,
      options.minimumTestSourceGroups ?? 1,
      options.minimumTrainingSourceGroups ?? 1,
    )
    : { overrides: new Map<string, "validation" | "test">(), adjustments: [] as BersaDatasetPartitionAdjustment[] };
  const datasetReadRecords: () => AsyncIterable<PreparedCorpusRecord> = options.singleDocumentPilot
    ? async function* () {
      // Split one source record at a time. Never materialize the full corpus:
      // the pilot remains bounded-memory regardless of document count/size.
      let foundSourceRecord = false;
      for await (const record of readRecords()) {
        foundSourceRecord = true;
        yield* splitBersaSingleDocumentPilotRecord(record, sequenceLength);
      }
      if (!foundSourceRecord) {
        throw new Error("BERSA document-segment pilot requires at least one admitted source document.");
      }
    }
    : partitionRepair.overrides.size > 0
      ? async function* () {
        for await (const record of readRecords()) {
          const targetSplit = partitionRepair.overrides.get(bersaRecordSourceGroupFingerprint(record));
          yield targetSplit ? { ...record, split: targetSplit } : record;
        }
      }
      : readRecords;
  const tokenizer = await trainBersaTokenizerFromAsyncSource(async function* () {
    let foundTrainingRecord = false;
    for await (const record of datasetReadRecords()) {
      if (record.split !== "train") continue;
      foundTrainingRecord = true;
      yield formatBersaDocumentTrainingConversation(record);
    }
    if (!foundTrainingRecord) {
      throw new Error("At least one authorized training-split record is required to train the tokenizer.");
    }
  }, vocabularySize, options.maximumPairCandidates, options.maximumUniqueSegments,
  options.tokenizerCheckpoint, options.corpusFingerprint ? `${options.corpusFingerprint}:chat-format-v1` : undefined);

  const createSplit = (split: CorpusSplit) => async function* () {
    async function* selectedRecords() {
      for await (const record of datasetReadRecords()) {
        if (record.split === split) yield record;
      }
    }
    yield* streamBersaDatasetExamplesFromAsyncRecords(selectedRecords(), tokenizer, sequenceLength, stride);
  };
  return {
    tokenizer,
    sequenceLength,
    partitionAdjustments: partitionRepair.adjustments,
    readPartitionedRecords: async function* () {
      for await (const record of datasetReadRecords()) yield record;
    },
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
    const ids = tokenizer.encode(formatBersaDocumentTrainingConversation(record), true);
    // Short but technically admissible documents still contribute one
    // variable-length next-token example instead of disappearing below the
    // configured maximum window. The model context remains unchanged.
    const windowLength = Math.min(sequenceLength, ids.length - 1);
    if (windowLength < 1) continue;
    for (let offset = 0; offset + windowLength < ids.length; offset += stride) {
      yield {
        recordId: record.id,
        language: record.language,
        dossierId: record.dossierId ?? "general",
        inputTokenIds: ids.slice(offset, offset + windowLength),
        targetTokenIds: ids.slice(offset + 1, offset + windowLength + 1),
      };
    }
  }
}

