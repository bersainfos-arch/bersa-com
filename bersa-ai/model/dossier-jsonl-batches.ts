/**
 * Bounded-batch JSONL reader for large BERSA training dossier files.
 *
 * It yields validated batches progressively and keeps a global ID set so
 * duplicate identifiers cannot pass merely because they occur in different
 * batches. The caller remains responsible for corpus-wide content deduplication.
 */
import {
  importBersaDossierJsonl,
  type BersaJsonlImportIssue,
  type BersaJsonlImportOptions,
  type BersaJsonlImportResult,
} from "./dossier-jsonl";

export interface BersaJsonlBatch {
  readonly dossierId: string;
  readonly batchNumber: number;
  readonly firstLine: number;
  readonly lastLine: number;
  readonly records: BersaJsonlImportResult["records"];
  readonly issues: readonly BersaJsonlImportIssue[];
}

export interface BersaJsonlBatchOptions extends BersaJsonlImportOptions {
  readonly recordsPerBatch?: number;
}

/**
 * Incrementally scans a JSONL string without source.split() or retaining all
 * parsed records. Empty lines are ignored; line numbers remain file-relative.
 */
export function* streamBersaDossierJsonlBatches(
  dossierId: string,
  source: string,
  options: BersaJsonlBatchOptions = {},
): Generator<BersaJsonlBatch, void, undefined> {
  const recordsPerBatch = options.recordsPerBatch ?? 500;
  if (!Number.isSafeInteger(recordsPerBatch) || recordsPerBatch < 1) {
    throw new Error("recordsPerBatch must be a positive safe integer.");
  }

  const seenIds = new Set<string>();
  let batchLines: string[] = [];
  let batchFirstLine = 0;
  let physicalLine = 0;
  let batchNumber = 0;
  let cursor = 0;

  const emit = (): BersaJsonlBatch | undefined => {
    if (batchLines.length === 0) return undefined;
    const imported = importBersaDossierJsonl(
      dossierId,
      batchLines.join("\n"),
      { ...options, maxRecords: recordsPerBatch },
    );
    const issues: BersaJsonlImportIssue[] = imported.issues.map((issue) => ({
      ...issue,
      line: issue.line + batchFirstLine - 1,
    }));
    for (const record of imported.records) {
      if (seenIds.has(record.id)) {
        issues.push({
          line: batchFirstLine,
          recordId: record.id,
          reason: "Identifiant dupliqué dans un lot précédent du même dossier.",
        });
      } else {
        seenIds.add(record.id);
      }
    }
    batchNumber += 1;
    const result: BersaJsonlBatch = {
      dossierId,
      batchNumber,
      firstLine: batchFirstLine,
      lastLine: physicalLine,
      records: imported.records.filter((record) => {
        // Keep only first occurrences across batches.
        const count = seenIds.has(record.id);
        return count;
      }),
      issues,
    };
    batchLines = [];
    batchFirstLine = 0;
    return result;
  };

  while (cursor < source.length) {
    const newline = source.indexOf("\n", cursor);
    const end = newline === -1 ? source.length : newline;
    const line = source.slice(cursor, end).replace(/\r$/, "");
    cursor = newline === -1 ? source.length : newline + 1;
    physicalLine += 1;
    if (!line.trim()) continue;
    if (batchLines.length === 0) batchFirstLine = physicalLine;
    batchLines.push(line);
    if (batchLines.length >= recordsPerBatch) {
      const result = emit();
      if (result) yield result;
    }
  }
  const finalBatch = emit();
  if (finalBatch) yield finalBatch;
}
