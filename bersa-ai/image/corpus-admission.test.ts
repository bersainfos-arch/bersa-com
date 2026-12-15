import { describe, expect, it } from "vitest";
import {
  evaluateBersaImageCorpusCandidate,
  findBersaImageCorpusDuplicates,
  type BersaImageCorpusCandidate,
} from "./corpus-admission";

const validCandidate: BersaImageCorpusCandidate = {
  candidateId: "bersa-image-candidate-001",
  sourceUri: "https://example.org/image/001",
  origin: "public-corpus",
  assetSha256: "a".repeat(64),
  caption: "A landscape photograph of a river.",
  creator: "Photographer",
  rightsHolder: "Rights holder",
  rightsBasis: "open-license",
  licenseOrPermissionId: "CC-BY-4.0",
  evidenceReference: "https://example.org/license/001",
  trainingScopeConfirmed: true,
  privacy: "public",
  explicitTrainingConsent: false,
  attributionRequired: true,
  attributionText: "Photographer — CC BY 4.0",
};

describe("BERSA Image corpus admission", () => {
  it("sends a fully documented candidate to human rights review", () => {
    const decision = evaluateBersaImageCorpusCandidate(validCandidate);
    expect(decision.admitted).toBe(true);
    expect(decision.requiredReview).toBe("human-rights-review");
    expect(decision.reasons).toEqual([]);
  });

  it("rejects user uploads without separate explicit training consent", () => {
    const decision = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      origin: "user-upload",
    });
    expect(decision.admitted).toBe(false);
    expect(decision.reasons).toContain("user-upload-excluded-without-separate-training-consent");
  });

  it("rejects personal and sensitive material unless personal consent is explicit", () => {
    const personal = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      privacy: "personal",
    });
    expect(personal.reasons).toContain("personal-content-requires-explicit-training-consent");

    const sensitive = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      privacy: "sensitive",
      explicitTrainingConsent: true,
    });
    expect(sensitive.reasons).toContain("sensitive-content-prohibited");
  });

  it("rejects missing rights evidence, training scope and required attribution", () => {
    const decision = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      evidenceReference: "",
      trainingScopeConfirmed: false,
      attributionText: "",
    });
    expect(decision.reasons).toContain("missing-rights-evidence");
    expect(decision.reasons).toContain("model-training-scope-not-confirmed");
    expect(decision.reasons).toContain("required-attribution-missing");
  });

  it("rejects malformed source URLs and content digests", () => {
    const decision = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      sourceUri: "http://example.org/image",
      assetSha256: "not-a-digest",
    });
    expect(decision.reasons).toContain("source-must-be-https");
    expect(decision.reasons).toContain("invalid-sha256");
  });

  it("detects duplicate digests only among eligible candidates", () => {
    const first = evaluateBersaImageCorpusCandidate(validCandidate);
    const duplicate = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      candidateId: "bersa-image-candidate-002",
    });
    const rejected = evaluateBersaImageCorpusCandidate({
      ...validCandidate,
      candidateId: "bersa-image-candidate-003",
      privacy: "sensitive",
    });
    expect(findBersaImageCorpusDuplicates([first, duplicate, rejected])).toEqual(["a".repeat(64)]);
  });
});
