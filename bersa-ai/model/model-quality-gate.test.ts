import { describe, expect, it } from "vitest";
import { assessBersaModelQuality, type BersaModelQualityPolicy } from "./model-quality-gate";
import type { BersaEvaluation, BersaGroupedEvaluation } from "./trainer";

const policy: BersaModelQualityPolicy = {
  minimumValidationExamples: 20,
  maximumValidationLoss: 2,
  maximumValidationPerplexity: 8,
  maximumGroupLoss: 2.5,
  maximumGroupPerplexity: 12,
  requiredLanguages: ["fr", "ln"],
  requiredDossiers: ["education", "law-governance"],
};
const overall: BersaEvaluation = {
  loss: 1.5, perplexity: 4.5, examplesEvaluated: 30, tokenCount: 300,
};
const languages: BersaGroupedEvaluation[] = [
  { groupId: "fr", loss: 1.2, perplexity: 3.3, examplesEvaluated: 20, tokenCount: 200 },
  { groupId: "ln", loss: 1.8, perplexity: 6.1, examplesEvaluated: 10, tokenCount: 100 },
];
const dossiers: BersaGroupedEvaluation[] = [
  { groupId: "education", loss: 1.4, perplexity: 4.1, examplesEvaluated: 18, tokenCount: 180 },
  { groupId: "law-governance", loss: 1.7, perplexity: 5.5, examplesEvaluated: 12, tokenCount: 120 },
];

describe("BERSA model quality gate", () => {
  it("passes when every configured overall, language and dossier threshold passes", () => {
    const result = assessBersaModelQuality({
      overall, languageMetrics: languages, dossierMetrics: dossiers, policy,
      evaluatedAt: "2026-12-15T12:00:00.000Z",
    });
    expect(result.passed).toBe(true);
    expect(result.report.passed).toBe(true);
    expect(result.report.languageCoverage).toEqual(["fr", "ln"]);
  });

  it("blocks promotion when a required language or dossier is missing", () => {
    const result = assessBersaModelQuality({
      overall, languageMetrics: [languages[0]!], dossierMetrics: dossiers, policy,
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Missing required language evaluation: ln.");
  });

  it("blocks a weak subgroup even when the overall average passes", () => {
    const weakLanguages = [
      languages[0]!,
      { ...languages[1]!, loss: 4, perplexity: 55 },
    ];
    const result = assessBersaModelQuality({
      overall, languageMetrics: weakLanguages, dossierMetrics: dossiers, policy,
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Language quality threshold failed: ln.");
  });

  it("blocks a subgroup whose held-out sample count is below policy", () => {
    const sparseLanguages = [
      { ...languages[0]!, examplesEvaluated: 1, tokenCount: 10 },
      { ...languages[1]!, examplesEvaluated: 29, tokenCount: 290 },
    ];
    const result = assessBersaModelQuality({
      overall, languageMetrics: sparseLanguages, dossierMetrics: dossiers,
      policy: { ...policy, minimumGroupValidationExamples: 5 },
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Insufficient validation examples for language: fr.");
  });

  it("rejects a non-positive subgroup sample threshold", () => {
    expect(() => assessBersaModelQuality({
      overall, languageMetrics: languages, dossierMetrics: dossiers,
      policy: { ...policy, minimumGroupValidationExamples: 0 },
    })).toThrow("Minimum group validation examples");
  });

  it("blocks insufficient or empty validation data", () => {
    const result = assessBersaModelQuality({
      overall: { loss: 0, perplexity: 1, examplesEvaluated: 0, tokenCount: 0 },
      languageMetrics: [], dossierMetrics: [], policy,
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("No usable held-out validation tokens were evaluated.");
  });

  it("rejects subgroup metrics that do not cover the complete validation split", () => {
    const result = assessBersaModelQuality({
      overall,
      languageMetrics: [{ ...languages[0]!, examplesEvaluated: 19 }],
      dossierMetrics: dossiers,
      policy,
    });
    expect(result.passed).toBe(false);
    expect(result.failures).toContain("Missing required language evaluation: ln.");
  });

  it("rejects duplicate required language or dossier identifiers", () => {
    expect(() => assessBersaModelQuality({
      overall, languageMetrics: languages, dossierMetrics: dossiers,
      policy: { ...policy, requiredLanguages: ["fr", "fr"] },
    })).toThrow("duplicate required languages");
  });

  it("rejects invalid policy thresholds", () => {
    expect(() => assessBersaModelQuality({
      overall, languageMetrics: languages, dossierMetrics: dossiers,
      policy: { ...policy, maximumGroupLoss: Number.NaN },
    })).toThrow("finite positive");
  });
});
