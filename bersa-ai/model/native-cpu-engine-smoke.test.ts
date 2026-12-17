import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { benchmarkBersaRuntime } from "./runtime-benchmark";
import { BersaModelRuntime } from "./runtime";

/**
 * End-to-end CPU smoke test for the BERSA-owned inference path.
 * This deliberately uses a tiny randomly initialized model: it proves that
 * tensor execution, autoregressive token generation and benchmarking work.
 * It does NOT claim language quality or trained production weights.
 */
const smokeConfig: BersaModelConfig = {
  name: "BERSA-CPU-SMOKE-TEST",
  architecture: "decoder-only-transformer",
  vocabularySize: 64,
  hiddenSize: 16,
  layerCount: 2,
  attentionHeadCount: 4,
  feedForwardSize: 32,
  maximumSequenceLength: 32,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

describe("BERSA native CPU engine smoke test", () => {
  it("initializes, serializes, reloads, generates tokens and benchmarks the native runtime", async () => {
    const initialized = initializeBersaModelWeights(smokeConfig, {
      seed: 20261217,
      maxEstimatedTrainingBytes: 32 * 1024 * 1024,
    });
    const checkpoint = encodeDifferentiableBersaModelCheckpoint(smokeConfig, initialized.weights);
    const weights = decodeBersaModelCheckpoint(checkpoint, smokeConfig);
    const runtime = new BersaModelRuntime(smokeConfig, weights, {
      maximumWeightBytes: 2 * 1024 * 1024,
      maximumNewTokens: 4,
    });

    const prompt = [2, 5, 7, 11];
    const generation = { maxNewTokens: 4, temperature: 0, bannedTokenIds: [0, 1, 2, 3] };
    const generated = runtime.generate(prompt, generation);

    expect(initialized.parameterCount).toBeGreaterThan(0);
    expect(generated.generatedTokenIds).toHaveLength(4);
    expect(generated.generatedTokenIds.every((id) => id >= 4 && id < smokeConfig.vocabularySize)).toBe(true);
    expect(runtime.status()).toMatchObject({ loaded: true, activeRequests: 0, completedRequests: 1 });

    let clock = 0;
    const benchmark = await benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 3,
      now: () => {
        clock += 10;
        return clock;
      },
      runOnce: async () => ({
        generatedTokens: runtime.generate(prompt, generation).generatedTokenIds.length,
      }),
    });

    expect(benchmark.totalGeneratedTokens).toBe(12);
    expect(benchmark.tokensPerSecond).toBeGreaterThan(0);
    expect(benchmark.measuredRuns).toBe(3);
    expect(runtime.status().completedRequests).toBe(5);
    runtime.unload();
    expect(runtime.status().loaded).toBe(false);
  });
});
