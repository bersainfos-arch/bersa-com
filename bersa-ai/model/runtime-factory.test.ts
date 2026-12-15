import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import type { BersaArtifactStore } from "./artifact-store";
import { writeBersaQuantizedArtifacts } from "./artifact-store";
import { initializeBersaModelWeights } from "./initialize";
import {
  decodeBersaModelCheckpoint,
  encodeDifferentiableBersaModelCheckpoint,
  getBersaModelCheckpointTensors,
} from "./model-checkpoint";
import { loadBersaRuntimeFromArtifacts } from "./runtime-factory";

const config: BersaModelConfig = {
  name: "tiny-runtime-factory",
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

describe("BERSA runtime factory", () => {
  it("loads a versioned model artifact and runs native generation", async () => {
    const initialized = initializeBersaModelWeights(config, { seed: 27 });
    const raw = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights),
      config,
    );
    const store = new MemoryStore();
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(raw), {
      prefix: "models/runtime-factory/v1",
      modelName: config.name,
      shardBytes: 1024,
    });
    const runtime = await loadBersaRuntimeFromArtifacts(
      store,
      config,
      {
        prefix: "models/runtime-factory/v1",
        maximumArtifactBytes: 100_000,
        maximumTensorArtifactBytes: 100_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      { maximumWeightBytes: 1_000_000, maximumNewTokens: 2 },
    );
    const result = runtime.generate([1, 2], { maxNewTokens: 1 });
    expect(result.generatedTokenIds).toHaveLength(1);
    expect(runtime.status().completedRequests).toBe(1);
  });

  it("requires the artifact memory cap to fit within runtime memory cap", async () => {
    await expect(loadBersaRuntimeFromArtifacts(
      new MemoryStore(),
      config,
      {
        prefix: "models/no-load",
        maximumArtifactBytes: 100_000,
        maximumTensorArtifactBytes: 100_000,
        maximumFloat32WeightBytes: 2_000_000,
      },
      { maximumWeightBytes: 1_000_000, maximumNewTokens: 2 },
    )).rejects.toThrow("cannot exceed");
  });
});
