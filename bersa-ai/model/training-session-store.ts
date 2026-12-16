/**
 * Persistent session registry for BERSA native training.
 *
 * Checkpoints are immutable revisions. The session manifest is published
 * only after the checkpoint bytes have been stored successfully.
 */
import type { BersaEpochMetrics, BersaGroupedEvaluation } from "./trainer";
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaTrainingSessionManifest {
  readonly format: "BERSA-TRAINING-SESSION";
  readonly version: 1 | 2;
  readonly checkpointChunkKeys?: readonly string[];
  readonly sessionId: string;
  readonly modelName: string;
  readonly status: "running" | "paused" | "completed" | "failed";
  readonly revision: number;
  readonly completedEpoch: number;
  /** Completed batch cursor within the current epoch. */
  readonly completedBatch?: number;
  readonly optimizerStep: number;
  readonly checkpointKey: string;
  readonly checkpointBytes: number;
  readonly checkpointChecksum: number;
  readonly updatedAt: string;
  readonly corpusFingerprint?: string;
  readonly latestMetrics: BersaEpochMetrics | null;
  readonly languageMetrics: readonly BersaGroupedEvaluation[];
  readonly dossierMetrics: readonly BersaGroupedEvaluation[];
}

export interface BersaTrainingSessionSave {
  readonly sessionId: string;
  readonly modelName: string;
  readonly status?: BersaTrainingSessionManifest["status"];
  readonly checkpointBytes: Uint8Array;
  readonly metrics: BersaEpochMetrics;
  readonly languageMetrics: readonly BersaGroupedEvaluation[];
  readonly dossierMetrics: readonly BersaGroupedEvaluation[];
  readonly updatedAt?: string;
  /** Stable identity of the exact training examples and model configuration. */
  readonly corpusFingerprint?: string;
  readonly completedBatch?: number;
}

export interface BersaTrainingSessionLoad {
  readonly manifest: BersaTrainingSessionManifest;
  readonly checkpointBytes: Uint8Array;
}

function validateSessionId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}$/.test(value)) {
    throw new Error("Training session ID must contain 3 to 80 safe characters.");
  }
  return value;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

/**
 * Session revision payloads are immutable. A retry may reuse an identical
 * object after an ambiguous network failure, but must never overwrite it.
 */
async function putImmutableSessionBytes(
  store: BersaArtifactStore,
  key: string,
  value: Uint8Array,
  metadata: Readonly<Record<string, string>>,
): Promise<Uint8Array> {
  const existing = await store.get(key);
  if (existing) {
    if (!equalBytes(existing, value)) {
      throw new Error(`Training session revision already exists with different bytes: ${key}.`);
    }
    return existing;
  }
  try {
    await store.put(key, value, metadata);
  } catch (writeError) {
    const afterError = await store.get(key);
    if (!afterError || !equalBytes(afterError, value)) throw writeError;
    return afterError;
  }
  const persisted = await store.get(key);
  if (!persisted || !equalBytes(persisted, value)) {
    throw new Error(`Training session immutable write verification failed: ${key}.`);
  }
  return persisted;
}

function assertSessionProgress(
  previous: BersaTrainingSessionManifest | null,
  modelName: string,
  metrics: BersaEpochMetrics,
  completedBatch?: number,
): void {
  if (!Number.isSafeInteger(metrics.epoch) || metrics.epoch < 0
    || !Number.isSafeInteger(metrics.optimizerStep) || metrics.optimizerStep < 0) {
    throw new Error("Training session progress counters must be non-negative safe integers.");
  }
  if (!previous) return;
  if (previous.modelName !== modelName) {
    throw new Error("Training session model changed; create a new session instead.");
  }
  if (metrics.epoch < previous.completedEpoch || metrics.optimizerStep < previous.optimizerStep) {
    throw new Error("Training session progress cannot move backwards.");
  }
  const previousBatch = previous.completedBatch ?? 0;
  if (metrics.epoch === previous.completedEpoch && completedBatch !== undefined
    && (!Number.isSafeInteger(completedBatch) || completedBatch < previousBatch)) {
    throw new Error("Training session batch progress cannot move backwards within an epoch.");
  }
  if (completedBatch !== undefined && (!Number.isSafeInteger(completedBatch) || completedBatch < 0)) {
    throw new Error("Training session batch progress must be a non-negative safe integer.");
  }
}

function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function parseManifest(bytes: Uint8Array): BersaTrainingSessionManifest {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Training session manifest is not valid JSON.");
  }
  if (!value || typeof value !== "object") throw new Error("Training session manifest is invalid.");
  const manifest = value as BersaTrainingSessionManifest;
  if (manifest.format !== "BERSA-TRAINING-SESSION" || ![1, 2].includes(manifest.version)
    || typeof manifest.sessionId !== "string" || typeof manifest.modelName !== "string"
    || !["running", "paused", "completed", "failed"].includes(manifest.status)
    || !Number.isSafeInteger(manifest.revision) || manifest.revision < 1
    || !Number.isSafeInteger(manifest.completedEpoch) || manifest.completedEpoch < 0
    || !Number.isSafeInteger(manifest.optimizerStep) || manifest.optimizerStep < 0
    || (manifest.completedBatch !== undefined
      && (!Number.isSafeInteger(manifest.completedBatch) || manifest.completedBatch < 0))
    || typeof manifest.checkpointKey !== "string"
    || !Number.isSafeInteger(manifest.checkpointBytes) || manifest.checkpointBytes <= 0
    || !Number.isSafeInteger(manifest.checkpointChecksum) || manifest.checkpointChecksum < 0 || manifest.checkpointChecksum > 0xffffffff
    || !Array.isArray(manifest.languageMetrics) || !Array.isArray(manifest.dossierMetrics)
    || (manifest.corpusFingerprint !== undefined
      && !/^[a-f0-9]{8}(?:[a-f0-9]{8})?(?:-mem[0-9]+-seq[0-9]+)?$/.test(manifest.corpusFingerprint))) {
    throw new Error("Training session manifest fields are invalid.");
  }
  validateSessionId(manifest.sessionId);
  if (!manifest.checkpointKey.startsWith(`training-sessions/${manifest.sessionId}/revisions/`)) {
    throw new Error("Training session checkpoint key escapes its session directory.");
  }
  const revisionPrefix = `training-sessions/${manifest.sessionId}/revisions/checkpoint-${manifest.revision.toString().padStart(8, "0")}`;
  if (manifest.version === 2) {
    const keys = manifest.checkpointChunkKeys;
    if (!Array.isArray(keys) || keys.length === 0 || keys[0] !== manifest.checkpointKey
      || keys.some((key, index) => typeof key !== "string"
        || key !== `${revisionPrefix}/chunk-${index.toString().padStart(6, "0")}.bin`)) {
      throw new Error("Training session chunk manifest is invalid.");
    }
  } else if (manifest.checkpointKey !== `${revisionPrefix}.bin`) {
    throw new Error("Training session checkpoint key is invalid.");
  }
  return manifest;
}

/** Save immutable checkpoint bytes first, then publish the new manifest pointer. */
export async function saveBersaTrainingSession(
  store: BersaArtifactStore,
  input: BersaTrainingSessionSave,
): Promise<BersaTrainingSessionManifest> {
  const sessionId = validateSessionId(input.sessionId);
  if (!input.modelName.trim()) throw new Error("Training session model name is required.");
  if (!(input.checkpointBytes instanceof Uint8Array) || input.checkpointBytes.length === 0) {
    throw new Error("A non-empty training checkpoint is required.");
  }
  const manifestKey = `training-sessions/${sessionId}/session.json`;
  const previousBytes = await store.get(manifestKey);
  const previous = previousBytes ? parseManifest(previousBytes) : null;
  if (previous && previous.corpusFingerprint !== input.corpusFingerprint) {
    throw new Error("Training session corpus fingerprint changed; create a new session instead of mixing datasets.");
  }
  assertSessionProgress(previous, input.modelName, input.metrics, input.completedBatch);
  const revision = (previous?.revision ?? 0) + 1;
  const checkpointKey = `training-sessions/${sessionId}/revisions/checkpoint-${revision.toString().padStart(8, "0")}.bin`;
  // The caller already owns a fresh immutable checkpoint buffer. Pass it
  // directly to the artifact store to avoid a second full-size heap copy.
  const checkpoint = input.checkpointBytes;
  const persistedCheckpoint = await putImmutableSessionBytes(store, checkpointKey, checkpoint, {
    "content-type": "application/octet-stream",
    "bersa-format": "training-checkpoint",
  });
  const manifest: BersaTrainingSessionManifest = {
    format: "BERSA-TRAINING-SESSION",
    version: 1,
    sessionId,
    modelName: input.modelName,
    status: input.status ?? "paused",
    revision,
    completedEpoch: input.metrics.epoch,
    completedBatch: input.completedBatch ?? (previous?.completedEpoch === input.metrics.epoch ? previous.completedBatch ?? 0 : 0),
    optimizerStep: input.metrics.optimizerStep,
    checkpointKey,
    checkpointBytes: checkpoint.length,
    checkpointChecksum: checksum(checkpoint),
    updatedAt: input.updatedAt ?? new Date().toISOString(),
    ...(input.corpusFingerprint ? { corpusFingerprint: input.corpusFingerprint } : {}),
    latestMetrics: input.metrics,
    languageMetrics: input.languageMetrics,
    dossierMetrics: input.dossierMetrics,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  await store.put(manifestKey, manifestBytes, {
    "content-type": "application/json",
    "bersa-format": "training-session-v1",
    "bersa-mutable": "true",
  });
  const publishedBytes = await store.get(manifestKey);
  if (!publishedBytes) throw new Error("Training session manifest could not be read after publication.");
  const published = parseManifest(publishedBytes);
  if (published.sessionId !== sessionId || published.revision !== revision
    || published.checkpointChecksum !== manifest.checkpointChecksum
    || published.checkpointBytes !== manifest.checkpointBytes) {
    throw new Error("Training session manifest publication verification failed.");
  }
  return published;
}

/**
 * Persist a checkpoint incrementally. Each chunk is immutable and the session
 * manifest is advanced only after the complete stream has been stored.
 * Existing v1 single-blob sessions remain readable.
 */
export async function saveBersaTrainingSessionChunks(
  store: BersaArtifactStore,
  input: Omit<BersaTrainingSessionSave, "checkpointBytes"> & {
    readonly checkpointChunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
  },
): Promise<BersaTrainingSessionManifest> {
  const sessionId = validateSessionId(input.sessionId);
  if (!input.modelName.trim()) throw new Error("Training session model name is required.");
  const manifestKey = `training-sessions/${sessionId}/session.json`;
  const previousBytes = await store.get(manifestKey);
  const previous = previousBytes ? parseManifest(previousBytes) : null;
  if (previous && previous.corpusFingerprint !== input.corpusFingerprint) {
    throw new Error("Training session corpus fingerprint changed; create a new session instead of mixing datasets.");
  }
  assertSessionProgress(previous, input.modelName, input.metrics, input.completedBatch);
  const revision = (previous?.revision ?? 0) + 1;
  const base = `training-sessions/${sessionId}/revisions/checkpoint-${revision.toString().padStart(8, "0")}`;
  const keys: string[] = [];
  let totalBytes = 0;
  let hash = 0x811c9dc5;
  let index = 0;
  const persist = async (chunk: Uint8Array) => {
    if (!(chunk instanceof Uint8Array) || chunk.length === 0) {
      throw new Error("Checkpoint stream contains an empty or invalid chunk.");
    }
    const key = `${base}/chunk-${index.toString().padStart(6, "0")}.bin`;
    // Reuse only an identical immutable chunk after an interrupted attempt.
    const persisted = await putImmutableSessionBytes(store, key, chunk, {
      "content-type": "application/octet-stream",
      "bersa-format": "training-checkpoint-chunk",
    });
    keys.push(key);
    totalBytes += persisted.length;
    if (!Number.isSafeInteger(totalBytes)) throw new Error("Checkpoint stream is too large.");
    for (const byte of persisted) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193);
    }
    index += 1;
  };
  const source = input.checkpointChunks;
  if (Symbol.asyncIterator in Object(source)) {
    for await (const chunk of source as AsyncIterable<Uint8Array>) await persist(chunk);
  } else {
    for (const chunk of source as Iterable<Uint8Array>) await persist(chunk);
  }
  if (keys.length === 0) throw new Error("Checkpoint stream is empty.");
  const manifest: BersaTrainingSessionManifest = {
    format: "BERSA-TRAINING-SESSION", version: 2, sessionId,
    modelName: input.modelName, status: input.status ?? "paused", revision,
    completedEpoch: input.metrics.epoch,
    completedBatch: input.completedBatch ?? previous?.completedBatch ?? 0,
    optimizerStep: input.metrics.optimizerStep,
    checkpointKey: keys[0]!, checkpointChunkKeys: keys,
    checkpointBytes: totalBytes, checkpointChecksum: hash >>> 0,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
    ...(input.corpusFingerprint ? { corpusFingerprint: input.corpusFingerprint } : {}),
    latestMetrics: input.metrics, languageMetrics: input.languageMetrics,
    dossierMetrics: input.dossierMetrics,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  await store.put(manifestKey, manifestBytes, {
    "content-type": "application/json", "bersa-format": "training-session-v2",
    "bersa-mutable": "true",
  });
  // Read back the pointer to ensure the intended immutable revision is published.
  // The storage interface has no compare-and-swap primitive; this is not a
  // cross-writer atomic transaction.
  const publishedBytes = await store.get(manifestKey);
  if (!publishedBytes) throw new Error("Training session manifest could not be read after publication.");
  const published = parseManifest(publishedBytes);
  if (published.sessionId !== sessionId || published.revision !== revision
    || published.checkpointChecksum !== manifest.checkpointChecksum
    || published.checkpointBytes !== manifest.checkpointBytes) {
    throw new Error("Training session manifest publication verification failed.");
  }
  return published;
}

/**
 * Open a checkpoint as an async stream. Version 2 sessions are fetched one
 * immutable chunk at a time; v1 sessions are exposed as a single legacy chunk.
 * The stream validates the session-level byte count and checksum on completion.
 */
export async function openBersaTrainingSessionCheckpointStream(
  store: BersaArtifactStore,
  sessionIdValue: string,
): Promise<{ manifest: BersaTrainingSessionManifest; checkpointChunks: AsyncIterable<Uint8Array> }> {
  const sessionId = validateSessionId(sessionIdValue);
  const bytes = await store.get(`training-sessions/${sessionId}/session.json`);
  if (!bytes) throw new Error("BERSA training session was not found.");
  const manifest = parseManifest(bytes);
  if (manifest.sessionId !== sessionId) throw new Error("Training session ID does not match its manifest.");
  const checkpointChunks: AsyncIterable<Uint8Array> = (async function* () {
    let total = 0;
    let hash = 0x811c9dc5;
    const keys = manifest.version === 2 && manifest.checkpointChunkKeys
      ? manifest.checkpointChunkKeys : [manifest.checkpointKey];
    for (const key of keys) {
      const chunk = await store.get(key);
      if (!chunk || chunk.length === 0) throw new Error("Training session checkpoint chunk is missing.");
      total += chunk.length;
      if (!Number.isSafeInteger(total) || total > manifest.checkpointBytes) {
        throw new Error("Training session checkpoint exceeds its declared size.");
      }
      for (const byte of chunk) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193);
      }
      yield chunk;
    }
    if (total !== manifest.checkpointBytes || (hash >>> 0) !== manifest.checkpointChecksum) {
      throw new Error("Training session checkpoint stream checksum mismatch.");
    }
  })();
  return { manifest, checkpointChunks };
}

/** Load the last published revision and verify its bytes before returning it. */
export async function loadBersaTrainingSession(
  store: BersaArtifactStore,
  sessionIdValue: string,
): Promise<BersaTrainingSessionLoad> {
  const sessionId = validateSessionId(sessionIdValue);
  const bytes = await store.get(`training-sessions/${sessionId}/session.json`);
  if (!bytes) throw new Error("BERSA training session was not found.");
  const manifest = parseManifest(bytes);
  if (manifest.sessionId !== sessionId) throw new Error("Training session ID does not match its manifest.");
  let checkpointBytes: Uint8Array;
  if (manifest.version === 2 && manifest.checkpointChunkKeys) {
    checkpointBytes = new Uint8Array(manifest.checkpointBytes);
    let offset = 0;
    for (const key of manifest.checkpointChunkKeys) {
      const chunk = await store.get(key);
      if (!chunk || offset + chunk.length > checkpointBytes.length) {
        throw new Error("Training session checkpoint chunk is missing or corrupted.");
      }
      checkpointBytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== checkpointBytes.length || checksum(checkpointBytes) !== manifest.checkpointChecksum) {
      throw new Error("Training session checkpoint stream checksum mismatch.");
    }
  } else {
    const legacyBytes = await store.get(manifest.checkpointKey);
    if (!legacyBytes || legacyBytes.length !== manifest.checkpointBytes
      || checksum(legacyBytes) !== manifest.checkpointChecksum) {
      throw new Error("Training session checkpoint is missing or corrupted.");
    }
    checkpointBytes = legacyBytes;
  }
  return { manifest, checkpointBytes };
}
