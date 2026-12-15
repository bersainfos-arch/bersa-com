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

function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function encodeBersaCheckpoint(checkpoint: BersaCheckpoint): Uint8Array {
  if (checkpoint.formatVersion !== VERSION || !checkpoint.modelName.trim()) {
    throw new Error("Unsupported or incomplete BERSA checkpoint metadata.");
  }
  const names = new Set<string>();
  let floatCount = 0;
  for (const tensor of checkpoint.tensors) {
    if (!tensor.name.trim() || names.has(tensor.name)) throw new Error("Tensor names must be non-empty and unique.");
    names.add(tensor.name);
    if (elementCount(tensor.shape) !== tensor.values.length) throw new Error(`Tensor shape mismatch: ${tensor.name}.`);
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
  if (parsed.formatVersion !== VERSION || !Array.isArray(parsed.tensors)) {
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
      values[index] = view.getFloat32(offset, true);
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
