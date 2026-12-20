/**
 * BERSA progressive artifact storage.
 *
 * The storage interface is deliberately provider-neutral. A Cloudflare R2
 * bucket adapter, a local test adapter or another BERSA-owned store can
 * implement it without introducing an AI vendor dependency.
 */
import { dequantizeBersaTensor, quantizeBersaTensor, type BersaInt8Tensor } from "./quantization.ts";
import type { BersaCheckpointTensor } from "./checkpoint.ts";

export interface BersaArtifactStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, value: Uint8Array, metadata?: Readonly<Record<string, string>>): Promise<void>;
}

export interface BersaArtifactShard {
  readonly key: string;
  readonly offset: number;
  readonly byteLength: number;
  readonly checksum: number;
  /** SHA-256 of the exact shard bytes. */
  readonly sha256: string;
}

export interface BersaArtifactTensorDescriptor {
  readonly name: string;
  readonly shape: readonly number[];
  readonly scale: number;
  readonly byteLength: number;
  readonly shards: readonly BersaArtifactShard[];
}

export interface BersaArtifactManifest {
  readonly format: "BERSA-INT8-ARTIFACT";
  readonly version: 2;
  readonly modelName: string;
  readonly createdAt: string;
  readonly totalParameterCount: number;
  readonly tensors: readonly BersaArtifactTensorDescriptor[];
}

export interface BersaArtifactWriteOptions {
  readonly prefix: string;
  readonly modelName: string;
  readonly createdAt?: string;
  readonly shardBytes?: number;
}

export interface BersaArtifactLoadOptions {
  readonly prefix: string;
  readonly maximumTotalBytes?: number;
  readonly maximumTensorBytes?: number;
  /** Optional exact manifest bytes already authenticated by a versioned loader. */
  readonly manifestBytes?: Uint8Array;
  /** Bounded parallel tensor downloads for high-latency edge storage. */
  readonly maximumConcurrentTensors?: number;
}

export interface BersaLoadedTensor {
  readonly name: string;
  readonly shape: readonly number[];
  readonly values: Float32Array;
}

const MANIFEST_FILE = "manifest.json";
const DEFAULT_SHARD_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
const DEFAULT_MAX_TENSOR_BYTES = 256 * 1024 * 1024;

function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function putImmutableBytes(
  store: BersaArtifactStore,
  key: string,
  value: Uint8Array,
  metadata: Readonly<Record<string, string>>,
): Promise<Uint8Array> {
  // Check immutable objects before writing: stores whose put() overwrites by
  // default must never replace a shard or manifest already published here.
  const existingBeforeWrite = await store.get(key);
  if (existingBeforeWrite) {
    if (existingBeforeWrite.byteLength !== value.byteLength
      || checksum(existingBeforeWrite) !== checksum(value)
      || await sha256(existingBeforeWrite) !== await sha256(value)) {
      throw new Error(`Object already exists with different BERSA artifact bytes: ${key}.`);
    }
    return existingBeforeWrite;
  }
  try {
    await store.put(key, value, metadata);
  } catch (writeError) {
    // A previous interrupted attempt may already have persisted this exact
    // immutable shard. Resume only when its bytes match; never overwrite it.
    const existing = await store.get(key);
    if (!existing || existing.byteLength !== value.byteLength
      || checksum(existing) !== checksum(value)
      || await sha256(existing) !== await sha256(value)) {
      throw writeError;
    }
    return existing;
  }
  const persisted = await store.get(key);
  if (!persisted || persisted.byteLength !== value.byteLength
    || checksum(persisted) !== checksum(value)
    || await sha256(persisted) !== await sha256(value)) {
    throw new Error(`BERSA artifact immutable write verification failed: ${key}.`);
  }
  return persisted;
}

function validatePrefix(prefix: string): string {
  const normalized = typeof prefix === "string"
    ? prefix.replace(/^\/+|\/+$/g, "")
    : "";
  const segments = normalized.split("/");
  if (!normalized || normalized.includes("\\")
    || /[\u0000-\u001f\u007f]/.test(normalized)
    || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Invalid BERSA artifact prefix.");
  }
  return normalized;
}
function validateManifest(value: unknown): BersaArtifactManifest {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA artifact manifest.");
  const manifest = value as BersaArtifactManifest;
  if (manifest.format !== "BERSA-INT8-ARTIFACT" || manifest.version !== 2
    || typeof manifest.modelName !== "string" || !manifest.modelName.trim()
    || typeof manifest.createdAt !== "string" || !Number.isFinite(Date.parse(manifest.createdAt))
    || !Number.isSafeInteger(manifest.totalParameterCount) || manifest.totalParameterCount < 1
    || !Array.isArray(manifest.tensors) || manifest.tensors.length === 0) {
    throw new Error("Unsupported BERSA artifact manifest.");
  }
  let total = 0;
  const names = new Set<string>();
  const shardKeys = new Set<string>();
  for (const tensor of manifest.tensors) {
    if (typeof tensor.name !== "string" || !tensor.name.trim() || names.has(tensor.name)
      || !Number.isFinite(tensor.scale) || tensor.scale <= 0
      || !Number.isSafeInteger(tensor.byteLength) || tensor.byteLength <= 0
      || !Array.isArray(tensor.shape) || tensor.shape.length === 0
      || !Array.isArray(tensor.shards) || tensor.shards.length === 0) {
      throw new Error("Invalid BERSA tensor descriptor.");
    }
    names.add(tensor.name);
    let elements = 1;
    for (const dimension of tensor.shape) {
      if (!Number.isSafeInteger(dimension) || dimension <= 0) throw new Error("Invalid tensor shape.");
      elements *= dimension;
      if (!Number.isSafeInteger(elements)) throw new Error("Tensor shape is too large.");
    }
    if (elements !== tensor.byteLength) throw new Error("INT8 tensor byte length does not match shape.");
    let offset = 0;
    for (const shard of tensor.shards) {
      if (typeof shard.key !== "string" || !shard.key.trim() || shardKeys.has(shard.key)
        || !Number.isSafeInteger(shard.offset) || shard.offset !== offset
        || !Number.isSafeInteger(shard.byteLength) || shard.byteLength <= 0
        || !Number.isSafeInteger(shard.checksum) || shard.checksum < 0 || shard.checksum > 0xffffffff
        || typeof shard.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(shard.sha256)) {
        throw new Error("Invalid or discontinuous BERSA artifact shard.");
      }
      shardKeys.add(shard.key);
      offset += shard.byteLength;
    }
    if (offset !== tensor.byteLength) throw new Error("BERSA artifact shards do not cover the tensor.");
    total += tensor.byteLength;
    if (!Number.isSafeInteger(total)) throw new Error("BERSA artifact is too large.");
  }
  if (total !== manifest.totalParameterCount) throw new Error("BERSA artifact parameter count mismatch.");
  return manifest;
}

/**
 * Writes independently quantized tensor shards, then publishes the manifest
 * last. Consumers cannot discover a partially written artifact via manifest.
 */
export async function writeBersaQuantizedArtifacts(
  store: BersaArtifactStore,
  tensors: readonly BersaCheckpointTensor[],
  options: BersaArtifactWriteOptions,
): Promise<BersaArtifactManifest> {
  const prefix = validatePrefix(options.prefix);
  if (!options.modelName.trim()) throw new Error("Model name is required.");
  const shardBytes = options.shardBytes ?? DEFAULT_SHARD_BYTES;
  if (!Number.isSafeInteger(shardBytes) || shardBytes < 1024 || shardBytes > 16 * 1024 * 1024) {
    throw new Error("Shard size must be between 1 KiB and 16 MiB.");
  }
  if (tensors.length === 0) throw new Error("At least one model tensor is required.");

  const descriptors: BersaArtifactTensorDescriptor[] = [];
  let totalParameterCount = 0;
  const names = new Set<string>();
  for (const source of tensors) {
    if (names.has(source.name)) throw new Error("Tensor names must be unique.");
    names.add(source.name);
    const quantized = quantizeBersaTensor(source);
    const bytes = new Uint8Array(
      quantized.values.buffer,
      quantized.values.byteOffset,
      quantized.values.byteLength,
    );
    const shards: BersaArtifactShard[] = [];
    for (let offset = 0, shardIndex = 0; offset < bytes.length; offset += shardBytes, shardIndex += 1) {
      const part = bytes.slice(offset, Math.min(offset + shardBytes, bytes.length));
      const key = `${prefix}/tensors/${encodeURIComponent(source.name)}/${shardIndex.toString().padStart(6, "0")}.i8`;
      // Idempotently resume an interrupted upload only if the immutable
      // object already present is byte-for-byte identical.
      const persisted = await putImmutableBytes(store, key, part, {
        "content-type": "application/octet-stream", "bersa-format": "int8",
      });
      shards.push({ key, offset, byteLength: part.length,
        checksum: checksum(persisted), sha256: await sha256(persisted) });
    }
    descriptors.push({
      name: quantized.name,
      shape: [...quantized.shape],
      scale: quantized.scale,
      byteLength: bytes.length,
      shards,
    });
    totalParameterCount += bytes.length;
  }
  const manifest: BersaArtifactManifest = {
    format: "BERSA-INT8-ARTIFACT",
    version: 2,
    modelName: options.modelName,
    createdAt: options.createdAt ?? new Date().toISOString(),
    totalParameterCount,
    tensors: descriptors,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(manifest));
  await putImmutableBytes(store, `${prefix}/${MANIFEST_FILE}`, encoded, {
    "content-type": "application/json",
    "bersa-format": "manifest-v2",
  });
  return manifest;
}

/** Decodes and validates the exact manifest bytes supplied by the caller. */
export function decodeBersaArtifactManifest(bytes: Uint8Array): BersaArtifactManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA artifact manifest is not valid JSON.");
  }
  return validateManifest(parsed);
}

/**
 * Verifies every published shard without assembling or dequantizing tensors.
 * Suitable for candidate registration and activation preflight.
 */
export async function verifyBersaArtifactShards(
  store: BersaArtifactStore,
  prefixValue: string,
  manifestBytes?: Uint8Array,
): Promise<void> {
  const prefix = validatePrefix(prefixValue);
  const manifest = manifestBytes
    ? decodeBersaArtifactManifest(manifestBytes)
    : await readBersaArtifactManifest(store, prefix);
  for (const tensor of manifest.tensors) {
    for (const shard of tensor.shards) {
      if (!shard.key.startsWith(`${prefix}/tensors/`) || shard.key.includes("..")) {
        throw new Error("BERSA artifact shard key escapes its model prefix.");
      }
      const bytes = await store.get(shard.key);
      if (!bytes || bytes.byteLength !== shard.byteLength
        || checksum(bytes) !== shard.checksum || await sha256(bytes) !== shard.sha256) {
        throw new Error(`Missing or corrupted BERSA artifact shard: ${shard.key}.`);
      }
    }
  }
}

/** Reads and validates the manifest without loading any model tensor payload. */
export async function readBersaArtifactManifest(
  store: BersaArtifactStore,
  prefixValue: string,
): Promise<BersaArtifactManifest> {
  const prefix = validatePrefix(prefixValue);
  const bytes = await store.get(`${prefix}/${MANIFEST_FILE}`);
  if (!bytes) throw new Error("BERSA artifact manifest was not found.");
  return decodeBersaArtifactManifest(bytes);
}

/**
 * Loads one tensor at a time. Only the current INT8 tensor and its Float32
 * result coexist; the caller decides when to retain or release each result.
 */
export async function* loadBersaQuantizedArtifacts(
  store: BersaArtifactStore,
  options: BersaArtifactLoadOptions,
): AsyncGenerator<BersaLoadedTensor, void, void> {
  const prefix = validatePrefix(options.prefix);
  const manifest = options.manifestBytes
    ? decodeBersaArtifactManifest(options.manifestBytes)
    : await readBersaArtifactManifest(store, prefix);
  const maximumTotal = options.maximumTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maximumTensor = options.maximumTensorBytes ?? DEFAULT_MAX_TENSOR_BYTES;
  if (!Number.isSafeInteger(maximumTotal) || maximumTotal <= 0
    || !Number.isSafeInteger(maximumTensor) || maximumTensor <= 0) {
    throw new Error("Artifact loading memory limits must be positive safe integers.");
  }
  if (manifest.totalParameterCount > maximumTotal) {
    throw new Error("BERSA artifact exceeds the configured total loading limit.");
  }

  const maximumConcurrentTensors = options.maximumConcurrentTensors ?? 1;
  if (!Number.isSafeInteger(maximumConcurrentTensors) || maximumConcurrentTensors < 1 || maximumConcurrentTensors > 16) {
    throw new Error("Maximum concurrent BERSA tensor downloads must be between 1 and 16.");
  }
  const loadTensor = async (descriptor: BersaArtifactTensorDescriptor): Promise<BersaLoadedTensor> => {
    if (descriptor.byteLength > maximumTensor) {
      throw new Error(`Tensor exceeds the configured loading limit: ${descriptor.name}.`);
    }
    const quantizedValues = new Int8Array(descriptor.byteLength);
    const shards = await Promise.all(descriptor.shards.map(async (shard) => {
      if (!shard.key.startsWith(`${prefix}/tensors/`) || shard.key.includes("..")) {
        throw new Error("BERSA artifact shard key escapes its model prefix.");
      }
      const bytes = await store.get(shard.key);
      if (!bytes || bytes.byteLength !== shard.byteLength || checksum(bytes) !== shard.checksum
        || await sha256(bytes) !== shard.sha256) {
        throw new Error(`Missing or corrupted BERSA artifact shard: ${shard.key}.`);
      }
      return { shard, bytes };
    }));
    for (const { shard, bytes } of shards) quantizedValues.set(bytes, shard.offset);
    const quantized: BersaInt8Tensor = {
      name: descriptor.name,
      shape: descriptor.shape,
      scale: descriptor.scale,
      values: quantizedValues,
    };
    return {
      name: descriptor.name,
      shape: descriptor.shape,
      values: dequantizeBersaTensor(quantized),
    };
  };
  for (let offset = 0; offset < manifest.tensors.length; offset += maximumConcurrentTensors) {
    const batch = manifest.tensors.slice(offset, offset + maximumConcurrentTensors);
    const loaded = await Promise.all(batch.map(loadTensor));
    for (const tensor of loaded) yield tensor;
  }
}
