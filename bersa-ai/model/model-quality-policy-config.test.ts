import { describe, expect, it } from "vitest";
import { parseBersaModelQualityPolicy } from "./model-quality-policy-config";

const policyEnv = {
  BERSA_QUALITY_MIN_VALIDATION_EXAMPLES: "100",
  BERSA_QUALITY_MIN_GROUP_VALIDATION_EXAMPLES: "20",
  BERSA_QUALITY_MAX_VALIDATION_LOSS: "2",
  BERSA_QUALITY_MAX_VALIDATION_PERPLEXITY: "8",
  BERSA_QUALITY_MAX_GROUP_LOSS: "2.5",
  BERSA_QUALITY_MAX_GROUP_PERPLEXITY: "12",
  BERSA_QUALITY_REQUIRED_LANGUAGES: "fr,ln",
  BERSA_QUALITY_REQUIRED_DOSSIERS: "law,science",
};

describe("BERSA model-quality policy configuration", () => {
  it("does not invent a policy when the research team has supplied none", () => {
    expect(parseBersaModelQualityPolicy({})).toBeNull();
  });

  it("parses a complete explicit policy", () => {
    expect(parseBersaModelQualityPolicy(policyEnv)).toEqual({
      minimumValidationExamples: 100,
      minimumGroupValidationExamples: 20,
      maximumValidationLoss: 2,
      maximumValidationPerplexity: 8,
      maximumGroupLoss: 2.5,
      maximumGroupPerplexity: 12,
      requiredLanguages: ["fr", "ln"],
      requiredDossiers: ["law", "science"],
    });
  });

  it("rejects partial policy configuration", () => {
    expect(() => parseBersaModelQualityPolicy({
      BERSA_QUALITY_MIN_VALIDATION_EXAMPLES: "100",
    })).toThrow("Incomplete BERSA model-quality policy");
  });

  it("rejects invalid thresholds and duplicate coverage identifiers", () => {
    expect(() => parseBersaModelQualityPolicy({
      ...policyEnv, BERSA_QUALITY_MAX_VALIDATION_PERPLEXITY: "0",
    })).toThrow("finite positive number");
    expect(() => parseBersaModelQualityPolicy({
      ...policyEnv, BERSA_QUALITY_REQUIRED_LANGUAGES: "fr,fr",
    })).toThrow("unique comma-separated identifiers");
  });
});
