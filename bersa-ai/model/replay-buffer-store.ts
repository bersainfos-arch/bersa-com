/**
 * Durable immutable storage for BERSA replay memories.
 * Payload is written and checksummed before the manifest becomes visible.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaReplayBuffer } from "./continual-learning";

interface BersaReplayManifest {
  readonly format: "BERSA-REPLAY-MANIFEST";
  readonly version: 1;
  readonly bufferId: string;
  readonly dataKey: string;
  readonly byteLength: number;
  readonly checksum: number;
  readonly exampleCount: number;
  readonly createdAt: string;
}

export interface BersaReplayLoadOptions {
  readonly maximumBytes?: number;
  readonly maximumExamples?: number;
}

function validateId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}$/.test(value)) {
    throw new Error("Replay buffer ID must contain 3 to 80 safe characters.");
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

function parseManifest(bytes: Uint8Array): BersaReplayManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA replay manifest is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("BERSA replay manifest is invalid.");
  const manifest = parsed as BersaReplayManifest;
  if (manifest.format !== "BERSA-REPLAY-MANIFEST" || manifest.version !== 1
    || typeof manifest.bufferId !== "string" || !Number.isSafeInteger(manifest.byteLength)
    || manifest.byteLength <= 0 || !Number.isSafeInteger(manifest.checksum)
    || !Number.isSafeInteger(manifest.exampleCount) || manifest.exampleCount <= 0
    || typeof manifest.dataKey !== "string" || !manifest.dataKey.startsWith(
      `replay-buffers/${manifest.bufferId}/revisions/`,
    )) {
    throw new Error("BERSA replay manifest fields are invalid.");
  }
  validateId(manifest.bufferId);
  return manifest;
}

/** Save a replay snapshot once; IDs are immutable and cannot be overwritten. */
export async function saveBersaReplayBuffer(
  store: BersaArtifactStore,
  bufferIdValue: string,
  buffer: BersaReplayBuffer,
): Promise<BersaReplayManifest> {
  const bufferId = validateId(bufferIdValue);
  if (buffer.format !== "BERSA-REPLAY-BUFFER" || buffer.version !== 1
    || buffer.source !== "authorized-training-splits" || buffer.examples.length === 0) {
    throw new Error("Only a non-empty authorized BERSA replay buffer can be persisted.");
  }
  const manifestKey = `replay-buffers/${bufferId}/manifest.json`;
  if (await store.get(manifestKey)) throw new Error("Replay buffer IDs are immutable and cannot be reused.");
  const payload = new TextEncoder().encode(JSON.stringify(buffer));
  const dataKey = `replay-buffers/${bufferId}/revisions/data.json`;
  await store.put(dataKey, payload, {
    "content-type": "application/json",
    "bersa-format": "replay-buffer-v1",
  });
  const manifest: BersaReplayManifest = {
    format: "BERSA-REPLAY-MANIFEST",
    version: 1,
    bufferId,
    dataKey,
    byteLength: payload.length,
    checksum: checksum(payload),
    exampleCount: buffer.examples.length,
    createdAt: buffer.createdAt,
  };
  await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)), {
    "content-type": "application/json",
    "bersa-format": "replay-manifest-v1",
  });
  return manifest;
}

/** Load and verify a replay snapshot under explicit memory limits. */
export async function loadBersaReplayBuffer(
  store: BersaArtifactStore,
  bufferIdValue: string,
  options: BersaReplayLoadOptions = {},
): Promise<BersaReplayBuffer> {
  const bufferId = validateId(bufferIdValue);
  const maximumBytes = options.maximumBytes ?? 64 * 1024 * 1024;
  const maximumExamples = options.maximumExamples ?? 100_000;
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0
    || !Number.isSafeInteger(maximumExamples) || maximumExamples <= 0) {
    throw new Error("Replay loading limits must be positive safe integers.");
  }
  const manifestBytes = await store.get(`replay-buffers/${bufferId}/manifest.json`);
  if (!manifestBytes) throw new Error("BERSA replay buffer was not found.");
  const manifest = parseManifest(manifestBytes);
  if (manifest.bufferId !== bufferId || manifest.byteLength > maximumBytes
    || manifest.exampleCount > maximumExamples) {
    throw new Error("BERSA replay buffer exceeds configured limits or has mismatched identity.");
  }
  const payload = await store.get(manifest.dataKey);
  if (!payload || payload.length !== manifest.byteLength || checksum(payload) !== manifest.checksum) {
    throw new Error("BERSA replay buffer payload is missing or corrupted.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("BERSA replay buffer payload is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("BERSA replay buffer payload is invalid.");
  const buffer = parsed as BersaReplayBuffer;
  if (buffer.format !== "BERSA-REPLAY-BUFFER" || buffer.version !== 1
    || buffer.source !== "authorized-training-splits" || !Array.isArray(buffer.examples)
    || buffer.examples.length !== manifest.exampleCount) {
    throw new Error("BERSA replay buffer content does not match its manifest.");
  }
  for (const example of buffer.examples) {
    if (!example || typeof example.recordId !== "string" || typeof example.language !== "string"
      || !Array.isArray(example.inputTokenIds) || !Array.isArray(example.targetTokenIds)
      || example.inputTokenIds.length === 0
      || example.inputTokenIds.length !== example.targetTokenIds.length
      || [...example.inputTokenIds, ...example.targetTokenIds].some(
        (token) => !Number.isSafeInteger(token) || token < 0,
      )) {
      throw new Error("BERSA replay buffer contains an invalid training example.");
    }
  }
  return buffer;
}
