import { describe, expect, it } from "vitest";
import {
  dequantizeBersaTensor,
  estimateBersaQuantizedBytes,
  quantizeBersaTensor,
} from "./quantization";

describe("BERSA native INT8 quantization", () => {
  it("quantizes and restores a tensor within the expected rounding error", () => {
    const original = {
      name: "projection.weight",
      shape: [2, 3],
      values: new Float32Array([-1, -0.5, 0, 0.25, 0.5, 1]),
    };
    const packed = quantizeBersaTensor(original);
    const restored = dequantizeBersaTensor(packed);
    expect(packed.values).toBeInstanceOf(Int8Array);
    expect(packed.values.length).toBe(original.values.length);
    for (let i = 0; i < restored.length; i += 1) {
      expect(Math.abs(restored[i]! - original.values[i]!)).toBeLessThanOrEqual(packed.scale);
    }
  });

  it("handles an all-zero tensor without a zero scale", () => {
    const packed = quantizeBersaTensor({
      name: "zero",
      shape: [2],
      values: new Float32Array([0, 0]),
    });
    expect(packed.scale).toBe(1);
    expect([...dequantizeBersaTensor(packed)]).toEqual([0, 0]);
  });

  it("rejects malformed shapes and non-finite values", () => {
    expect(() => quantizeBersaTensor({
      name: "bad",
      shape: [3],
      values: new Float32Array([1, 2]),
    })).toThrow("shape");
    expect(() => quantizeBersaTensor({
      name: "bad",
      shape: [1],
      values: new Float32Array([Number.NaN]),
    })).toThrow("non-finite");
  });

  it("estimates one payload byte per INT8 parameter", () => {
    expect(estimateBersaQuantizedBytes(111_204_864)).toBe(111_204_864);
    expect(() => estimateBersaQuantizedBytes(-1)).toThrow();
  });
});
