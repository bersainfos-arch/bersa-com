/**
 * True chunk-streaming JSONL ingestion for large BERSA training corpora.
 *
 * Unlike the string-based importer, this reader never retains the complete
 * source file. It bounds the current line and the current record batch.
 */
import {
  importBersaDossierJsonl,
  type BersaJsonlImportIssue,
  type BersaJsonlImportOptions,
} from "./dossier-jsonl";\nimport { BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS } from "./document-limits";

export interface BersaStreamingJsonlBatch {
  readonly dossierId: string;
  readonly batchNumber: number;
  readonly firstLine: number;
  readonly lastLine: number;
  readonly records: ReturnType<typeof importBersaDossierJsonl>["records"];
  readonly issues: readonly BersaJsonlImportIssue[];
}

export interface BersaStreamingJsonlOptions extends BersaJsonlImportOptions {
  readonly recordsPerBatch?: number;
  readonly maxTotalRecords?: number;
}

/**
 * Consume text chunks from a file/network/storage stream. The caller controls
 * the source; this module only validates and yields bounded batches.
 */
export async function* streamBersaDossierJsonlChunks(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaStreamingJsonlOptions = {},
): AsyncGenerator<BersaStreamingJsonlBatch, void, undefined> {
  const recordsPerBatch = options.recordsPerBatch ?? 500;
  const maxLineCharacters = options.maxLineCharacters ?? BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS;
  const maxTotalRecords = options.maxTotalRecords ?? Number.MAX_SAFE_INTEGER;
  for (const [name, value] of Object.entries({ recordsPerBatch, maxLineCharacters, maxTotalRecords })) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive safe integer.`);
  }

  const seenIds = new Set<string>();
  let lineBuffer = "";
  let droppingLongLine = false;
  let physicalLine = 0;
  let totalNonEmptyLines = 0;
  let batchNumber = 0;
  let batchFirstLine = 0;
  let batchLastLine = 0;
  let batchLines: string[] = [];
  let oversizedIssues: BersaJsonlImportIssue[] = [];

  const emit = (): BersaStreamingJsonlBatch | undefined => {
    if (batchLines.length === 0 && oversizedIssues.length === 0) return undefined;
    const imported = batchLines.length
      ? importBersaDossierJsonl(dossierId, batchLines.join("\n"), {
          ...options,
          maxLineCharacters,
          maxRecords: recordsPerBatch,
        })
      : null;
    const issues: BersaJsonlImportIssue[] = [...oversizedIssues];
    if (imported) {
      issues.push(...imported.issues.map((issue) => ({
        ...issue,
        line: issue.line + batchFirstLine - 1,
      })));
    }
    const records = (imported?.records ?? []).filter((record) => {
      if (seenIds.has(record.id)) {
        issues.push({
          line: batchFirstLine,
          recordId: record.id,
          reason: "Identifiant dupliqué dans un lot précédent du même dossier.",
        });
        return false;
      }
      seenIds.add(record.id);
      return true;
    });
    batchNumber += 1;
    const result: BersaStreamingJsonlBatch = {
      dossierId,
      batchNumber,
      firstLine: batchFirstLine || physicalLine,
      lastLine: batchLastLine || physicalLine,
      records,
      issues,
    };
    batchLines = [];
    oversizedIssues = [];
    batchFirstLine = 0;
    batchLastLine = 0;
    return result;
  };

  const acceptLine = (line: string, tooLong: boolean) => {
    physicalLine += 1;
    if (!line.trim() && !tooLong) return;
    totalNonEmptyLines += 1;
    if (totalNonEmptyLines > maxTotalRecords) {
      throw new Error(`Limite globale de ${maxTotalRecords} lignes non vides dépassée.`);
    }
    if (batchLines.length === 0 && oversizedIssues.length === 0) batchFirstLine = physicalLine;
    batchLastLine = physicalLine;
    if (tooLong) {
      oversizedIssues.push({
        line: physicalLine,
        reason: `Ligne trop longue (maximum ${maxLineCharacters} caractères).`,
      });
      return;
    }
    batchLines.push(line);
  };

  const flushIfFull = (): BersaStreamingJsonlBatch | undefined => {
    if (batchLines.length + oversizedIssues.length < recordsPerBatch) return undefined;
    return emit();
  };

  for await (const chunk of chunks) {
    if (typeof chunk !== "string") throw new Error("Chaque fragment JSONL doit être une chaîne.");
    let cursor = 0;
    while (cursor < chunk.length) {
      const newline = chunk.indexOf("\n", cursor);
      const end = newline === -1 ? chunk.length : newline;
      const fragment = chunk.slice(cursor, end).replace(/\r$/, "");
      cursor = newline === -1 ? chunk.length : newline + 1;
      if (droppingLongLine) {
        if (newline !== -1) {
          droppingLongLine = false;
          acceptLine("", true);
          const emitted = flushIfFull();
          if (emitted) yield emitted;
        }
        continue;
      }
      if (lineBuffer.length + fragment.length > maxLineCharacters) {
        lineBuffer = "";
        droppingLongLine = true;
      } else {
        lineBuffer += fragment;
      }
      if (newline !== -1) {
        if (droppingLongLine) {
          droppingLongLine = false;
          acceptLine("", true);
        } else {
          acceptLine(lineBuffer, false);
          lineBuffer = "";
        }
        const emitted = flushIfFull();
        if (emitted) yield emitted;
      }
    }
  }

  if (droppingLongLine) {
    acceptLine("", true);
  } else if (lineBuffer.length > 0) {
    acceptLine(lineBuffer.replace(/\r$/, ""), false);
  }
  const finalBatch = emit();
  if (finalBatch) yield finalBatch;
}
