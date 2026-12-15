import { describe, expect, it } from "vitest";
import { addMatrices, causalSelfAttention, gelu, layerNorm, linear, matmul, matrix, softmax } from "./tensor";

describe("BERSA native tensor primitives", () => {
  it("multiplies row-major matrices", () => {
    const a = matrix(2, 3, new Float32Array([1, 2, 3, 4, 5, 6]));
    const b = matrix(3, 2, new Float32Array([7, 8, 9, 10, 11, 12]));
    expect(Array.from(matmul(a, b).data)).toEqual([58, 64, 139, 154]);
  });

  it("adds matrices and validates shapes", () => {
    const a = matrix(1, 2, new Float32Array([1, 2]));
    const b = matrix(1, 2, new Float32Array([3, 4]));
    expect(Array.from(addMatrices(a, b).data)).toEqual([4, 6]);
    expect(() => addMatrices(a, matrix(2, 1))).toThrow("shapes must match");
  });

  it("normalizes each row with learned scale and bias", () => {
    const input = matrix(1, 2, new Float32Array([1, 3]));
    const output = layerNorm(input, new Float32Array([1, 1]), new Float32Array([0, 0]));
    expect(output.data[0]).toBeCloseTo(-1, 3);
    expect(output.data[1]).toBeCloseTo(1, 3);
  });

  it("computes a stable softmax distribution", () => {
    const probabilities = softmax(new Float32Array([1000, 1001]));
    expect(probabilities[0]).toBeCloseTo(0.2689, 3);
    expect(probabilities[1]).toBeCloseTo(0.7311, 3);
    expect(probabilities[0]! + probabilities[1]!).toBeCloseTo(1, 6);
  });

  it("applies a linear projection and GELU activation", () => {
    const input = matrix(1, 2, new Float32Array([2, 3]));
    const weights = matrix(2, 2, new Float32Array([1, 0, 0, 1]));
    expect(Array.from(linear(input, weights).data)).toEqual([2, 3]);
    expect(gelu(matrix(1, 1, new Float32Array([0]))).data[0]).toBe(0);
  });

  it("prevents attention from reading future tokens", () => {
    const query = matrix(2, 2, new Float32Array([1, 0, 1, 0]));
    const key = matrix(2, 2, new Float32Array([1, 0, 0, 1]));
    const value = matrix(2, 2, new Float32Array([2, 4, 100, 200]));
    const output = causalSelfAttention(query, key, value, 1);
    expect(output.data[0]).toBeCloseTo(2, 6);
    expect(output.data[1]).toBeGreaterThan(2);
    expect(output.data[1]).toBeLessThan(100);
  });

  it("rejects incompatible matrix multiplication dimensions", () => {
    expect(() => matmul(matrix(2, 3), matrix(2, 2))).toThrow("not compatible");
  });
});
