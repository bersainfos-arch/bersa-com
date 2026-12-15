import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaCheckpoint, decodeBersaCheckpointChunks } from "./checkpoint";
import { decodeBersaAdafactorCheckpoint, encodeBersaAdafactorCheckpoint, encodeBersaAdafactorCheckpointChunks } from "./adafactor-checkpoint";
import { createAdafactorState } from "./training";
import { trainBersaSequenceStepWithAdafactor } from "./train-step";

const config: BersaModelConfig = {
  name: "tiny-adafactor-resume", architecture: "decoder-only-transformer",
  vocabularySize: 8, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

describe("BERSA Adafactor durable checkpoint", () => {
  it("restores factored statistics and resumes from the exact optimizer step", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 7 });
    const state = createAdafactorState();
    trainBersaSequenceStepWithAdafactor([0, 1], [1, 2], config, initialized.weights, state);
    const bytes = encodeBersaAdafactorCheckpoint(config, initialized.weights, state, undefined, undefined, 3);
    const restored = decodeBersaAdafactorCheckpoint(bytes, config, new GradientTape());
    expect(restored.optimizerState.step).toBe(1);
    expect(restored.completedEpoch).toBe(3);
    expect(restored.optimizerState.rowMoments.size).toBe(state.rowMoments.size);
    expect(restored.optimizerState.columnMoments.size).toBe(state.columnMoments.size);
    expect(restored.optimizerState.vectorMoments.size).toBe(state.vectorMoments.size);
    expect(restored.optimizerConfig.learningRate).toBeGreaterThan(0);
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
  });

  it("restores a fresh checkpoint without allocating optimizer statistics", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 9 });
    const bytes = encodeBersaAdafactorCheckpoint(config, initialized.weights, createAdafactorState());
    const restored = decodeBersaAdafactorCheckpoint(bytes, config);
    expect(restored.optimizerState.step).toBe(0);
    expect(restored.optimizerState.rowMoments.size).toBe(0);
    expect(restored.optimizerState.columnMoments.size).toBe(0);
    expect(restored.optimizerState.vectorMoments.size).toBe(0);
  });
  it("restores directly from decoded tensors without serializing a second model blob", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 11 });
    const bytes = encodeBersaAdafactorCheckpoint(config, initialized.weights, createAdafactorState());
    const parsed = decodeBersaCheckpoint(bytes);
    const restored = decodeBersaAdafactorCheckpoint(parsed, config, new GradientTape());
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
    expect(restored.optimizerState.step).toBe(0);
  });
  it("restores optimizer step and moments from a streamed chunk checkpoint", async () => {
    const initialized = initializeBersaModelWeights(config, { seed: 17 });
    const state = createAdafactorState();
    trainBersaSequenceStepWithAdafactor([0, 1], [1, 2], config, initialized.weights, state);
    const chunks = encodeBersaAdafactorCheckpointChunks(
      config, initialized.weights, state, undefined, undefined, 1, 3, 16,
    );
    async function* fragmented() {
      for (const chunk of chunks) {
        for (let offset = 0; offset < chunk.length; offset += 5) {
          yield chunk.subarray(offset, Math.min(offset + 5, chunk.length));
        }
      }
    }
    const decoded = await decodeBersaCheckpointChunks(fragmented());
    const restored = decodeBersaAdafactorCheckpoint(decoded, config, new GradientTape());
    expect(restored.optimizerState.step).toBe(state.step);
    expect(restored.completedEpoch).toBe(1);
    expect(restored.completedBatch).toBe(3);
    expect(Array.from(Array.from(restored.optimizerState.rowMoments.values())[0] ?? []))
      .toEqual(Array.from(Array.from(state.rowMoments.values())[0] ?? []));
    expect(Array.from(restored.weights.tokenEmbeddings.value.data))
      .toEqual(Array.from(initialized.weights.tokenEmbeddings.value.data));
  });

});
