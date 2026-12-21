import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG, BERSA_MICRO_CONFIG, countBersaParameters, formatParameterCount, validateBersaModelConfig } from "./architecture";

describe("BERSA native model architecture contract", () => {
  it("keeps the CPU pilot vocabulary bounded and aligned with its runtime profile", () => {
    expect(BERSA_MICRO_CONFIG.vocabularySize).toBe(1_024);
    expect(BERSA_MICRO_CONFIG.hiddenSize).toBe(32);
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
