import { describe, expect, it } from "vitest";
import {
  dequantizeBersaTensor,
  estimateBersaQuantizedBytes,
  quantizeBersaTensor,
  quantizeBersaCheckpoint,
  dequantizeBersaCheckpoint,
  compareBersaCheckpointPayloadBytes,
} from "./quantization";
import { initializeBersaModelWeights } from "./initialize";
import { createDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import type { BersaModelConfig } from "./architecture";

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


const tinyConfig: BersaModelConfig = {
  name: "BERSA-INT8-ROUNDTRIP",
  architecture: "decoder-only-transformer",
  vocabularySize: 32,
  hiddenSize: 8,
  layerCount: 1,
  attentionHeadCount: 2,
  feedForwardSize: 16,
  maximumSequenceLength: 16,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

describe("BERSA quantized checkpoint pipeline", () => {
  it("quantizes and restores every model tensor with a 75% payload reduction", () => {
    const initialized = initializeBersaModelWeights(tinyConfig, {
      seed: 20261217,
      maxEstimatedTrainingBytes: 8 * 1024 * 1024,
    });
    const checkpoint = createDifferentiableBersaModelCheckpoint(
      tinyConfig, initialized.weights, "2026-12-17T00:00:00.000Z",
    );
    const packed = quantizeBersaCheckpoint(checkpoint);
    const restored = dequantizeBersaCheckpoint(packed);
    const sizes = compareBersaCheckpointPayloadBytes(checkpoint);

    expect(packed.tensors).toHaveLength(checkpoint.tensors.length);
    expect(restored.tensors).toHaveLength(checkpoint.tensors.length);
    expect(sizes.float32Bytes).toBeGreaterThan(0);
    expect(sizes.int8Bytes * 4).toBe(sizes.float32Bytes);
    expect(sizes.reductionRatio).toBe(0.75);
    for (let tensorIndex = 0; tensorIndex < checkpoint.tensors.length; tensorIndex += 1) {
      const original = checkpoint.tensors[tensorIndex]!;
      const recovered = restored.tensors[tensorIndex]!;
      expect(recovered.name).toBe(original.name);
      expect(recovered.shape).toEqual(original.shape);
      const quantized = packed.tensors[tensorIndex]!;
      for (let index = 0; index < original.values.length; index += 1) {
        expect(Math.abs(recovered.values[index]! - original.values[index]!))
          .toBeLessThanOrEqual(quantized.scale + 1e-7);
      }
    }
  });

  it("rejects empty and duplicate-tensor quantized checkpoints", () => {
    expect(() => quantizeBersaCheckpoint({
      formatVersion: 1, modelName: "x", createdAt: "2026-12-17T00:00:00.000Z",
      metadata: {}, tensors: [],
    })).toThrow("empty");
    const invalid = {
      formatVersion: 1 as const, modelName: "x", createdAt: "2026-12-17T00:00:00.000Z",
      metadata: {},
      tensors: [
        { name: "same", shape: [1], values: new Float32Array([1]) },
        { name: "same", shape: [1], values: new Float32Array([2]) },
      ],
    };
    expect(() => quantizeBersaCheckpoint(invalid)).toThrow("unique");
  });
});
