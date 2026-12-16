import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "./architecture";
import { assertBersaModelLoadFitsMemoryBudget, estimateBersaModelLoadMemory } from "./load-memory-budget";

describe("BERSA model load memory preflight", () => {
  it("accounts for weights, tensor buffers, tokenizer and reserve", () => {
    const estimate = estimateBersaModelLoadMemory(BERSA_110M_CONFIG, { maximumTensorArtifactBytes: 32 * 1024 * 1024, tokenizerBytes: 2 * 1024 * 1024, runtimeReserveBytes: 64 * 1024 * 1024 });
    expect(estimate.float32WeightsBytes).toBeGreaterThan(400 * 1024 * 1024);
    expect(estimate.estimatedLoadPeakBytes).toBe(
      estimate.float32WeightsBytes + 64 * 1024 * 1024 + 2 * 1024 * 1024 + 64 * 1024 * 1024,
    );
    expect(estimate.inferenceWorkspaceBytes).toBeGreaterThan(64 * 1024 * 1024);
    expect(estimate.estimatedInferencePeakBytes).toBe(
      estimate.float32WeightsBytes + 2 * 1024 * 1024
        + estimate.inferenceWorkspaceBytes + 64 * 1024 * 1024,
    );
    expect(estimate.estimatedPeakBytes).toBe(estimate.estimatedInferencePeakBytes);
  });
  it("rejects a host budget below the conservative estimate", () => {
    const estimate = estimateBersaModelLoadMemory(BERSA_110M_CONFIG, { maximumTensorArtifactBytes: 32 * 1024 * 1024, tokenizerBytes: 2 * 1024 * 1024 });
    expect(() => assertBersaModelLoadFitsMemoryBudget(estimate, 256 * 1024 * 1024)).toThrow("exceeding the configured");
  });
  it("accepts a budget that covers the estimate", () => {
    const estimate = estimateBersaModelLoadMemory(BERSA_110M_CONFIG, { maximumTensorArtifactBytes: 32 * 1024 * 1024, tokenizerBytes: 2 * 1024 * 1024 });
    expect(() => assertBersaModelLoadFitsMemoryBudget(estimate, estimate.estimatedPeakBytes)).not.toThrow();
  });
});