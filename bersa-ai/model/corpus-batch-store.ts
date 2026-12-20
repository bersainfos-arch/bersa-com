/**
 * Durable, restartable storage for provenance-checked BERSA corpus batches.
 *
 * A single writer per corpus prefix is required. Batch payloads are written
 * before the manifest, so an interrupted write cannot publish partial data.
 */
import { corpusFingerprint, hasObviousTextCorruption, type PreparedCorpusRecord } from "../src/corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaCorpusStoredBatch {
  readonly dossierId: string;
  readonly batchNumber: number;
  readonly recordCount: number;
  readonly rejectedCount: number;
  readonly firstLine: number;
  readonly lastLine: number;
  readonly contentKey: string;
  /** SHA-256 of the exact serialized batch bytes. */
  readonly payloadSha256?: string;
}

export interface BersaCorpusRejectionDiagnostic {
  readonly dossierId: string;
  readonly recordedAt: string;
  readonly rejectedCount: number;
  readonly reasons: readonly { readonly reason: string; readonly count: number }[];
}

export interface BersaCorpusStoreManifest {
  readonly format: "BERSA-CORPUS-BATCHES";
  readonly version: 1;
  readonly corpusId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly batches: readonly BersaCorpusStoredBatch[];
  readonly acceptedRecords: number;
  readonly rejectedRecords: number;
  /** Immutable batch payloads stay intact; tombstones exclude deleted sources from future training. */
  readonly removedRecordIds?: readonly string[];
  /** Durable diagnostics for rejected records that were not written as empty batches. */
  readonly rejectionDiagnostics?: readonly BersaCorpusRejectionDiagnostic[];
}

export interface BersaCorpusStoreOptions {
  readonly prefix: string;
  readonly corpusId: string;
}

/** Stable generation fingerprint for the exact published corpus manifest. */
export function fingerprintBersaCorpusManifest(manifest: BersaCorpusStoreManifest): string {
  const serialized = JSON.stringify(manifest);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < serialized.length; index += 1) {
    const code = serialized.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return first.toString(16).padStart(8, "0") + second.toString(16).padStart(8, "0");
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", copy.buffer)))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safePart(value: string): string {
  const part = value.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(part) || part.includes("..")) {
    throw new Error("Invalid BERSA corpus storage identifier.");
  }
  return part;
}

const BERSA_DOSSIER_IDS = new Set([
  "general", "education", "science", "mathematics", "law-governance",
  "history-culture", "technology", "economy-development", "health", "environment",
]);

function parseManifest(bytes: Uint8Array, corpusId: string, prefix: string): BersaCorpusStoreManifest {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA corpus manifest is not valid JSON.");
  }
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA corpus manifest.");
  const manifest = value as BersaCorpusStoreManifest;
  if (manifest.format !== "BERSA-CORPUS-BATCHES" || manifest.version !== 1
    || manifest.corpusId !== corpusId || !Array.isArray(manifest.batches)
    || !Number.isSafeInteger(manifest.acceptedRecords) || manifest.acceptedRecords < 0
    || !Number.isSafeInteger(manifest.rejectedRecords) || manifest.rejectedRecords < 0) {
    throw new Error("Unsupported or inconsistent BERSA corpus manifest.");
  }
  if (typeof manifest.createdAt !== "string" || !Number.isFinite(Date.parse(manifest.createdAt))
    || typeof manifest.updatedAt !== "string" || !Number.isFinite(Date.parse(manifest.updatedAt))
    || Date.parse(manifest.updatedAt) < Date.parse(manifest.createdAt)) {
    throw new Error("Invalid BERSA corpus manifest timestamps.");
  }
  if (manifest.removedRecordIds !== undefined) {
    if (!Array.isArray(manifest.removedRecordIds)
      || manifest.removedRecordIds.length > manifest.acceptedRecords
      || manifest.removedRecordIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 128)
      || new Set(manifest.removedRecordIds).size !== manifest.removedRecordIds.length) {
      throw new Error("Invalid BERSA corpus removed-record tombstones.");
    }
  }
  if (manifest.rejectionDiagnostics !== undefined) {
    if (!Array.isArray(manifest.rejectionDiagnostics) || manifest.rejectionDiagnostics.length > 100) {
      throw new Error("Invalid BERSA corpus rejection diagnostics.");
    }
    for (const diagnostic of manifest.rejectionDiagnostics) {
      if (!diagnostic || !BERSA_DOSSIER_IDS.has(diagnostic.dossierId)
        || typeof diagnostic.recordedAt !== "string" || !Number.isFinite(Date.parse(diagnostic.recordedAt))
        || !Number.isSafeInteger(diagnostic.rejectedCount) || diagnostic.rejectedCount < 1
        || !Array.isArray(diagnostic.reasons) || diagnostic.reasons.length > 20
        || diagnostic.reasons.some((item: unknown) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return true;
          const reason = (item as Record<string, unknown>)["reason"];
          const count = (item as Record<string, unknown>)["count"];
          return typeof reason !== "string" || !reason.trim() || reason.length > 240
            || !Number.isSafeInteger(count) || Number(count) < 1;
        })) {
        throw new Error("Invalid BERSA corpus rejection diagnostic entry.");
      }
    }
  }
  const keys = new Set<string>();
  const batchIds = new Set<string>();
  let accepted = 0;
  let rejected = 0;
  for (const batch of manifest.batches) {
    if (!batch || typeof batch.dossierId !== "string" || !BERSA_DOSSIER_IDS.has(batch.dossierId)
      || !Number.isSafeInteger(batch.batchNumber) || batch.batchNumber < 1
      || !Number.isSafeInteger(batch.recordCount) || batch.recordCount < 0
      || !Number.isSafeInteger(batch.rejectedCount) || batch.rejectedCount < 0
      || !Number.isSafeInteger(batch.firstLine) || batch.firstLine < 1
      || !Number.isSafeInteger(batch.lastLine) || batch.lastLine < batch.firstLine
      || typeof batch.contentKey !== "string" || keys.has(batch.contentKey)
      || (batch.payloadSha256 !== undefined && (typeof batch.payloadSha256 !== "string" || !/^[a-f0-9]{64}$/.test(batch.payloadSha256)))
      || batch.contentKey !== `${safePart(prefix)}/${safePart(corpusId)}/batches/${batch.dossierId}/${String(batch.batchNumber).padStart(8, "0")}.json`
      || batchIds.has(`${batch.dossierId}:${batch.batchNumber}`)) {
      throw new Error("Invalid BERSA corpus batch metadata.");
    }
    keys.add(batch.contentKey);
    batchIds.add(`${batch.dossierId}:${batch.batchNumber}`);
    accepted += batch.recordCount;
    rejected += batch.rejectedCount;
  }
  if (accepted !== manifest.acceptedRecords || rejected !== manifest.rejectedRecords) {
    throw new Error("BERSA corpus manifest totals do not match its batches.");
  }
  return manifest;
}

function indexKey(prefix: string, corpusId: string, kind: "ids" | "content" | "documents", value: string): string {
  if (!value || value.length > 1000) throw new Error("Invalid BERSA corpus index value.");
  return `${safePart(prefix)}/${safePart(corpusId)}/index/${kind}/${encodeURIComponent(value)}.json`;
}

/** Check persistent ID and content indexes; orphan markers are ignored until manifest publication. */
export async function filterBersaCorpusDuplicates(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
  records: readonly PreparedCorpusRecord[],
  manifest?: BersaCorpusStoreManifest | null,
): Promise<{ records: PreparedCorpusRecord[]; duplicates: PreparedCorpusRecord[] }> {
  // Validate storage namespace even when a caller supplies a cached manifest.
  const safeOptions = { prefix: safePart(options.prefix), corpusId: safePart(options.corpusId) };
  const current = manifest === undefined ? await readBersaCorpusStoreManifest(store, safeOptions) : manifest;
  const committedBatches = new Map((current?.batches ?? []).map((batch) => [batch.contentKey, batch]));
  const committedKeys = new Set(committedBatches.keys());
  const removedRecordIds = new Set(current?.removedRecordIds ?? []);
  const activeRecordsByKey = new Map<string, readonly PreparedCorpusRecord[]>();
  const accepted: PreparedCorpusRecord[] = [];
  const duplicates: PreparedCorpusRecord[] = [];
  const localIds = new Set<string>();
  const localFingerprints = new Set<string>();
  for (const record of records) {
    if (localIds.has(record["id"]) || localFingerprints.has(record["contentFingerprint"])) {
      duplicates.push(record);
      continue;
    }
    localIds.add(record["id"]);
    localFingerprints.add(record["contentFingerprint"]);
    const [idBytes, contentBytes] = await Promise.all([
      store.get(indexKey(safeOptions.prefix, safeOptions.corpusId, "ids", record["id"])),
      store.get(indexKey(safeOptions.prefix, safeOptions.corpusId, "content", record["contentFingerprint"])),
    ]);
    let committedDuplicate = false;
    for (const bytes of [idBytes, contentBytes]) {
      if (!bytes) continue;
      let marker: unknown;
      // The manifest is authoritative. A malformed or orphaned index marker
      // must not block an otherwise valid document from entering the corpus.
      // The next committed batch rewrites the marker from verified record data.
      try { marker = JSON.parse(new TextDecoder().decode(bytes)); }
      catch { continue; }
      if (!marker || typeof marker !== "object" || typeof (marker as {contentKey?: unknown}).contentKey !== "string") {
        continue;
      }
      const contentKey = (marker as {contentKey: string}).contentKey;
      if (committedKeys.has(contentKey)) {
        let batchRecords = activeRecordsByKey.get(contentKey);
        if (!batchRecords) {
          batchRecords = await readBersaPreparedCorpusBatch(store, contentKey, committedBatches.get(contentKey)?.payloadSha256);
          activeRecordsByKey.set(contentKey, batchRecords);
        }
        if (batchRecords.some((existing) => !removedRecordIds.has(existing.id)
          && (existing.id === record.id || existing.contentFingerprint === record.contentFingerprint))) {
          committedDuplicate = true;
        }
      }
    }
    if (committedDuplicate) duplicates.push(record);
    else accepted.push(record);
  }
  return { records: accepted, duplicates };
}

export async function readBersaCorpusStoreManifest(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
): Promise<BersaCorpusStoreManifest | null> {
  const prefix = safePart(options.prefix);
  const corpusId = safePart(options.corpusId);
  const bytes = await store.get(`${prefix}/${corpusId}/manifest.json`);
  return bytes ? parseManifest(bytes, corpusId, prefix) : null;
}

/**
 * Persist rejection-only attempts in the mutable manifest. This records why
 * quarantine documents did not enter training without fabricating an empty
 * batch or changing the accepted/rejected batch totals.
 */
export async function appendBersaCorpusRejectionDiagnostics(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
  input: {
    readonly dossierId: string;
    readonly rejectedCount: number;
    readonly reasons: readonly { readonly reason: string; readonly count: number }[];
  },
): Promise<BersaCorpusStoreManifest> {
  const prefix = safePart(options.prefix);
  const corpusId = safePart(options.corpusId);
  const dossierId = safePart(input.dossierId);
  if (!BERSA_DOSSIER_IDS.has(dossierId)
    || !Number.isSafeInteger(input.rejectedCount) || input.rejectedCount < 1
    || !Array.isArray(input.reasons) || input.reasons.length > 20
    || input.reasons.some((item) => !item || typeof item.reason !== "string"
      || !item.reason.trim() || item.reason.length > 240
      || !Number.isSafeInteger(item.count) || item.count < 1)) {
    throw new Error("Invalid BERSA corpus rejection diagnostic input.");
  }
  const manifestKey = `${prefix}/${corpusId}/manifest.json`;
  const current = await readBersaCorpusStoreManifest(store, { prefix, corpusId });
  const now = new Date().toISOString();
  const diagnostic: BersaCorpusRejectionDiagnostic = {
    dossierId,
    recordedAt: now,
    rejectedCount: input.rejectedCount,
    reasons: input.reasons.slice(0, 20).map((item) => ({
      reason: item.reason.trim().slice(0, 240),
      count: item.count,
    })),
  };
  const next: BersaCorpusStoreManifest = {
    format: "BERSA-CORPUS-BATCHES",
    version: 1,
    corpusId,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
    batches: current?.batches ?? [],
    acceptedRecords: current?.acceptedRecords ?? 0,
    rejectedRecords: current?.rejectedRecords ?? 0,
    ...(current?.removedRecordIds?.length ? { removedRecordIds: current.removedRecordIds } : {}),
    rejectionDiagnostics: [...(current?.rejectionDiagnostics ?? []), diagnostic].slice(-100),
  };
  await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(next)), {
    "content-type": "application/json",
    "bersa-format": "corpus-manifest-v1",
    "bersa-mutable": "true",
  });
  return next;
}

/**
 * Persist one technically prepared batch. The caller must run
 * prepareTrainingCorpus first and pass only its accepted records.
 */
export async function appendBersaPreparedCorpusBatch(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
  input: {
    readonly dossierId: string;
    readonly batchNumber: number;
    readonly firstLine: number;
    readonly lastLine: number;
    readonly records: readonly PreparedCorpusRecord[];
    readonly rejectedCount: number;
  },
): Promise<BersaCorpusStoreManifest> {
  const prefix = safePart(options.prefix);
  const corpusId = safePart(options.corpusId);
  const dossierId = safePart(input.dossierId);
  if (!Number.isSafeInteger(input.batchNumber) || input.batchNumber < 1
    || !Number.isSafeInteger(input.firstLine) || input.firstLine < 1
    || !Number.isSafeInteger(input.lastLine) || input.lastLine < input.firstLine
    || !Number.isSafeInteger(input.rejectedCount) || input.rejectedCount < 0) {
    throw new Error("Invalid BERSA corpus batch counters.");
  }
  if (!BERSA_DOSSIER_IDS.has(dossierId)) {
    throw new Error("Unknown BERSA corpus dossier.");
  }
  const batchIds = new Set<string>();
  const batchFingerprints = new Set<string>();
  for (const record of input.records) {
    if (record["dossierId"] !== dossierId) throw new Error("Corpus batch contains a record from another dossier.");
    if (!record["contentFingerprint"] || record["contentFingerprint"] !== corpusFingerprint(record["text"])) {
      throw new Error("Corpus batch contains a record with an invalid content fingerprint.");
    }
    if (!record["text"].trim() || record["characterCount"] !== record["text"].length
      || hasObviousTextCorruption(record["text"])) {
      throw new Error("Corpus batch contains corrupted or inconsistent source text.");
    }
    try {
      const source = new URL(record["sourceUrl"] ?? "");
      if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) {
        throw new Error("invalid");
      }
    } catch {
      throw new Error("Corpus batch contains an invalid source URL.");
    }
    if (!record["attribution"]?.trim() || !record["authorization"] || !record["sourceUrl"]?.trim()) {
      throw new Error("BERSA corpus records require source attribution and a traceable source URL.");
    }
    if (batchIds.has(record["id"]) || batchFingerprints.has(record["contentFingerprint"])) {
      throw new Error("Corpus batch contains duplicate record IDs or content.");
    }
    batchIds.add(record["id"]);
    batchFingerprints.add(record["contentFingerprint"]);
  }

  const manifestKey = `${prefix}/${corpusId}/manifest.json`;
  const currentBytes = await store.get(manifestKey);
  const current = currentBytes ? parseManifest(currentBytes, corpusId, prefix) : null;
  const previous = current?.batches ?? [];
  const existingBatch = previous.find((batch) =>
    batch.dossierId === dossierId && batch.batchNumber === input.batchNumber);
  const contentKey = `${prefix}/${corpusId}/batches/${dossierId}/${String(input.batchNumber).padStart(8, "0")}.json`;
  const encoded = new TextEncoder().encode(JSON.stringify(input.records));
  const payloadSha256 = await sha256Hex(encoded);
  const existingPayload = await store.get(contentKey);
  if (existingBatch) {
    const identical = existingBatch.contentKey === contentKey
      && existingBatch.recordCount === input.records.length
      && existingBatch.rejectedCount === input.rejectedCount
      && existingBatch.firstLine === input.firstLine
      && existingBatch.lastLine === input.lastLine
      && existingPayload !== null
      && existingPayload.length === encoded.length
      && existingPayload.every((byte, index) => byte === encoded[index]);
    if (identical) {
      if (existingBatch.payloadSha256 === payloadSha256) {
        // Idempotent retries also repair indexes lost by an interrupted
        // earlier publication. The committed manifest and batch are verified
        // above, so rebuilding these pointers cannot admit new source text.
        const marker = new TextEncoder().encode(JSON.stringify({ contentKey }));
        const indexedAt = new Date().toISOString();
        for (const record of input.records) {
          await store.put(indexKey(prefix, corpusId, "ids", record["id"]), marker, {
            "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
          });
          await store.put(indexKey(prefix, corpusId, "content", record["contentFingerprint"]), marker, {
            "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
          });
          const documentIndex = {
            format: "BERSA-CORPUS-DOCUMENT-INDEX",
            version: 1,
            documentId: record["id"],
            dossierId,
            contentKey,
            contentFingerprint: record["contentFingerprint"],
            sourceUrl: record["sourceUrl"],
            title: record["title"],
            language: record["language"],
            characterCount: record["characterCount"],
            mediaType: typeof record["sourceMetadata"]?.mediaType === "string"
              ? record["sourceMetadata"].mediaType : "text/plain",
            indexedAt,
          };
          await store.put(indexKey(prefix, corpusId, "documents", record["id"]), new TextEncoder().encode(JSON.stringify(documentIndex)), {
            "content-type": "application/json", "bersa-format": "corpus-document-index-v1", "bersa-mutable": "true",
          });
        }
        return current!;
      }
      if (existingBatch.payloadSha256 === undefined) {
        throw new Error("Legacy BERSA corpus batch has no trusted SHA-256; re-ingest from the reviewed source into a new corpus generation.");
      }
      throw new Error("BERSA corpus batch manifest SHA-256 does not match its stored payload.");
    }
    throw new Error("BERSA corpus batch already exists with different content; overwrite refused.");
  }
  if (existingPayload) {
    const identical = existingPayload.length === encoded.length
      && existingPayload.every((byte, index) => byte === encoded[index]);
    if (!identical) {
      // The manifest has no entry for this batch identity (checked above), so
      // this object is an unpublished orphan left by an interrupted ingestion.
      // A committed payload is immutable; only this unreferenced object may be
      // replaced so a corrected/replayed source can resume at the same batch key.
      if (current?.batches.some((batch) => batch.contentKey === contentKey)) {
        throw new Error("BERSA corpus batch payload is referenced by the manifest and cannot be replaced.");
      }
      await store.put(contentKey, encoded, {
        "content-type": "application/json",
        "bersa-format": "prepared-corpus-batch-v1",
      });
    }
  } else {
    await store.put(contentKey, encoded, {
      "content-type": "application/json",
      "bersa-format": "prepared-corpus-batch-v1",
    });
  }

  const now = new Date().toISOString();
  // Publish index markers before the manifest. A marker is effective only
  // after its contentKey appears in the manifest, making crash recovery safe.
  for (const record of input.records) {
    const marker = new TextEncoder().encode(JSON.stringify({ contentKey }));
    await store.put(indexKey(prefix, corpusId, "ids", record["id"]), marker, {
      "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
    });
    await store.put(indexKey(prefix, corpusId, "content", record["contentFingerprint"]), marker, {
      "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
    });
    // Durable per-document index: PDF, office and plain-text sources all
    // receive a compact pointer to their immutable, verified batch record.
    const documentIndex = {
      format: "BERSA-CORPUS-DOCUMENT-INDEX",
      version: 1,
      documentId: record["id"],
      dossierId,
      contentKey,
      contentFingerprint: record["contentFingerprint"],
      sourceUrl: record["sourceUrl"],
      title: record["title"],
      language: record["language"],
      characterCount: record["characterCount"],
      mediaType: typeof record["sourceMetadata"]?.mediaType === "string"
        ? record["sourceMetadata"].mediaType : "text/plain",
      indexedAt: now,
    };
    await store.put(indexKey(prefix, corpusId, "documents", record["id"]), new TextEncoder().encode(JSON.stringify(documentIndex)), {
      "content-type": "application/json", "bersa-format": "corpus-document-index-v1", "bersa-mutable": "true",
    });
  }

  const batch: BersaCorpusStoredBatch = {
    dossierId,
    batchNumber: input.batchNumber,
    recordCount: input.records.length,
    rejectedCount: input.rejectedCount,
    firstLine: input.firstLine,
    lastLine: input.lastLine,
    contentKey,
    payloadSha256,
  };
  const next: BersaCorpusStoreManifest = {
    format: "BERSA-CORPUS-BATCHES",
    version: 1,
    corpusId,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
    batches: [...previous, batch],
    acceptedRecords: (current?.acceptedRecords ?? 0) + batch.recordCount,
    rejectedRecords: (current?.rejectedRecords ?? 0) + batch.rejectedCount,
    ...(current?.removedRecordIds?.length ? { removedRecordIds: current.removedRecordIds } : {}),
    ...(current?.rejectionDiagnostics ? { rejectionDiagnostics: current.rejectionDiagnostics } : {}),
  };
  await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(next)), {
    "content-type": "application/json",
    "bersa-format": "corpus-manifest-v1",
    "bersa-mutable": "true",
  });
  return next;
}

/**
 * Rebuild every per-document pointer from the authoritative manifest.
 * Safe to rerun after partial writes, deployment interruptions or legacy imports.
 * Immutable batch payloads are checksum-verified before any index is published.
 */
export async function rebuildBersaCorpusDocumentIndexes(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
): Promise<{ readonly scannedRecords: number; readonly indexedRecords: number; readonly removedRecords: number; readonly unverifiedRecords: number }> {
  const prefix = safePart(options.prefix);
  const corpusId = safePart(options.corpusId);
  const manifest = await readBersaCorpusStoreManifest(store, { prefix, corpusId });
  if (!manifest) return { scannedRecords: 0, indexedRecords: 0, removedRecords: 0, unverifiedRecords: 0 };

  const removed = new Set(manifest.removedRecordIds ?? []);
  const now = new Date().toISOString();
  let scannedRecords = 0;
  let indexedRecords = 0;
  let removedRecords = 0;
  let unverifiedRecords = 0;
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();

  for (const batch of manifest.batches) {
    if (!batch.payloadSha256) {
      // Legacy batch is retained but skipped: never index unverified bytes.
      unverifiedRecords += batch.recordCount;
      continue;
    }
    const records = await readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256);
    if (records.length !== batch.recordCount) {
      throw new Error("Cannot rebuild BERSA indexes: committed batch count mismatch.");
    }
    for (const record of records) {
      scannedRecords += 1;
      if (record.dossierId !== batch.dossierId || seenIds.has(record.id)
        || seenFingerprints.has(record.contentFingerprint)) {
        throw new Error("Cannot rebuild BERSA indexes: inconsistent or duplicate committed document.");
      }
      seenIds.add(record.id);
      seenFingerprints.add(record.contentFingerprint);
      const contentKey = batch.contentKey;
      const marker = new TextEncoder().encode(JSON.stringify({ contentKey }));
      await store.put(indexKey(prefix, corpusId, "ids", record.id), marker, {
        "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
      });
      await store.put(indexKey(prefix, corpusId, "content", record.contentFingerprint), marker, {
        "content-type": "application/json", "bersa-format": "corpus-index-v1", "bersa-mutable": "true",
      });
      const isActive = !removed.has(record.id);
      const documentIndex = {
        format: "BERSA-CORPUS-DOCUMENT-INDEX",
        version: 1,
        documentId: record.id,
        dossierId: batch.dossierId,
        contentKey,
        contentFingerprint: record.contentFingerprint,
        sourceUrl: record.sourceUrl,
        title: record.title,
        language: record.language,
        characterCount: record.characterCount,
        mediaType: typeof record.sourceMetadata?.mediaType === "string"
          ? record.sourceMetadata.mediaType : "text/plain",
        active: isActive,
        indexedAt: now,
      };
      await store.put(indexKey(prefix, corpusId, "documents", record.id), new TextEncoder().encode(JSON.stringify(documentIndex)), {
        "content-type": "application/json", "bersa-format": "corpus-document-index-v1", "bersa-mutable": "true",
      });
      if (isActive) indexedRecords += 1;
      else removedRecords += 1;
    }
  }
  if (scannedRecords + unverifiedRecords !== manifest.acceptedRecords) {
    throw new Error("Cannot rebuild BERSA indexes: scanned total differs from the authoritative manifest.");
  }
  return { scannedRecords, indexedRecords, removedRecords, unverifiedRecords };
}

/** Mark already-persisted source records as removed without mutating immutable batch payloads. */
export async function markBersaCorpusRecordsRemoved(
  store: BersaArtifactStore,
  options: BersaCorpusStoreOptions,
  recordIds: readonly string[],
): Promise<number> {
  const prefix = safePart(options.prefix);
  const corpusId = safePart(options.corpusId);
  if (!Array.isArray(recordIds) || recordIds.length < 1 || recordIds.length > 500
    || recordIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 128)) {
    throw new Error("Invalid BERSA corpus record-removal request.");
  }
  const current = await readBersaCorpusStoreManifest(store, { prefix, corpusId });
  if (!current) return 0;
  const requested = new Set(recordIds);
  const found = new Set<string>();
  const batchByKey = new Map(current.batches.map((batch) => [batch.contentKey, batch]));
  // A batch is published to the manifest only after its per-record ID
  // pointers are stored, so a missing pointer means the record was not committed.
  for (const recordId of requested) {
    const markerBytes = await store.get(indexKey(prefix, corpusId, "ids", recordId));
    if (!markerBytes) continue;
    let marker: unknown;
    try { marker = JSON.parse(new TextDecoder().decode(markerBytes)); }
    catch { throw new Error("BERSA corpus ID index is corrupted during document deletion."); }
    const contentKey = marker && typeof marker === "object"
      ? (marker as { contentKey?: unknown }).contentKey : null;
    if (typeof contentKey !== "string") throw new Error("BERSA corpus ID index has an invalid marker.");
    const batch = batchByKey.get(contentKey);
    if (!batch) continue;
    const records = await readBersaPreparedCorpusBatch(store, contentKey, batch.payloadSha256);
    if (records.some((record) => record.id === recordId)) found.add(recordId);
  }
  // Older batches may predate ID pointers. Scan only when a requested ID
  // could not be resolved by the index, preserving deletion correctness.
  if (found.size < requested.size) {
    for (const batch of current.batches) {
      const records = await readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256);
      for (const record of records) if (requested.has(record.id)) found.add(record.id);
      if (found.size === requested.size) break;
    }
  }
  if (!found.size) return 0;
  const removedRecordIds = [...new Set([...(current.removedRecordIds ?? []), ...found])].sort();
  const next: BersaCorpusStoreManifest = {
    ...current,
    updatedAt: new Date().toISOString(),
    removedRecordIds,
  };
  await store.put(`${prefix}/${corpusId}/manifest.json`, new TextEncoder().encode(JSON.stringify(next)), {
    "content-type": "application/json",
    "bersa-format": "corpus-manifest-v1",
    "bersa-mutable": "true",
  });
  return found.size;
}

/** Re-read a persisted batch and validate its shape before downstream use. */
export async function readBersaPreparedCorpusBatch(
  store: BersaArtifactStore,
  contentKey: string,
  expectedPayloadSha256?: string,
): Promise<readonly PreparedCorpusRecord[]> {
  if (!contentKey || contentKey.startsWith("/") || contentKey.includes("..") || contentKey.includes("\\\\")) {
    throw new Error("Invalid BERSA corpus batch key.");
  }
  const bytes = await store.get(contentKey);
  if (!bytes) throw new Error("BERSA corpus batch payload is missing.");
  if (expectedPayloadSha256 !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(expectedPayloadSha256)
      || await sha256Hex(bytes) !== expectedPayloadSha256) {
      throw new Error("BERSA corpus batch payload SHA-256 does not match its published manifest.");
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA corpus batch payload is not valid JSON.");
  }
  if (!Array.isArray(parsed)) throw new Error("BERSA corpus batch payload must be an array.");
  for (const value of parsed) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("BERSA corpus batch contains an invalid prepared record.");
    }
    const record = value as Record<string, unknown>;
    if (typeof record["id"] !== "string" || !record["id"].trim()
      || typeof record["title"] !== "string" || typeof record["text"] !== "string"
      // Preserve the valid BCP 47 "und" tag for undetermined source language.
      || typeof record["language"] !== "string" || !/^(?:und|[a-z]{2,3}(?:-[A-Z]{2})?)$/u.test(record["language"])
      || typeof record["dossierId"] !== "string" || !BERSA_DOSSIER_IDS.has(record["dossierId"])
      || typeof record["contentFingerprint"] !== "string" || !/^[a-f0-9]{16}$/i.test(record["contentFingerprint"])
      || typeof record["attribution"] !== "string" || !record["attribution"].trim()
      || typeof record["authorization"] !== "string"
      || !Number.isSafeInteger(record["characterCount"]) || (record["characterCount"] as number) < 0
      || typeof record["sourceUrl"] !== "string" || !record["sourceUrl"].trim()
      || (record["split"] !== "train" && record["split"] !== "validation" && record["split"] !== "test")) {
      throw new Error("BERSA corpus batch contains an invalid prepared record.");
    }
    if (record["characterCount"] !== (record["text"] as string).length
      || !(record["text"] as string).trim()
      || record["contentFingerprint"] !== corpusFingerprint(record["text"] as string)
      || hasObviousTextCorruption(record["text"] as string)) {
      throw new Error("BERSA corpus batch contains altered, corrupted or inconsistent source text.");
    }
    try {
      const source = new URL(record["sourceUrl"] as string);
      if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) {
        throw new Error("invalid");
      }
    } catch {
      throw new Error("BERSA corpus batch contains an invalid source URL.");
    }
  }
  return parsed as PreparedCorpusRecord[];
}
