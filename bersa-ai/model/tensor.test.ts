import { describe, expect, it } from "vitest";
import { addMatrices, causalSelfAttention, gelu, layerNorm, linear, matmul, matrix, softmax } from "./tensor";

describe("BERSA native tensor primitives", () => {
  it("multiplies row-major matrices", () => {
    const a = matrix(2, 3, new Float32Array([1, 2, 3, 4, 5, 6]));
    const b = matrix(3, 2, new Float32Array([7, 8, 9, 10, 11, 12]));
    expect(Array.from(matmul(a, b).data)).toEqual([58, 64, 139, 154]);
  });

  it("preserves matrix multiplication across tile boundaries", () => {
    const rows = 35;
    const inner = 37;
    const columns = 33;
    const left = matrix(rows, inner);
    const right = matrix(inner, columns);
    for (let i = 0; i < left.data.length; i += 1) left.data[i] = ((i % 13) - 6) / 7;
    for (let i = 0; i < right.data.length; i += 1) right.data[i] = ((i % 11) - 5) / 9;
    const actual = matmul(left, right);
    for (const row of [0, 17, 34]) {
      for (const column of [0, 16, 32]) {
        let expected = 0;
        for (let k = 0; k < inner; k += 1) {
          expected += left.data[row * inner + k]! * right.data[k * columns + column]!;
        }
        expect(actual.data[row * columns + column]).toBeCloseTo(expected, 4);
      }
    }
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

  it("computes causal attention with finite outputs on a longer sequence", () => {
    const sequence = 96;
    const hidden = 24;
    const query = matrix(sequence, hidden);
    const key = matrix(sequence, hidden);
    const value = matrix(sequence, hidden);
    for (let i = 0; i < query.data.length; i += 1) {
      query.data[i] = Math.sin(i * 0.013);
      key.data[i] = Math.cos(i * 0.017);
      value.data[i] = Math.sin(i * 0.023) * 3;
    }
    const output = causalSelfAttention(query, key, value, 4);
    expect(output.data.length).toBe(sequence * hidden);
    expect(Array.from(output.data).every(Number.isFinite)).toBe(true);
  });

  it("rejects incompatible matrix multiplication dimensions", () => {
    expect(() => matmul(matrix(2, 3), matrix(2, 2))).toThrow("not compatible");
  });
});
