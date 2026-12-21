/**
 * Import authorized JSONL corpus batches into the BERSA dossier pipeline.
 *
 * This parser is runtime-neutral (Node/browser/Cloudflare Workers), performs no
 * filesystem access and never treats a source URL as proof of a licence.
 */
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";\nimport { BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS } from "./document-limits";

export interface BersaJsonlImportIssue {
  readonly line: number;
  readonly reason: string;
  readonly recordId?: string;
}

export interface BersaJsonlCorpusInput extends CorpusInputRecord {
  readonly candidateId?: string;
  readonly quarantineDocumentId?: string;
}
export interface BersaJsonlImportResult {
  readonly dossierId: string;
  readonly records: readonly BersaJsonlCorpusInput[];
  readonly issues: readonly BersaJsonlImportIssue[];
  readonly linesRead: number;
}

export interface BersaJsonlImportOptions {
  readonly maxLineCharacters?: number;
  readonly maxRecords?: number;
  readonly maxIdCharacters?: number;
}

const AUTHORIZATIONS = new Set<CorpusAuthorization>([
  "public-domain", "cc0", "cc-by", "cc-by-sa", "explicit-permission",
  "user-authorized", "unknown", "restricted",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Each non-empty line must contain id/title/text/language. Rights metadata is
 * optional; imported records are included by default after explicit corpus import.
 * The dossier is supplied by the folder, never trusted from the JSONL payload.
 */
export function importBersaDossierJsonl(
  dossierId: string,
  source: string,
  options: BersaJsonlImportOptions = {},
): BersaJsonlImportResult {
  if (!BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === dossierId)) {
    throw new Error(`Unknown BERSA training dossier: ${dossierId}`);
  }
  const maxLineCharacters = options.maxLineCharacters ?? BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS;
  const maxRecords = options.maxRecords ?? Number.MAX_SAFE_INTEGER;
  const maxIdCharacters = options.maxIdCharacters ?? 200;
  if (!Number.isSafeInteger(maxLineCharacters) || maxLineCharacters < 1
    || !Number.isSafeInteger(maxRecords) || maxRecords < 1
    || !Number.isSafeInteger(maxIdCharacters) || maxIdCharacters < 1 || maxIdCharacters > 1_000) {
    throw new Error("JSONL import limits must be positive safe integers within supported bounds.");
  }

  const records: BersaJsonlCorpusInput[] = [];
  const issues: BersaJsonlImportIssue[] = [];
  const seenIds = new Set<string>();
  const lines = source.split(/\r?\n/);
  let linesRead = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]!;
    if (!raw.trim()) continue;
    linesRead += 1;
    const line = index + 1;
    if (linesRead > maxRecords) {
      issues.push({ line, reason: `Limite de ${maxRecords} enregistrements dépassée.` });
      break;
    }
    if (raw.length > maxLineCharacters) {
      issues.push({ line, reason: `Ligne trop longue (maximum ${maxLineCharacters} caractères).` });
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      issues.push({ line, reason: "JSON invalide." });
      continue;
    }
    if (!isObject(parsed)) {
      issues.push({ line, reason: "Chaque ligne doit contenir un objet JSON." });
      continue;
    }

    const id = typeof parsed["id"] === "string" ? parsed["id"].trim() : "";
    const title = typeof parsed["title"] === "string" ? parsed["title"].trim() : "";
    const text = typeof parsed["text"] === "string" ? parsed["text"] : "";
    const language = typeof parsed["language"] === "string" ? parsed["language"].trim() : "";
    const authorization = typeof parsed["authorization"] === "string" && AUTHORIZATIONS.has(parsed["authorization"] as CorpusAuthorization)
      ? parsed["authorization"] as CorpusAuthorization : "unknown";
    const includeInTraining = parsed["includeInTraining"] === undefined ? true : parsed["includeInTraining"];

    if (!id || !title || !text.trim() || !language) {
      issues.push({ line, reason: "Champs obligatoires absents : id, title, text ou language.", ...(id ? { recordId: id } : {}) });
      continue;
    }
    if (id.length > maxIdCharacters || /[\u0000-\u001f\u007f]/u.test(id)) {
      issues.push({ line, reason: `Identifiant invalide ou supérieur à ${maxIdCharacters} caractères.`, recordId: id.slice(0, maxIdCharacters) });
      continue;
    }
    if (title.length > 300 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(title)) {
      issues.push({ line, reason: "Titre invalide ou supérieur à 300 caractères.", recordId: id });
      continue;
    }
    // BCP 47 "und" represents an undetermined language; preserve the
    // source metadata instead of rejecting otherwise valid corpus records.
    if (!/^(?:und|[a-z]{2,3}(?:-[A-Z]{2})?)$/.test(language)) {
      issues.push({ line, reason: "Code de langue invalide (ex. fr, en, sw).", recordId: id });
      continue;
    }
    if (seenIds.has(id)) {
      issues.push({ line, reason: "Identifiant dupliqué dans ce dossier.", recordId: id });
      continue;
    }
    if (typeof includeInTraining !== "boolean") {
      issues.push({ line, reason: "includeInTraining doit être un booléen explicite.", recordId: id });
      continue;
    }
    if (parsed["userConsent"] !== undefined && typeof parsed["userConsent"] !== "boolean") {
      issues.push({ line, reason: "userConsent doit être un booléen.", recordId: id });
      continue;
    }
    if (parsed["sourceUrl"] !== undefined && typeof parsed["sourceUrl"] !== "string") {
      issues.push({ line, reason: "sourceUrl doit être une chaîne de caractères.", recordId: id });
      continue;
    }
    if (parsed["candidateId"] !== undefined
      && (typeof parsed["candidateId"] !== "string" || !/^[a-f0-9]{64}$/.test(parsed["candidateId"]))) {
      issues.push({ line, reason: "candidateId doit être un identifiant SHA-256 valide.", recordId: id });
      continue;
    }
    if (parsed["quarantineDocumentId"] !== undefined
      && (typeof parsed["quarantineDocumentId"] !== "string" || !/^[0-9a-f-]{36}$/i.test(parsed["quarantineDocumentId"]))) {
      issues.push({ line, reason: "quarantineDocumentId doit être un UUID valide.", recordId: id });
      continue;
    }
    if (parsed["attribution"] !== undefined && typeof parsed["attribution"] !== "string") {
      issues.push({ line, reason: "attribution doit être une chaîne de caractères.", recordId: id });
      continue;
    }
    if (parsed["sourceMetadata"] !== undefined) {
      const metadata = parsed["sourceMetadata"];
      if (!isObject(metadata) || JSON.stringify(metadata).length > 64_000) {
        issues.push({ line, reason: "sourceMetadata doit être un objet JSON valide de 64 000 caractères maximum.", recordId: id });
        continue;
      }
    }

    seenIds.add(id);
    records.push({
      id,
      title,
      text,
      language,
      authorization: authorization as CorpusAuthorization,
      includeInTraining,
      dossierId,
      ...(typeof parsed["sourceUrl"] === "string" ? { sourceUrl: parsed["sourceUrl"] } : {}),
      ...(typeof parsed["candidateId"] === "string" ? { candidateId: parsed["candidateId"] } : {}),
      ...(typeof parsed["quarantineDocumentId"] === "string" ? { quarantineDocumentId: parsed["quarantineDocumentId"] } : {}),
      ...(typeof parsed["attribution"] === "string" ? { attribution: parsed["attribution"] } : {}),
      ...(isObject(parsed["sourceMetadata"]) ? { sourceMetadata: parsed["sourceMetadata"] as NonNullable<CorpusInputRecord["sourceMetadata"]> } : {}),
      ...(parsed["rightsReview"] && typeof parsed["rightsReview"] === "object" && !Array.isArray(parsed["rightsReview"])
        ? { rightsReview: parsed["rightsReview"] as NonNullable<CorpusInputRecord["rightsReview"]> } : {}),
      ...(typeof parsed["userConsent"] === "boolean" ? { userConsent: parsed["userConsent"] } : {}),
    });
  }

  return { dossierId, records, issues, linesRead };
}


export interface BersaJsonlStreamBatch {
  readonly dossierId: string;
  readonly records: readonly CorpusInputRecord[];
  readonly issues: readonly BersaJsonlImportIssue[];
  readonly firstLine: number;
  readonly lastLine: number;
  readonly linesRead: number;
}

export interface BersaJsonlStreamOptions extends BersaJsonlImportOptions {
  readonly batchSize?: number;
}

/**
 * Incrementally imports an async stream of individual JSONL lines.
 * The caller owns the line reader (file, object storage, or network stream);
 * this function retains at most one output batch plus the compact ID index.
 */
export async function* importBersaDossierJsonlLines(
  dossierId: string,
  lines: AsyncIterable<string>,
  options: BersaJsonlStreamOptions = {},
): AsyncGenerator<BersaJsonlStreamBatch, void, void> {
  if (!BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === dossierId)) {
    throw new Error(`Unknown BERSA training dossier: ${dossierId}`);
  }
  const batchSize = options.batchSize ?? 500;
  const maxRecords = options.maxRecords ?? Number.MAX_SAFE_INTEGER;
  const maxLineCharacters = options.maxLineCharacters ?? BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS;
  const maxIdCharacters = options.maxIdCharacters ?? 200;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10_000
    || !Number.isSafeInteger(maxRecords) || maxRecords < 1
    || !Number.isSafeInteger(maxLineCharacters) || maxLineCharacters < 1
    || !Number.isSafeInteger(maxIdCharacters) || maxIdCharacters < 1 || maxIdCharacters > 1_000) {
    throw new Error("Invalid BERSA JSONL streaming limits.");
  }

  const seenIds = new Set<string>();
  let records: CorpusInputRecord[] = [];
  let issues: BersaJsonlImportIssue[] = [];
  let firstLine = 0;
  let lastLine = 0;
  let linesRead = 0;
  let batchLines = 0;
  let lineNumber = 0;

  for await (const rawLine of lines) {
    lineNumber += 1;
    if (!rawLine.trim()) continue;
    linesRead += 1;
    if (linesRead > maxRecords) {
      issues.push({ line: lineNumber, reason: `Limite de ${maxRecords} enregistrements dépassée.` });
      lastLine = lineNumber;
      batchLines += 1;
      break;
    }
    if (firstLine === 0) firstLine = lineNumber;
    lastLine = lineNumber;
    batchLines += 1;

    if (rawLine.length > maxLineCharacters) {
      issues.push({ line: lineNumber, reason: `Ligne trop longue (maximum ${maxLineCharacters} caractères).` });
    } else {
      const parsed = importBersaDossierJsonl(dossierId, rawLine, {
        ...options, maxRecords: 1,
      });
      const record = parsed.records[0];
      if (record && seenIds.has(record.id)) {
        issues.push({ line: lineNumber, reason: "Identifiant dupliqué dans ce dossier.", recordId: record.id });
      } else {
        if (record) {
          seenIds.add(record.id);
          records.push(record);
        }
        issues.push(...parsed.issues.map((issue) => ({ ...issue, line: lineNumber })));
      }
    }

    if (records.length >= batchSize || batchLines >= batchSize) {
      yield { dossierId, records, issues, firstLine, lastLine, linesRead: batchLines };
      records = [];
      issues = [];
      firstLine = 0;
      batchLines = 0;
    }
  }

  if (batchLines > 0 || records.length > 0 || issues.length > 0) {
    yield { dossierId, records, issues, firstLine, lastLine, linesRead: batchLines };
  }
}

/** Import several folder payloads while enforcing globally unique record IDs. */
export function importBersaDossierJsonlBatch(
  sources: Readonly<Record<string, string>>,
  options: BersaJsonlImportOptions = {},
): readonly BersaJsonlImportResult[] {
  const allIds = new Set<string>();
  const results = Object.entries(sources).map(([dossierId, source]) =>
    importBersaDossierJsonl(dossierId, source, options));
  for (const result of results) {
    for (const record of result.records) {
      if (allIds.has(record.id)) {
        throw new Error(`Training record IDs must be globally unique across dossiers: ${record.id}`);
      }
      allIds.add(record.id);
    }
  }
  if (results.length === 0) throw new Error("At least one JSONL dossier source is required.");
  return results;
}
