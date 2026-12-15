import { describe, expect, it } from "vitest";
import {
  adafactorStep, createAdafactorState, BERSA_ADAFACTOR_DEFAULTS,
  type AdafactorParameter,
} from "./training";

describe("BERSA factored Adafactor optimizer", () => {
  it("updates matrix weights while storing only row and column moments", () => {
    const matrixParameter: AdafactorParameter = {
      name: "matrix", rows: 3, columns: 4,
      values: new Float32Array(12).fill(1),
      gradients: new Float32Array(12).fill(0.5),
    };
    const state = createAdafactorState();
    const result = adafactorStep([matrixParameter], state, {
      ...BERSA_ADAFACTOR_DEFAULTS, learningRate: 0.01, weightDecay: 0,
    });
    expect(result.step).toBe(1);
    expect(result.optimizerStateBytes).toBe((3 + 4) * Float32Array.BYTES_PER_ELEMENT);
    expect(state.rowMoments.get("matrix")).toHaveLength(3);
    expect(state.columnMoments.get("matrix")).toHaveLength(4);
    expect(state.vectorMoments.size).toBe(0);
    expect(matrixParameter.values.every((value) => value < 1)).toBe(true);
  });

  it("uses a vector accumulator for one-dimensional parameters", () => {
    const parameter: AdafactorParameter = {
      name: "norm", rows: 1, columns: 4,
      values: new Float32Array([1, 1, 1, 1]),
      gradients: new Float32Array([0.5, 0.5, 0.5, 0.5]),
    };
    const state = createAdafactorState();
    const result = adafactorStep([parameter], state);
    expect(result.optimizerStateBytes).toBe(4 * Float32Array.BYTES_PER_ELEMENT);
    expect(state.vectorMoments.get("norm")).toHaveLength(4);
    expect(state.rowMoments.size).toBe(0);
  });

  it("rejects invalid tensor shapes before changing parameters", () => {
    const parameter: AdafactorParameter = {
      name: "broken", rows: 2, columns: 3,
      values: new Float32Array(5).fill(1),
      gradients: new Float32Array(5).fill(1),
    };
    const before = Array.from(parameter.values);
    expect(() => adafactorStep([parameter], createAdafactorState()))
      .toThrow("matrix shapes");
    expect(Array.from(parameter.values)).toEqual(before);
  });
});
