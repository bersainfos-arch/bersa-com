import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG, BERSA_MICRO_CONFIG, countBersaParameters, formatParameterCount, validateBersaModelConfig } from "./architecture";

describe("BERSA native model architecture contract", () => {
  it("keeps the CPU pilot vocabulary bounded and aligned with its runtime profile", () => {
    expect(BERSA_MICRO_CONFIG.vocabularySize).toBe(4_096);
    expect(BERSA_MICRO_CONFIG.hiddenSize).toBe(96);
    expect(BERSA_MICRO_CONFIG.maximumSequenceLength).toBe(512);
  });
  it("keeps the improved Micro profile below one million parameters", () => {
    const micro = countBersaParameters(BERSA_MICRO_CONFIG);
    expect(micro.total).toBe(889_920);
    expect(micro.approximateFloat32WeightBytes).toBe(3_559_680);
    expect(BERSA_MICRO_CONFIG.layerCount).toBe(4);
    expect(BERSA_MICRO_CONFIG.feedForwardSize).toBe(384);
    expect(BERSA_MICRO_CONFIG.maximumSequenceLength).toBe(256);
  });

  it("defines a standalone decoder-only Transformer above 100 million parameters", () => {
    const result = countBersaParameters(BERSA_110M_CONFIG);
    expect(result.total).toBeGreaterThan(100_000_000);
    expect(result.total).toBe(111_204_864);
    expect(result.outputProjection).toBe(0);
    expect(formatParameterCount(result.total)).toBe("111.20 million");
  });

  it("accounts for float32 weight storage without allocating model weights", () => {
    const result = countBersaParameters(BERSA_110M_CONFIG);
    expect(result.approximateFloat32WeightBytes).toBe(result.total * 4);
  });

  it("rejects incompatible attention dimensions", () => {
    expect(() => validateBersaModelConfig({
      ...BERSA_110M_CONFIG,
      hiddenSize: 770,
    })).toThrow("hiddenSize must be divisible");
  });

  it("supports an untied output projection when explicitly requested", () => {
    const result = countBersaParameters({ ...BERSA_110M_CONFIG, tiedTokenEmbeddings: false });
    expect(result.outputProjection).toBe(BERSA_110M_CONFIG.vocabularySize * BERSA_110M_CONFIG.hiddenSize);
  });
});
