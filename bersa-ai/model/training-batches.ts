/**
 * Deterministic, resumable corpus batching for BERSA training preparation.
 *
 * Batches are grouped by dossier and language, then selected round-robin.
 * The cursor is a logical offset into that deterministic order and can be
 * persisted by the caller alongside its training-session checkpoint.
 */
import type { PreparedCorpusRecord } from "../src/corpus-preparation";

export interface BersaCorpusBatchCursor {
  readonly version: 1;
  readonly seed: number;
  readonly nextRecordOffset: number;
  readonly sourceRecordCount: number;
}

export interface BersaCorpusTrainingBatch {
  readonly batchNumber: number;
  readonly firstRecordOffset: number;
  readonly nextCursor: BersaCorpusBatchCursor;
  readonly records: readonly PreparedCorpusRecord[];
  readonly dossierCounts: Readonly<Record<string, number>>;
  readonly languageCounts: Readonly<Record<string, number>>;
  readonly isFinalBatch: boolean;
}

export interface BersaCorpusBatchOptions {
  readonly recordsPerBatch?: number;
  readonly seed?: number;
  readonly cursor?: BersaCorpusBatchCursor;
}

/** Deterministic integer mixer; avoids runtime-dependent random APIs. */
function seededOrder(values: string[], seed: number): string[] {
  const result = [...values];
  let state = seed >>> 0 || 1;
  for (let i = result.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function buildBalancedOrder(
  records: readonly PreparedCorpusRecord[],
  seed: number,
): PreparedCorpusRecord[] {
  const groups = new Map<string, Map<string, PreparedCorpusRecord[]>>();
  const ids = new Set<string>();
  for (const record of records) {
    if (!record.id || ids.has(record.id)) {
      throw new Error(`BERSA batch input contains an empty or duplicate record ID: ${record.id}`);
    }
    ids.add(record.id);
    const dossier = record.dossierId ?? "general";
    const languages = groups.get(dossier) ?? new Map<string, PreparedCorpusRecord[]>();
    const languageGroup = languages.get(record.language) ?? [];
    languageGroup.push(record);
    languages.set(record.language, languageGroup);
    groups.set(dossier, languages);
  }

  const dossierIds = seededOrder([...groups.keys()].sort(), seed);
  for (const dossierId of dossierIds) {
    const languageGroups = groups.get(dossierId)!;
    for (const [language, values] of languageGroups) {
      languageGroups.set(language, [...values].sort((a, b) => a.id.localeCompare(b.id)));
    }
  }

  const queues = dossierIds.map((dossierId) => {
    const languageGroups = groups.get(dossierId)!;
    const languageIds = seededOrder([...languageGroups.keys()].sort(), seed ^ dossierId.length);
    return languageIds.map((language) => languageGroups.get(language)!);
  });
  const positions = queues.map((queue) => queue.map(() => 0));
  const ordered: PreparedCorpusRecord[] = [];
  let progress = true;
  while (progress) {
    progress = false;
    for (let d = 0; d < queues.length; d += 1) {
      for (let l = 0; l < queues[d]!.length; l += 1) {
        const queue = queues[d]![l]!;
        const position = positions[d]![l]!;
        if (position < queue.length) {
          ordered.push(queue[position]!);
          positions[d]![l] = position + 1;
          progress = true;
        }
      }
    }
  }
  return ordered;
}

/**
 * Yield bounded, reproducible batches. Resume by supplying the last batch's
 * nextCursor; changed input count is rejected to avoid silently skipping data.
 */
export function* streamBersaCorpusTrainingBatches(
  records: readonly PreparedCorpusRecord[],
  options: BersaCorpusBatchOptions = {},
): Generator<BersaCorpusTrainingBatch, void, undefined> {
  const recordsPerBatch = options.recordsPerBatch ?? 256;
  const seed = options.cursor?.seed ?? options.seed ?? 1;
  if (!Number.isSafeInteger(recordsPerBatch) || recordsPerBatch < 1 || recordsPerBatch > 10_000) {
    throw new Error("BERSA batch size must be between 1 and 10,000 records.");
  }
  if (!Number.isSafeInteger(seed)) throw new Error("BERSA batch seed must be a safe integer.");
  const cursor = options.cursor;
  if (cursor && (cursor.version !== 1 || cursor.sourceRecordCount !== records.length
    || !Number.isSafeInteger(cursor.nextRecordOffset) || cursor.nextRecordOffset < 0
    || cursor.nextRecordOffset > records.length)) {
    throw new Error("BERSA corpus batch cursor is incompatible with the current input.");
  }

  const ordered = buildBalancedOrder(records, seed);
  let offset = cursor?.nextRecordOffset ?? 0;
  let batchNumber = Math.floor(offset / recordsPerBatch) + 1;
  while (offset < ordered.length) {
    const end = Math.min(offset + recordsPerBatch, ordered.length);
    const batchRecords = ordered.slice(offset, end);
    const dossierCounts: Record<string, number> = {};
    const languageCounts: Record<string, number> = {};
    for (const record of batchRecords) {
      const dossier = record.dossierId ?? "general";
      dossierCounts[dossier] = (dossierCounts[dossier] ?? 0) + 1;
      languageCounts[record.language] = (languageCounts[record.language] ?? 0) + 1;
    }
    yield {
      batchNumber,
      firstRecordOffset: offset,
      nextCursor: {
        version: 1,
        seed,
        nextRecordOffset: end,
        sourceRecordCount: records.length,
      },
      records: batchRecords,
      dossierCounts,
      languageCounts,
      isFinalBatch: end === ordered.length,
    };
    offset = end;
    batchNumber += 1;
  }
}
