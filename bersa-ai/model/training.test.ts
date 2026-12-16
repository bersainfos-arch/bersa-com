import { describe, expect, it } from "vitest";
import { adamWStep, createAdamWState, tokenCrossEntropy } from "./training";

describe("BERSA native training primitives", () => {
  it("computes stable mean next-token cross entropy and gradients", () => {
    const result = tokenCrossEntropy(new Float32Array([2, 0, 0, 2]), 2, 2, [0, 1]);
    expect(result.loss).toBeGreaterThan(0);
    expect(result.loss).toBeLessThan(0.2);
    expect(result.gradient[0]).toBeLessThan(0);
    expect(result.gradient[1]).toBeGreaterThan(0);
    expect(result.gradient[2]).toBeGreaterThan(0);
    expect(result.gradient[3]).toBeLessThan(0);
  });

  it("clips gradients and updates parameters with AdamW", () => {
    const values = new Float32Array([1, -1]);
    const gradients = new Float32Array([3, 4]);
    const state = createAdamWState();
    const result = adamWStep([{ name: "weights", values, gradients }], state, {
      learningRate: 0.01, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
      weightDecay: 0, maxGradientNorm: 1,
    });
    expect(result.gradientNorm).toBeCloseTo(5);
    expect(result.appliedGradientNorm).toBe(1);
    expect(result.step).toBe(1);
    expect(values[0]).toBeLessThan(1);
    expect(values[1]).toBeLessThan(-1);
  });

  it("keeps optimizer moments between updates", () => {
    const values = new Float32Array([1]);
    const gradients = new Float32Array([1]);
    const state = createAdamWState();
    const parameter = [{ name: "bias", values, gradients }];
    adamWStep(parameter, state);
    const firstStep = values[0]!;
    adamWStep(parameter, state);
    expect(state.step).toBe(2);
    expect(values[0]).toBeLessThan(firstStep);
    expect(state.firstMoments.has("bias")).toBe(true);
  });

  it("rejects targets outside vocabulary", () => {
    expect(() => tokenCrossEntropy(new Float32Array([0, 1]), 1, 2, [2]))
      .toThrow("outside the vocabulary");
  });

  it("rejects non-finite optimizer settings", () => {
    expect(() => adamWStep([{ name: "x", values: new Float32Array([1]), gradients: new Float32Array([1]) }],
      createAdamWState(), {
        learningRate: Number.POSITIVE_INFINITY, beta1: 0.9, beta2: 0.999, epsilon: 1e-8,
        weightDecay: 0, maxGradientNorm: 1,
      })).toThrow("finite numbers");
  });

  it("rejects non-finite parameter values", () => {
    expect(() => adamWStep([{
      name: "bad", values: new Float32Array([Number.NaN]), gradients: new Float32Array([0]),
    }], createAdamWState())).toThrow("Parameter values must be finite");
  });

  it("rejects non-finite gradients", () => {
    expect(() => adamWStep([{
      name: "bad", values: new Float32Array([0]), gradients: new Float32Array([Number.NaN]),
    }], createAdamWState())).toThrow("Gradients must be finite");
  });

  it("rejects duplicate parameter names before changing any weights", () => {
    const values = new Float32Array([1]);
    const state = createAdamWState();
    expect(() => adamWStep([
      { name: "duplicate", values, gradients: new Float32Array([1]) },
      { name: "duplicate", values: new Float32Array([2]), gradients: new Float32Array([1]) },
    ], state)).toThrow("unique");
    expect(values[0]).toBe(1);
    expect(state.step).toBe(0);
  });

  it("does not partially update earlier tensors when a later tensor is invalid", () => {
    const firstValues = new Float32Array([1]);
    const state = createAdamWState();
    expect(() => adamWStep([
      { name: "first", values: firstValues, gradients: new Float32Array([1]) },
      { name: "later", values: new Float32Array([Number.NaN]), gradients: new Float32Array([1]) },
    ], state)).toThrow("Parameter values must be finite");
    expect(firstValues[0]).toBe(1);
    expect(state.step).toBe(0);
    expect(state.firstMoments.size).toBe(0);
  });

  it("rejects a partially populated AdamW state without changing weights", () => {
    const values = new Float32Array([1]);
    const state = createAdamWState();
    state.step = 1;
    state.firstMoments.set("weights", new Float32Array([0]));
    expect(() => adamWStep([{
      name: "weights", values, gradients: new Float32Array([1]),
    }], state)).toThrow("both moments for every parameter");
    expect(values[0]).toBe(1);
    expect(state.step).toBe(1);
  });

  it("rejects optimizer moments belonging to an unknown parameter", () => {
    const values = new Float32Array([1]);
    const state = createAdamWState();
    state.firstMoments.set("other", new Float32Array([0]));
    state.secondMoments.set("other", new Float32Array([0]));
    expect(() => adamWStep([{
      name: "weights", values, gradients: new Float32Array([1]),
    }], state)).toThrow("unknown parameter");
    expect(values[0]).toBe(1);
    expect(state.step).toBe(0);
  });

  it("rejects corrupted optimizer moments without changing the existing step", () => {
    const state = createAdamWState();
    state.step = 1;
    state.secondMoments.set("weights", new Float32Array([0]));
    state.firstMoments.set("weights", new Float32Array([Number.NaN]));
    expect(() => adamWStep([{
      name: "weights", values: new Float32Array([1]), gradients: new Float32Array([1]),
    }], state)).toThrow("first moments must be finite");
    expect(state.step).toBe(1);
  });
});
