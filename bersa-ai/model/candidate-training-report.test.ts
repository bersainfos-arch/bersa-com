import { describe, expect, it } from "vitest";
import type { BersaStreamingStoredCorpusTrainingResult } from "./stored-corpus-training";
import { createBersaCandidateTrainingReport } from "./candidate-training-report";

const fixture = {
  history: [{
    epoch: 2,
    trainingLoss: 1.1,
    validationLoss: 1.2,
    validationPerplexity: 3.4,
    examplesTrained: 50,
    optimizerStep: 100,
    validationByLanguage: [{
      groupId: "fr", loss: 1.2, perplexity: 3.4, examplesEvaluated: 12, tokenCount: 500,
    }],
    validationByDossier: [{
      groupId: "science", loss: 1.2, perplexity: 3.4, examplesEvaluated: 12, tokenCount: 500,
    }],
  }],
  testEvaluation: { loss: 1.3, perplexity: 3.7, examples: 12, tokens: 500 },
  corpusFingerprint: "a".repeat(64),
  parameterCount: 110_000_000,
  tokenizerVocabularySize: 8192,
} as unknown as BersaStreamingStoredCorpusTrainingResult;

describe("BERSA candidate training report", () => {
  it("records aggregate held-out metrics but never marks a candidate as passed", () => {
    const report = createBersaCandidateTrainingReport(
      fixture, "BERSA-LM-110M", "2026-12-16T10:00:00.000Z",
    );
    expect(report.evaluationStatus).toBe("requires-independent-review");
    expect(report.finalValidation.languages[0]?.id).toBe("fr");
    expect(report.finalValidation.dossiers[0]?.id).toBe("science");
    expect(report.heldOutTest.examples).toBe(12);
    expect("passed" in report).toBe(false);
  });

  it("rejects a candidate with no held-out test examples", () => {
    const invalid = {
      ...fixture,
      testEvaluation: { loss: 0, perplexity: null, examples: 0, tokens: 0 },
    } as unknown as BersaStreamingStoredCorpusTrainingResult;
    expect(() => createBersaCandidateTrainingReport(invalid, "BERSA-LM-110M"))
      .toThrow("non-empty, finite held-out test metrics");
  });

  it("rejects missing language or dossier validation coverage", () => {
    const invalid = {
      ...fixture,
      history: [{
        ...fixture.history[0],
        validationByLanguage: [],
      }],
    } as unknown as BersaStreamingStoredCorpusTrainingResult;
    expect(() => createBersaCandidateTrainingReport(invalid, "BERSA-LM-110M"))
      .toThrow("held-out language coverage");
  });
});
