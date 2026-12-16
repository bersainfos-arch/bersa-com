import { describe, expect, it } from "vitest";
import { benchmarkBersaRuntime, benchmarkLoadedBersaRuntime } from "./runtime-benchmark";
import { initializeBersaModelWeights } from "./initialize";
import { BersaModelRuntime } from "./runtime";
import type { BersaModelConfig } from "./architecture";

const tinyConfig: BersaModelConfig = {
  name: "tiny-benchmark-model", architecture: "decoder-only-transformer",
  vocabularySize: 16, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function createLoadedRuntime() {
  const initialized = initializeBersaModelWeights(tinyConfig, { seed: 901 });
  return new BersaModelRuntime(tinyConfig, initialized.weights, {
    maximumWeightBytes: 1_000_000, maximumNewTokens: 2,
  });
}

describe("BERSA runtime benchmark", () => {
  it("separates warmup from measured runs and reports throughput without retaining text", async () => {
    let calls = 0;
    let clock = 0;
    const result = await benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 3,
      now: () => clock,
      runOnce: async () => {
        calls += 1;
        clock += 100;
        return { generatedTokens: calls === 1 ? 99 : 20 };
      },
    });
    expect(calls).toBe(4);
    expect(result.warmupRuns).toBe(1);
    expect(result.measuredRuns).toBe(3);
    expect(result.totalGeneratedTokens).toBe(60);
    expect(result.tokensPerSecond).toBe(200);
    expect(result.medianMillisecondsPerRun).toBe(100);
    expect(result.p95MillisecondsPerRun).toBe(100);
    expect(JSON.stringify(result)).not.toContain("prompt");
  });

  it("rejects invalid token counts", async () => {
    await expect(benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 1,
      runOnce: async () => ({ generatedTokens: -1 }),
    })).rejects.toThrow("invalid token count");
  });

  it("rejects a non-monotonic or zero-duration clock", async () => {
    let calls = 0;
    await expect(benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 1,
      now: () => calls++ === 0 ? 10 : 10,
      runOnce: async () => ({ generatedTokens: 4 }),
    })).rejects.toThrow("strictly increasing");
  });

  it("benchmarks the actual loaded native runtime and counts generated tokens", async () => {\n    const runtime = createLoadedRuntime();\n    let clock = 0;\n    const result = await benchmarkLoadedBersaRuntime({\n      runtime, promptTokenIds: [2, 4, 5],\n      generation: { maxNewTokens: 2, temperature: 0 },\n      warmupRuns: 1, measuredRuns: 2, now: () => { clock += 25; return clock; },\n    });\n    expect(result.totalGeneratedTokens).toBe(4);\n    expect(result.tokensPerSecond).toBe(80);\n    expect(runtime.status().completedRequests).toBe(3);\n  });\n\n  it("refuses to benchmark an unloaded native runtime", async () => {\n    const runtime = createLoadedRuntime();\n    runtime.unload();\n    await expect(benchmarkLoadedBersaRuntime({\n      runtime, promptTokenIds: [2, 4], generation: { maxNewTokens: 1 },\n    })).rejects.toThrow("unloaded BERSA runtime");\n  });\n\n  it("rejects zero measured runs", async () => {
    await expect(benchmarkBersaRuntime({
      measuredRuns: 0,
      runOnce: async () => ({ generatedTokens: 1 }),
    })).rejects.toThrow("measuredRuns");
  });
});
