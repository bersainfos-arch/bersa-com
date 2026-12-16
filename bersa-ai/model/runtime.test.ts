import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { BersaModelRuntime, estimateBersaRuntimeWeightBytes } from "./runtime";

const config: BersaModelConfig = {
  name: "tiny-runtime-model",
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

function createRuntime(maximumWeightBytes = 1_000_000, maximumNewTokens = 4) {
  const initialized = initializeBersaModelWeights(config, { seed: 101 });
  const checkpoint = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
  const weights = decodeBersaModelCheckpoint(checkpoint, config);
  return new BersaModelRuntime(config, weights, { maximumWeightBytes, maximumNewTokens });
}

describe("BERSA bounded inference runtime", () => {
  it("runs generation and reports resource usage", () => {
    const runtime = createRuntime();
    const result = runtime.generate([1, 4, 5], { maxNewTokens: 2, temperature: 0 });
    expect(result.generatedTokenIds).toHaveLength(2);
    expect(runtime.status()).toMatchObject({
      loaded: true,
      activeRequests: 0,
      completedRequests: 1,
      rejectedRequests: 0,
    });
  });


  it("passes reserved-token exclusions through the bounded runtime", () => {
    const runtime = createRuntime();
    const result = runtime.generate([1, 4, 5], {
      maxNewTokens: 4,
      temperature: 0,
      bannedTokenIds: [0, 1, 2],
    });
    expect(result.generatedTokenIds.every((tokenId) => ![0, 1, 2].includes(tokenId))).toBe(true);
  });

  it("rejects model weights larger than the configured memory budget", () => {
    expect(() => createRuntime(1)).toThrow("exceed the runtime memory budget");
  });

  it("rejects prompts and generation lengths outside runtime limits", () => {
    const runtime = createRuntime(1_000_000, 2);
    expect(() => runtime.generate([1], { maxNewTokens: 3 })).toThrow("generation length");
    expect(() => runtime.generate(Array(9).fill(1), { maxNewTokens: 1 })).toThrow("context window");
    expect(runtime.status().rejectedRequests).toBe(2);
  });

  it("unloads weights and refuses subsequent generation", () => {
    const runtime = createRuntime();
    runtime.unload();
    expect(runtime.status().loaded).toBe(false);
    expect(() => runtime.generate([1], { maxNewTokens: 1 })).toThrow("unloaded");
  });

  it("rejects malformed tensors inside transformer blocks before inference", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 102 });
    const checkpoint = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const decoded = decodeBersaModelCheckpoint(checkpoint, config);
    const weights = {
      ...decoded,
      blocks: decoded.blocks.map((block, index) =>
        index === 0 ? { ...block, queryBias: new Float32Array(1) } : block,
      ),
    };
    expect(() => new BersaModelRuntime(config, weights, {
      maximumWeightBytes: 1_000_000, maximumNewTokens: 2,
    })).toThrow("do not match the configured architecture");
  });

  it("rejects non-finite parameters before loading the runtime", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 103 });
    const checkpoint = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const weights = decodeBersaModelCheckpoint(checkpoint, config);
    weights.blocks[0]!.queryBias[0] = Number.NaN;
    expect(() => new BersaModelRuntime(config, weights, {
      maximumWeightBytes: 1_000_000, maximumNewTokens: 2,
    })).toThrow("non-finite parameter");
  });

  it("streams generated tokens and releases the single-request lock", async () => {
    const runtime = createRuntime();
    const events: number[] = [];
    const iterator = runtime.stream([1, 4, 5], {
      maxNewTokens: 2,
      temperature: 0,
      yieldControl: async () => undefined,
    });
    for await (const event of iterator) events.push(event.tokenId);
    expect(events.length).toBeGreaterThan(0);
    expect(runtime.status()).toMatchObject({
      loaded: true,
      activeRequests: 0,
      completedRequests: 1,
      rejectedRequests: 0,
    });
  });

  it("releases the request lock when a streamed generation is cancelled", async () => {
    const runtime = createRuntime();
    const controller = new AbortController();
    controller.abort();
    const iterator = runtime.stream([1, 4], {
      maxNewTokens: 2,
      signal: controller.signal,
      yieldControl: async () => undefined,
    });
    await expect(iterator.next()).rejects.toThrow("cancelled");
    expect(runtime.status()).toMatchObject({
      activeRequests: 0,
      completedRequests: 0,
      rejectedRequests: 1,
    });
  });

  it("releases the runtime lock when the consumer closes a token stream early", async () => {
    const runtime = createRuntime();
    const iterator = runtime.stream([1, 4], {
      maxNewTokens: 4,
      temperature: 0,
      yieldControl: async () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    });

    await iterator.next();
    expect(runtime.status().activeRequests).toBe(1);
    await iterator.return(undefined as never);
    expect(runtime.status().activeRequests).toBe(0);
    expect(runtime.generate([1, 4], { maxNewTokens: 1, temperature: 0 }).generatedTokenIds).toHaveLength(1);
  });

  it("releases the runtime lock when cancellation arrives between generated tokens", async () => {
    const runtime = createRuntime();
    const controller = new AbortController();
    let releaseYield: (() => void) | undefined;
    const iterator = runtime.stream([1, 4], {
      maxNewTokens: 4,
      signal: controller.signal,
      yieldControl: async () => new Promise<void>((resolve) => { releaseYield = resolve; }),
    });

    await iterator.next();
    const nextToken = iterator.next();
    expect(releaseYield).toBeTypeOf("function");
    controller.abort();
    releaseYield?.();
    await expect(nextToken).rejects.toThrow("cancelled");
    expect(runtime.status()).toMatchObject({
      activeRequests: 0,
      completedRequests: 0,
      rejectedRequests: 1,
    });
  });

  it("records host memory snapshots at load, generation boundaries and token checkpoints", async () => {
    let rss = 100;
    const phases: string[] = [];
    const initialized = initializeBersaModelWeights(config, { seed: 104 });
    const checkpoint = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const weights = decodeBersaModelCheckpoint(checkpoint, config);
    const runtime = new BersaModelRuntime(config, weights, {
      maximumWeightBytes: 1_000_000,
      maximumNewTokens: 3,
      sampleMemory: (phase) => {
        phases.push(phase);
        return { rssBytes: rss++, heapUsedBytes: 40 };
      },
    });
    expect(runtime.status().memoryTelemetry.samples).toBe(1);
    const iterator = runtime.stream([1, 4], {
      maxNewTokens: 2,
      temperature: 0,
      yieldControl: async () => undefined,
    });
    for await (const _event of iterator) { /* sample once per emitted token */ }
    const telemetry = runtime.status().memoryTelemetry;
    expect(telemetry.samples).toBeGreaterThanOrEqual(5);
    expect(telemetry.peakRssBytes).toBeGreaterThan(100);
    expect(runtime.status().memorySampleFailures).toBe(0);
    expect(phases[0]).toBe("weights-loaded");
    expect(phases).toContain("generation-start");
    expect(phases).toContain("token");
    expect(phases).toContain("generation-end");
  });

  it("keeps inference working when the optional host sampler fails", () => {
    const initialized = initializeBersaModelWeights(config, { seed: 105 });
    const checkpoint = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const weights = decodeBersaModelCheckpoint(checkpoint, config);
    const runtime = new BersaModelRuntime(config, weights, {
      maximumWeightBytes: 1_000_000,
      maximumNewTokens: 2,
      sampleMemory: () => ({ rssBytes: -1 }),
    });
    const result = runtime.generate([1, 3], { maxNewTokens: 1 });
    expect(result.generatedTokenIds).toHaveLength(1);
    expect(runtime.status().memorySampleFailures).toBe(3);
  });

  it("estimates Float32 weight bytes from the architecture", () => {
    expect(estimateBersaRuntimeWeightBytes(config)).toBeGreaterThan(0);
  });
});
