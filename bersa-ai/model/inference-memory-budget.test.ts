import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "./architecture";
import {
  assertBersaInferenceFitsMemoryBudget,
  estimateBersaInferenceMemory,
} from "./inference-memory-budget";

describe("BERSA single-request inference memory preflight", () => {
  it("accounts for the full fixed KV cache, attention scratch and logits", () => {
    const estimate = estimateBersaInferenceMemory(BERSA_110M_CONFIG, {
      sequenceLength: 1024,
      runtimeReserveBytes: 64 * 1024 * 1024,
    });
    expect(estimate.keyValueCacheBytes).toBe(
      2 * 12 * 2048 * 768 * Float32Array.BYTES_PER_ELEMENT,
    );
    expect(estimate.attentionScratchBytes).toBe(
      2 * 12 * 2048 * Float32Array.BYTES_PER_ELEMENT,
    );
    expect(estimate.logitsBytes).toBe(32_000 * Float32Array.BYTES_PER_ELEMENT);
    expect(estimate.estimatedPeakBytes).toBe(
      estimate.estimatedKnownBuffersBytes + estimate.runtimeReserveBytes,
    );
    // The current cache is allocated at maximum context even for a shorter prompt.
    expect(estimate.keyValueCacheBytes).toBe(144 * 1024 * 1024);
  });

  it("rejects context lengths outside the configured window", () => {
    expect(() => estimateBersaInferenceMemory(BERSA_110M_CONFIG, {
      sequenceLength: 2049,
      runtimeReserveBytes: 1,
    })).toThrow("context window");
  });

  it("rejects a budget below the estimate", () => {
    const estimate = estimateBersaInferenceMemory(BERSA_110M_CONFIG, {
      sequenceLength: 2048,
      runtimeReserveBytes: 64 * 1024 * 1024,
    });
    expect(() => assertBersaInferenceFitsMemoryBudget(estimate, 128 * 1024 * 1024))
      .toThrow("exceeding the configured");
  });

  it("accepts a budget that covers the estimate", () => {
    const estimate = estimateBersaInferenceMemory(BERSA_110M_CONFIG, {
      sequenceLength: 2048,
      runtimeReserveBytes: 64 * 1024 * 1024,
    });
    expect(() => assertBersaInferenceFitsMemoryBudget(estimate, estimate.estimatedPeakBytes))
      .not.toThrow();
  });
});
