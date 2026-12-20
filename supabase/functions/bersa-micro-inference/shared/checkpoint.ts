/**
 * BERSA native binary checkpoint container.
 * Encodes named Float32 tensors and JSON metadata without external libraries.
 * The caller chooses the storage medium (local disk, object storage or browser file).
 */

export interface BersaCheckpointTensor {
  readonly name: string;
  readonly shape: readonly number[];
  readonly values: Float32Array;
}

export interface BersaCheckpoint {
  readonly formatVersion: 1;
  readonly modelName: string;
  readonly createdAt: string;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
  readonly tensors: readonly BersaCheckpointTensor[];
}

const MAGIC = new Uint8Array([66, 69, 82, 83, 65, 67, 75, 80]); // BERSACKP
const VERSION = 1;
const HEADER_BYTES = 16;

function elementCount(shape: readonly number[]): number {
  if (shape.length === 0) throw new Error("Tensor shape cannot be empty.");
  let count = 1;
  for (const dimension of shape) {
    if (!Number.isSafeInteger(dimension) || dimension <= 0) throw new Error("Tensor dimensions must be positive integers.");
    count *= dimension;
    if (!Number.isSafeInteger(count)) throw new Error("Tensor shape is too large.");
  }
  return count;
}

function isValidMetadata(value: unknown): value is Record<string, string | number | boolean> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, entry]) =>
    key.length > 0 && (typeof entry === "string"
      || typeof entry === "boolean"
      || (typeof entry === "number" && Number.isFinite(entry))),
  );
}

function isValidTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function encodeBersaCheckpoint(checkpoint: BersaCheckpoint): Uint8Array {
  if (checkpoint.formatVersion !== VERSION || typeof checkpoint.modelName !== "string"
    || !checkpoint.modelName.trim() || !isValidTimestamp(checkpoint.createdAt)
    || !isValidMetadata(checkpoint.metadata) || !Array.isArray(checkpoint.tensors)) {
    throw new Error("Unsupported or incomplete BERSA checkpoint metadata.");
  }
  const names = new Set<string>();
  let floatCount = 0;
  for (const tensor of checkpoint.tensors) {
    if (!tensor.name.trim() || names.has(tensor.name)) throw new Error("Tensor names must be non-empty and unique.");
    names.add(tensor.name);
    if (elementCount(tensor.shape) !== tensor.values.length) throw new Error(`Tensor shape mismatch: ${tensor.name}.`);
    for (const value of tensor.values) {
      if (!Number.isFinite(value)) throw new Error(`Tensor contains a non-finite value: ${tensor.name}.`);
    }
    floatCount += tensor.values.length;
    if (!Number.isSafeInteger(floatCount)) throw new Error("Checkpoint is too large.");
  }

  const metadata = new TextEncoder().encode(JSON.stringify({
    formatVersion: checkpoint.formatVersion,
    modelName: checkpoint.modelName,
    createdAt: checkpoint.createdAt,
    metadata: checkpoint.metadata,
    tensors: checkpoint.tensors.map(({ name, shape, values }) => ({ name, shape, count: values.length })),
  }));
  const metadataLength = metadata.length;
  const payloadLength = floatCount * Float32Array.BYTES_PER_ELEMENT;
  const result = new Uint8Array(HEADER_BYTES + metadataLength + payloadLength + 4);
  result.set(MAGIC, 0);
  const view = new DataView(result.buffer);
  view.setUint32(8, VERSION, true);
  view.setUint32(12, metadataLength, true);
  result.set(metadata, HEADER_BYTES);

  let offset = HEADER_BYTES + metadataLength;
  for (const tensor of checkpoint.tensors) {
    for (const value of tensor.values) {
      view.setFloat32(offset, value, true);
      offset += Float32Array.BYTES_PER_ELEMENT;
    }
  }
  view.setUint32(offset, checksum(result.subarray(0, offset)), true);
  return result;
}


/**
 * Encodes a checkpoint as bounded byte chunks. The checksum is calculated
 * incrementally, so callers can persist each yielded chunk without allocating
 * the complete serialized checkpoint in memory.
 *
 * Concatenating all yielded chunks produces the exact v1 byte format accepted
 * by decodeBersaCheckpoint.
 */
export function* encodeBersaCheckpointChunks(
  checkpoint: BersaCheckpoint,
  chunkBytes = 1024 * 1024,
): Generator<Uint8Array, void, void> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 4 || chunkBytes > 16 * 1024 * 1024) {
    throw new Error("Checkpoint chunk size must be between 4 bytes and 16 MiB.");
  }
  if (checkpoint.formatVersion !== VERSION || typeof checkpoint.modelName !== "string"
    || !checkpoint.modelName.trim() || !isValidTimestamp(checkpoint.createdAt)
    || !isValidMetadata(checkpoint.metadata) || !Array.isArray(checkpoint.tensors)) {
    throw new Error("Unsupported or incomplete BERSA checkpoint metadata.");
  }
  const names = new Set<string>();
  let floatCount = 0;
  for (const tensor of checkpoint.tensors) {
    if (!tensor.name.trim() || names.has(tensor.name)) throw new Error("Tensor names must be non-empty and unique.");
    names.add(tensor.name);
    if (elementCount(tensor.shape) !== tensor.values.length) throw new Error(`Tensor shape mismatch: ${tensor.name}.`);
    for (const value of tensor.values) {
      if (!Number.isFinite(value)) throw new Error(`Tensor contains a non-finite value: ${tensor.name}.`);
    }
    floatCount += tensor.values.length;
    if (!Number.isSafeInteger(floatCount)) throw new Error("Checkpoint is too large.");
  }

  const metadata = new TextEncoder().encode(JSON.stringify({
    formatVersion: checkpoint.formatVersion,
    modelName: checkpoint.modelName,
    createdAt: checkpoint.createdAt,
    metadata: checkpoint.metadata,
    tensors: checkpoint.tensors.map(({ name, shape, values }) => ({ name, shape, count: values.length })),
  }));
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC, 0);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(8, VERSION, true);
  headerView.setUint32(12, metadata.length, true);

  let hash = 0x811c9dc5;
  const emit = (bytes: Uint8Array): Uint8Array => {
    for (const byte of bytes) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193);
    }
    return bytes;
  };
  const emitInBoundedChunks = function* (bytes: Uint8Array): Generator<Uint8Array, void, void> {
    for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
      yield emit(bytes.subarray(offset, Math.min(bytes.length, offset + chunkBytes)));
    }
  };
  yield* emitInBoundedChunks(header);
  yield* emitInBoundedChunks(metadata);

  const alignedChunkBytes = Math.max(4, Math.floor(chunkBytes / 4) * 4);
  let pending = new Uint8Array(alignedChunkBytes);
  let used = 0;
  let view = new DataView(pending.buffer);
  for (const tensor of checkpoint.tensors) {
    for (const value of tensor.values) {
      view.setFloat32(used, value, true);
      used += 4;
      if (used === pending.length) {
        yield emit(pending);
        pending = new Uint8Array(alignedChunkBytes);
        view = new DataView(pending.buffer);
        used = 0;
      }
    }
  }
  if (used > 0) yield emit(pending.slice(0, used));
  const trailer = new Uint8Array(4);
  new DataView(trailer.buffer).setUint32(0, hash >>> 0, true);
  yield trailer;
}

/**
 * Decode a checkpoint from stored chunks without rebuilding its serialized
 * binary representation. Tensor buffers are allocated once and filled as
 * chunks arrive; checksum and truncation checks match the v1 decoder.
 */
export async function decodeBersaCheckpointChunks(
  source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): Promise<BersaCheckpoint> {
  const iterator = Symbol.asyncIterator in Object(source)
    ? (source as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]()
    : (async function* () { yield* source as Iterable<Uint8Array>; })()[Symbol.asyncIterator]();
  let current: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  let cursor = 0;
  let hash = 0x811c9dc5;
  const readInto = async (target: Uint8Array, includeHash: boolean): Promise<void> => {
    let written = 0;
    while (written < target.length) {
      if (cursor >= current.length) {
        const next = await iterator.next();
        if (next.done) throw new Error("Checkpoint stream is truncated.");
        if (!(next.value instanceof Uint8Array) || next.value.length === 0) continue;
        current = next.value;
        cursor = 0;
      }
      const count = Math.min(target.length - written, current.length - cursor);
      const part = current.subarray(cursor, cursor + count);
      target.set(part, written);
      if (includeHash) for (const byte of part) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193);
      }
      cursor += count;
      written += count;
    }
  };
  const header = new Uint8Array(HEADER_BYTES);
  await readInto(header, true);
  for (let index = 0; index < MAGIC.length; index += 1) {
    if (header[index] !== MAGIC[index]) throw new Error("Invalid BERSA checkpoint signature.");
  }
  const headerView = new DataView(header.buffer);
  if (headerView.getUint32(8, true) !== VERSION) throw new Error("Unsupported BERSA checkpoint version.");
  const metadataLength = headerView.getUint32(12, true);
  if (!Number.isSafeInteger(metadataLength) || metadataLength <= 0 || metadataLength > 16 * 1024 * 1024) {
    throw new Error("Checkpoint metadata length is invalid.");
  }
  const metadata = new Uint8Array(metadataLength);
  await readInto(metadata, true);
  let parsed: {
    formatVersion: number; modelName: string; createdAt: string;
    metadata: Record<string, string | number | boolean>;
    tensors: Array<{ name: string; shape: number[]; count: number }>;
  };
  try { parsed = JSON.parse(new TextDecoder().decode(metadata)); }
  catch { throw new Error("BERSA checkpoint metadata is invalid."); }
  if (parsed.formatVersion !== VERSION || typeof parsed.modelName !== "string"
    || !parsed.modelName.trim() || !isValidTimestamp(parsed.createdAt)
    || !isValidMetadata(parsed.metadata) || !Array.isArray(parsed.tensors)) {
    throw new Error("BERSA checkpoint metadata has an unsupported structure.");
  }
  const names = new Set<string>();
  const tensors: BersaCheckpointTensor[] = [];
  let totalValues = 0;
  for (const descriptor of parsed.tensors) {
    if (!descriptor.name || names.has(descriptor.name)) throw new Error("Invalid or duplicate tensor name in checkpoint.");
    names.add(descriptor.name);
    const count = elementCount(descriptor.shape);
    if (count !== descriptor.count) throw new Error(`Invalid tensor count: ${descriptor.name}.`);
    totalValues += count;
    if (!Number.isSafeInteger(totalValues)) throw new Error("Checkpoint is too large.");
    const values = new Float32Array(count);
    // Decode little-endian float32 values portably with bounded scratch memory.
    const scratch = new Uint8Array(64 * 1024);
    const scratchView = new DataView(scratch.buffer);
    for (let offset = 0; offset < count;) {
      const valueCount = Math.min(count - offset, scratch.length / Float32Array.BYTES_PER_ELEMENT);
      const byteCount = valueCount * Float32Array.BYTES_PER_ELEMENT;
      await readInto(scratch.subarray(0, byteCount), true);
      for (let index = 0; index < valueCount; index += 1) {
        const value = scratchView.getFloat32(index * 4, true);
        if (!Number.isFinite(value)) throw new Error(`Checkpoint tensor contains a non-finite value: ${descriptor.name}.`);
        values[offset + index] = value;
      }
      offset += valueCount;
    }
    tensors.push({ name: descriptor.name, shape: descriptor.shape, values });
  }
  const trailer = new Uint8Array(4);
  await readInto(trailer, false);
  if (new DataView(trailer.buffer).getUint32(0, true) !== (hash >>> 0)) {
    throw new Error("BERSA checkpoint checksum mismatch.");
  }
  if (cursor < current.length) throw new Error("Checkpoint contains unexpected trailing data.");
  // Empty chunks are valid transport fragments, including after the checksum.
  let extra = await iterator.next();
  while (!extra.done && extra.value instanceof Uint8Array && extra.value.length === 0) {
    extra = await iterator.next();
  }
  if (!extra.done) throw new Error("Checkpoint contains unexpected trailing data.");
  return { formatVersion: VERSION, modelName: parsed.modelName, createdAt: parsed.createdAt,
    metadata: parsed.metadata, tensors };
}

export function decodeBersaCheckpoint(bytes: Uint8Array): BersaCheckpoint {
  if (bytes.length < HEADER_BYTES + 4) throw new Error("Checkpoint is truncated.");
  for (let index = 0; index < MAGIC.length; index += 1) {
    if (bytes[index] !== MAGIC[index]) throw new Error("Invalid BERSA checkpoint signature.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8, true) !== VERSION) throw new Error("Unsupported BERSA checkpoint version.");
  const metadataLength = view.getUint32(12, true);
  const payloadStart = HEADER_BYTES + metadataLength;
  if (payloadStart > bytes.length - 4) throw new Error("Checkpoint metadata is truncated.");
  const storedChecksum = view.getUint32(bytes.length - 4, true);
  if (checksum(bytes.subarray(0, bytes.length - 4)) !== storedChecksum) {
    throw new Error("BERSA checkpoint checksum mismatch.");
  }

  let parsed: {
    formatVersion: number;
    modelName: string;
    createdAt: string;
    metadata: Record<string, string | number | boolean>;
    tensors: Array<{ name: string; shape: number[]; count: number }>;
  };
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(HEADER_BYTES, payloadStart)));
  } catch {
    throw new Error("BERSA checkpoint metadata is invalid.");
  }
  if (parsed.formatVersion !== VERSION || typeof parsed.modelName !== "string"
    || !parsed.modelName.trim() || !isValidTimestamp(parsed.createdAt)
    || !isValidMetadata(parsed.metadata) || !Array.isArray(parsed.tensors)) {
    throw new Error("BERSA checkpoint metadata has an unsupported structure.");
  }

  const tensors: BersaCheckpointTensor[] = [];
  let offset = payloadStart;
  const names = new Set<string>();
  for (const descriptor of parsed.tensors) {
    if (!descriptor.name || names.has(descriptor.name)) throw new Error("Invalid or duplicate tensor name in checkpoint.");
    names.add(descriptor.name);
    const expectedCount = elementCount(descriptor.shape);
    if (expectedCount !== descriptor.count) throw new Error(`Invalid tensor count: ${descriptor.name}.`);
    const byteLength = expectedCount * Float32Array.BYTES_PER_ELEMENT;
    if (offset + byteLength > bytes.length - 4) throw new Error("Checkpoint tensor data is truncated.");
    const values = new Float32Array(expectedCount);
    for (let index = 0; index < expectedCount; index += 1) {
      const value = view.getFloat32(offset, true);
      if (!Number.isFinite(value)) throw new Error(`Checkpoint tensor contains a non-finite value: ${descriptor.name}.`);
      values[index] = value;
      offset += Float32Array.BYTES_PER_ELEMENT;
    }
    tensors.push({ name: descriptor.name, shape: descriptor.shape, values });
  }
  if (offset !== bytes.length - 4) throw new Error("Checkpoint contains unexpected trailing data.");
  return {
    formatVersion: VERSION,
    modelName: parsed.modelName,
    createdAt: parsed.createdAt,
    metadata: parsed.metadata,
    tensors,
  };
}
