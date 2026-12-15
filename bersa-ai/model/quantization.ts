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
