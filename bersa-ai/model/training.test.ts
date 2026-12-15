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
    expect(values[1]).toBeGreaterThan(-1);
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
});
