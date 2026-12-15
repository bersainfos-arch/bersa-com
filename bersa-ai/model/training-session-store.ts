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
  readonly version: 1;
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
  if (manifest.format !== "BERSA-TRAINING-SESSION" || manifest.version !== 1
    || typeof manifest.sessionId !== "string" || typeof manifest.modelName !== "string"
    || !["running", "paused", "completed", "failed"].includes(manifest.status)
    || !Number.isSafeInteger(manifest.revision) || manifest.revision < 1
    || !Number.isSafeInteger(manifest.completedEpoch) || manifest.completedEpoch < 0
    || !Number.isSafeInteger(manifest.optimizerStep) || manifest.optimizerStep < 0
    || (manifest.completedBatch !== undefined
      && (!Number.isSafeInteger(manifest.completedBatch) || manifest.completedBatch < 0))
    || typeof manifest.checkpointKey !== "string"
    || !Number.isSafeInteger(manifest.checkpointBytes) || manifest.checkpointBytes <= 0
    || !Number.isSafeInteger(manifest.checkpointChecksum)
    || !Array.isArray(manifest.languageMetrics) || !Array.isArray(manifest.dossierMetrics)
    || (manifest.corpusFingerprint !== undefined
      && !/^[a-f0-9]{8}(?:[a-f0-9]{8})?$/.test(manifest.corpusFingerprint))) {
    throw new Error("Training session manifest fields are invalid.");
  }
  validateSessionId(manifest.sessionId);
  if (!manifest.checkpointKey.startsWith(`training-sessions/${manifest.sessionId}/revisions/`)) {
    throw new Error("Training session checkpoint key escapes its session directory.");
  }
  return manifest;
}

/** Save immutable checkpoint bytes first, then atomically advance the manifest pointer. */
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
  const revision = (previous?.revision ?? 0) + 1;
  const checkpointKey = `training-sessions/${sessionId}/revisions/checkpoint-${revision.toString().padStart(8, "0")}.bin`;
  // The caller already owns a fresh immutable checkpoint buffer. Pass it
  // directly to the artifact store to avoid a second full-size heap copy.
  const checkpoint = input.checkpointBytes;
  await store.put(checkpointKey, checkpoint, {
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
    completedBatch: input.completedBatch ?? previous?.completedBatch ?? 0,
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
  await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)), {
    "content-type": "application/json",
    "bersa-format": "training-session-v1",
  });
  return manifest;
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
  const checkpointBytes = await store.get(manifest.checkpointKey);
  if (!checkpointBytes || checkpointBytes.length !== manifest.checkpointBytes
    || checksum(checkpointBytes) !== manifest.checkpointChecksum) {
    throw new Error("Training session checkpoint is missing or corrupted.");
  }
  return { manifest, checkpointBytes };
}
