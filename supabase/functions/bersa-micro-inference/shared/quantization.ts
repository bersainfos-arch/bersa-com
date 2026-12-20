/**
 * BERSA native symmetric INT8 weight quantization.
 *
 * Uses only ECMAScript TypedArrays and is compatible with Cloudflare Workers.
 * This reduces checkpoint storage size; it does NOT make the 110M model
 * suitable for Worker inference or training by itself.
 */

export interface BersaInt8Tensor {
  readonly name: string;
  readonly shape: readonly number[];
  readonly scale: number;
  readonly values: Int8Array;
}

export interface BersaQuantizedTensor {
  readonly name: string;
  readonly shape: readonly number[];
  readonly scale: number;
  readonly values: Int8Array;
}

function validateShape(shape: readonly number[], length: number): void {
  if (shape.length === 0) throw new Error("Tensor shape cannot be empty.");
  let count = 1;
  for (const dimension of shape) {
    if (!Number.isSafeInteger(dimension) || dimension <= 0) {
      throw new Error("Tensor dimensions must be positive safe integers.");
    }
    count *= dimension;
    if (!Number.isSafeInteger(count)) throw new Error("Tensor shape is too large.");
  }
  if (count !== length) throw new Error("Tensor shape does not match its values.");
}

/** Quantizes a Float32 tensor using symmetric per-tensor INT8 scaling. */
export function quantizeBersaTensor(
  tensor: { readonly name: string; readonly shape: readonly number[]; readonly values: Float32Array },
): BersaInt8Tensor {
  if (!tensor.name.trim()) throw new Error("Tensor name cannot be empty.");
  validateShape(tensor.shape, tensor.values.length);
  let maximum = 0;
  for (const value of tensor.values) {
    if (!Number.isFinite(value)) throw new Error("Cannot quantize non-finite tensor values.");
    maximum = Math.max(maximum, Math.abs(value));
  }
  const scale = maximum === 0 ? 1 : maximum / 127;
  const values = new Int8Array(tensor.values.length);
  for (let index = 0; index < tensor.values.length; index += 1) {
    values[index] = Math.max(-127, Math.min(127, Math.round(tensor.values[index]! / scale)));
  }
  return { name: tensor.name, shape: [...tensor.shape], scale, values };
}

/** Restores a quantized tensor to Float32 values for the native model runtime. */
export function dequantizeBersaTensor(tensor: BersaInt8Tensor): Float32Array {
  if (!tensor.name.trim() || !Number.isFinite(tensor.scale) || tensor.scale <= 0) {
    throw new Error("Invalid quantized tensor metadata.");
  }
  validateShape(tensor.shape, tensor.values.length);
  const values = new Float32Array(tensor.values.length);
  for (let index = 0; index < tensor.values.length; index += 1) {
    values[index] = tensor.values[index]! * tensor.scale;
  }
  return values;
}

/** Approximate payload bytes only; excludes headers and metadata. */
export function estimateBersaQuantizedBytes(parameterCount: number): number {
  if (!Number.isSafeInteger(parameterCount) || parameterCount < 0) {
    throw new Error("Parameter count must be a non-negative safe integer.");
  }
  return parameterCount;
}


import type { BersaCheckpoint, BersaCheckpointTensor } from "./checkpoint.ts";

export interface BersaQuantizedCheckpoint {
  readonly formatVersion: 1;
  readonly modelName: string;
  readonly createdAt: string;
  readonly metadata: BersaCheckpoint["metadata"];
  readonly tensors: readonly BersaInt8Tensor[];
}

/**
 * Quantizes every tensor in a validated Float32 checkpoint independently.
 * The resulting in-memory artifact uses approximately one payload byte per
 * parameter (plus per-tensor scales and metadata). It is not the v1 Float32
 * checkpoint wire format and must be explicitly dequantized before loading.
 */
export function quantizeBersaCheckpoint(checkpoint: BersaCheckpoint): BersaQuantizedCheckpoint {
  if (checkpoint.formatVersion !== 1 || !checkpoint.modelName.trim()
    || !Number.isFinite(Date.parse(checkpoint.createdAt))) {
    throw new Error("Invalid BERSA checkpoint metadata for quantization.");
  }
  if (checkpoint.tensors.length === 0) throw new Error("Cannot quantize an empty BERSA checkpoint.");
  const names = new Set<string>();
  const tensors = checkpoint.tensors.map((tensor) => {
    if (names.has(tensor.name)) throw new Error("Checkpoint tensor names must be unique.");
    names.add(tensor.name);
    return quantizeBersaTensor(tensor);
  });
  return {
    formatVersion: 1,
    modelName: checkpoint.modelName,
    createdAt: checkpoint.createdAt,
    metadata: { ...checkpoint.metadata },
    tensors,
  };
}

/** Restores an INT8 checkpoint to the Float32 structure accepted by BERSA loaders. */
export function dequantizeBersaCheckpoint(checkpoint: BersaQuantizedCheckpoint): BersaCheckpoint {
  if (checkpoint.formatVersion !== 1 || !checkpoint.modelName.trim()
    || !Number.isFinite(Date.parse(checkpoint.createdAt)) || checkpoint.tensors.length === 0) {
    throw new Error("Invalid quantized BERSA checkpoint metadata.");
  }
  const names = new Set<string>();
  const tensors: BersaCheckpointTensor[] = checkpoint.tensors.map((tensor) => {
    if (names.has(tensor.name)) throw new Error("Quantized checkpoint tensor names must be unique.");
    names.add(tensor.name);
    return {
      name: tensor.name,
      shape: [...tensor.shape],
      values: dequantizeBersaTensor(tensor),
    };
  });
  return {
    formatVersion: 1,
    modelName: checkpoint.modelName,
    createdAt: checkpoint.createdAt,
    metadata: { ...checkpoint.metadata },
    tensors,
  };
}

/** Compares tensor payload sizes only; excludes container and JSON metadata. */
export function compareBersaCheckpointPayloadBytes(checkpoint: BersaCheckpoint): {
  readonly float32Bytes: number;
  readonly int8Bytes: number;
  readonly reductionRatio: number;
} {
  let parameterCount = 0;
  for (const tensor of checkpoint.tensors) {
    validateShape(tensor.shape, tensor.values.length);
    parameterCount += tensor.values.length;
    if (!Number.isSafeInteger(parameterCount)) throw new Error("Checkpoint parameter count is too large.");
  }
  const float32Bytes = parameterCount * Float32Array.BYTES_PER_ELEMENT;
  const int8Bytes = parameterCount;
  return {
    float32Bytes,
    int8Bytes,
    reductionRatio: float32Bytes === 0 ? 0 : 1 - int8Bytes / float32Bytes,
  };
}
