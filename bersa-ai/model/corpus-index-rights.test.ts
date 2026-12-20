import { describe, expect, it } from "vitest";
import { buildBersaCorpusIndexRightsStatus } from "./corpus-index-rights";

describe("statut des droits dans l'index documentaire BERSA", () => {
  it("ne transforme jamais une simple indexation en droit d'entraînement", () => {
    expect(buildBersaCorpusIndexRightsStatus(null)).toEqual({
      trainingEligible: false,
      trainingStatus: "not-authorized-for-training",
    });
  });

  it("n'accorde l'admissibilité qu'avec une décision humaine identifiée", () => {
    expect(buildBersaCorpusIndexRightsStatus({ reviewId: "review-123" })).toEqual({
      trainingEligible: true,
      trainingStatus: "human-approved",
    });
    expect(buildBersaCorpusIndexRightsStatus({ reviewId: " " })).toEqual({
      trainingEligible: false,
      trainingStatus: "not-authorized-for-training",
    });
  });
});
