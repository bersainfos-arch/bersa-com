import { describe, expect, it } from "vitest";
import { adAdd, adCausalAttention, adGelu, adLayerNorm, adMatmul, GradientTape } from "./autograd";
import { matrix } from "./tensor";

describe("BERSA reverse-mode automatic differentiation", () => {
  it("releases graph nodes and captured gradients after evaluation", () => {
    const tape = new GradientTape();
    const left = tape.variable(matrix(1, 2));
    const right = tape.variable(matrix(2, 1));
    adMatmul(tape, left, right);
    expect(tape.nodeCount).toBe(3);
    tape.release();
    expect(tape.nodeCount).toBe(0);
  });

  it("backpropagates through matrix multiplication", () => {
    const tape = new GradientTape();
    const a = tape.variable(matrix(1, 2, new Float32Array([2, 3])));
    const b = tape.variable(matrix(2, 1, new Float32Array([4, 5])));
    const output = adMatmul(tape, a, b);
    tape.backward(output);
    expect(Array.from(a.grad ?? [])).toEqual([4, 5]);
    expect(Array.from(b.grad ?? [])).toEqual([2, 3]);
  });

  it("accumulates residual gradients from both branches", () => {
    const tape = new GradientTape();
    const x = tape.variable(matrix(1, 2, new Float32Array([1, 2])));
    const output = adAdd(tape, x, x);
    tape.backward(output);
    expect(Array.from(x.grad ?? [])).toEqual([2, 2]);
  });

  it("computes LayerNorm gradients for input, scale and bias", () => {
    const tape = new GradientTape();
    const x = tape.variable(matrix(1, 2, new Float32Array([1, 3])));
    const scale = tape.variable(matrix(1, 2, new Float32Array([1, 1])));
    const bias = tape.variable(matrix(1, 2, new Float32Array([0, 0])));
    const output = adLayerNorm(tape, x, scale, bias);
    tape.backward(output, new Float32Array([1, 0]));
    expect(scale.grad?.[0]).toBeCloseTo(-1, 3);
    expect(bias.grad?.[0]).toBe(1);
    expect(x.grad?.every(Number.isFinite)).toBe(true);
  });

  it("backpropagates through GELU", () => {
    const tape = new GradientTape();
    const x = tape.variable(matrix(1, 1, new Float32Array([0])));
    const output = adGelu(tape, x);
    tape.backward(output);
    expect(x.grad?.[0]).toBeCloseTo(0.5, 4);
  });

  it("backpropagates through causal attention without future-token leakage", () => {
    const tape = new GradientTape();
    const q = tape.variable(matrix(2, 2, new Float32Array([1, 0, 1, 0])));
    const k = tape.variable(matrix(2, 2, new Float32Array([1, 0, 0, 1])));
    const v = tape.variable(matrix(2, 2, new Float32Array([2, 4, 100, 200])));
    const output = adCausalAttention(tape, q, k, v, 1);
    expect(output.value.data[0]).toBe(2);
    tape.backward(output, new Float32Array([1, 1, 1, 1]));
    expect(q.grad?.every(Number.isFinite)).toBe(true);
    expect(k.grad?.every(Number.isFinite)).toBe(true);
    expect(v.grad?.every(Number.isFinite)).toBe(true);
    expect(v.grad?.[2]).toBeGreaterThan(0);
  });
});
