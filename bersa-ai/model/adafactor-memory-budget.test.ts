import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "./architecture";
import {
  BERSA_TRAINING_MEMORY_LIMIT_BYTES,
  estimateBersaAdafactorTrainingMemory,
  planBersaAdafactorSequenceLength,
} from "./adafactor-memory-budget";

describe("BERSA Adafactor 1 GiB memory preflight", () => {
  it("accounts separately for weights, gradients, logits and activation workspaces", () => {
    const plan = estimateBersaAdafactorTrainingMemory(BERSA_110M_CONFIG, 128);
    expect(plan.weightsBytes).toBeGreaterThan(400 * 1024 * 1024);
    expect(plan.gradientsBytes).toBe(plan.weightsBytes);
    expect(plan.logitsBytes).toBe(128 * 32_000 * Float32Array.BYTES_PER_ELEMENT);
    expect(plan.logitsGradientBytes).toBe(plan.logitsBytes);
    expect(plan.estimatedPeakBytes).toBeGreaterThan(plan.weightsBytes + plan.gradientsBytes);
    expect(plan.checkpointBytes).toBeGreaterThan(plan.weightsBytes);
    expect(plan.checkpointPeakBytes).toBe(
      plan.weightsBytes + plan.optimizerBytes + plan.checkpointBytes + plan.runtimeReserveBytes,
    );
    expect(plan.estimatedPeakBytes).toBeGreaterThanOrEqual(plan.checkpointPeakBytes);
  });

  it("chooses the largest estimated sequence that fits within one GiB", () => {
    const plan = planBersaAdafactorSequenceLength(BERSA_110M_CONFIG);
    expect(plan.budgetBytes).toBe(BERSA_TRAINING_MEMORY_LIMIT_BYTES);
    expect(plan.fits).toBe(true);
    expect(plan.estimatedPeakBytes).toBeLessThanOrEqual(plan.budgetBytes);
    if (plan.sequenceLength < BERSA_110M_CONFIG.maximumSequenceLength) {
      expect(estimateBersaAdafactorTrainingMemory(
        BERSA_110M_CONFIG, plan.sequenceLength + 1,
      ).fits).toBe(false);
    }
  });

  it("rejects sequence lengths outside the model context", () => {
    expect(() => estimateBersaAdafactorTrainingMemory(BERSA_110M_CONFIG, 2049))
      .toThrow("outside the model context");
  });
});
