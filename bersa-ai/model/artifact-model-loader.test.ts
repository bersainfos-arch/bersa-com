import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import {
  loadBersaModelWeightsFromArtifacts,
} from "./artifact-model-loader";
import type { BersaArtifactStore } from "./artifact-store";
import { writeBersaQuantizedArtifacts } from "./artifact-store";
import { initializeBersaModelWeights } from "./initialize";
import {
  decodeBersaModelCheckpoint,
  encodeDifferentiableBersaModelCheckpoint,
  getBersaModelCheckpointTensors,
} from "./model-checkpoint";

const config: BersaModelConfig = {
  name: "tiny-artifact-loader",
  architecture: "decoder-only-transformer",
  vocabularySize: 16,
  hiddenSize: 4,
  layerCount: 1,
  attentionHeadCount: 2,
  feedForwardSize: 8,
  maximumSequenceLength: 8,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

class MemoryStore implements BersaArtifactStore {
  private readonly values = new Map<string, Uint8Array>();
  async get(key: string) {
    const value = this.values.get(key);
    return value ? new Uint8Array(value) : null;
  }
  async put(key: string, value: Uint8Array) {
    this.values.set(key, new Uint8Array(value));
  }
}

describe("BERSA model artifact loader", () => {
  it("reconstructs native model weights from versioned INT8 artifacts", async () => {
    const initialized = initializeBersaModelWeights(config, { seed: 17 });
    const original = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights),
      config,
    );
    const store = new MemoryStore();
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(original), {
      prefix: "models/test-loader/v1",
      modelName: config.name,
      shardBytes: 1024,
    });
    const restored = await loadBersaModelWeightsFromArtifacts(store, config, {
      prefix: "models/test-loader/v1",
      maximumTotalBytes: 100_000,
      maximumTensorBytes: 100_000,
      maximumFloat32WeightBytes: 1_000_000,
    });
    expect(restored.blocks).toHaveLength(config.layerCount);
    for (let index = 0; index < original.tokenEmbeddings.data.length; index += 1) {
      expect(Math.abs(
        restored.tokenEmbeddings.data[index]! - original.tokenEmbeddings.data[index]!,
      )).toBeLessThan(0.001);
    }
    expect(restored.positionEmbeddings.data.length).toBe(original.positionEmbeddings.data.length);
  });

  it("refuses the model before downloading tensors when the Float32 budget is too small", async () => {
    const store = new MemoryStore();
    await expect(loadBersaModelWeightsFromArtifacts(store, config, {
      prefix: "models/not-present",
      maximumFloat32WeightBytes: 1,
    })).rejects.toThrow("Float32 loading limit");
  });
});
