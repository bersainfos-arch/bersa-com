import { describe, expect, it } from "vitest";
import {
  registerBersaImageCandidate,
  reviewBersaImageCandidate,
  selectApprovedBersaImageCandidates,
} from "./corpus-registry";
import type { BersaImageCorpusCandidate } from "./corpus-admission";

const candidate: BersaImageCorpusCandidate = {
  candidateId: "image-001",
  sourceUri: "https://example.org/image",
  origin: "public-corpus",
  assetSha256: "b".repeat(64),
  caption: "A public landscape.",
  creator: "Creator",
  rightsHolder: "Rights holder",
  rightsBasis: "open-license",
  licenseOrPermissionId: "CC-BY-4.0",
  evidenceReference: "https://example.org/license",
  trainingScopeConfirmed: true,
  privacy: "public",
  explicitTrainingConsent: false,
  attributionRequired: true,
  attributionText: "Creator, CC BY 4.0",
};

const action = {
  reviewerId: "reviewer-01",
  note: "License and training scope evidence checked.",
  reviewedAt: "2026-12-15T12:00:00.000Z",
};

describe("BERSA Image corpus review registry", () => {
  it("keeps eligible records pending until an explicit human approval", () => {
    const pending = registerBersaImageCandidate(candidate);
    expect(pending.eligibility.admitted).toBe(true);
    expect(pending.reviewStatus).toBe("pending");
    expect(selectApprovedBersaImageCandidates([pending])).toHaveLength(0);

    const approved = reviewBersaImageCandidate(pending, "approved", action);
    expect(selectApprovedBersaImageCandidates([approved])).toEqual([approved]);
  });

  it("cannot approve a candidate that failed the rights gate", () => {
    const pending = registerBersaImageCandidate({
      ...candidate,
      evidenceReference: "",
    });
    expect(() => reviewBersaImageCandidate(pending, "approved", action))
      .toThrow("Ineligible BERSA Image candidate cannot be approved.");
  });

  it("requires reviewer identity, a note and a valid timestamp", () => {
    const pending = registerBersaImageCandidate(candidate);
    expect(() => reviewBersaImageCandidate(pending, "approved", {
      ...action, reviewerId: "",
    })).toThrow("Reviewer identity and review note are required.");
    expect(() => reviewBersaImageCandidate(pending, "approved", {
      ...action, reviewedAt: "not-a-date",
    })).toThrow("A valid review timestamp is required.");
  });

  it("does not allow a second review decision", () => {
    const pending = registerBersaImageCandidate(candidate);
    const rejected = reviewBersaImageCandidate(pending, "rejected", action);
    expect(() => reviewBersaImageCandidate(rejected, "approved", action))
      .toThrow("BERSA Image candidate has already been reviewed.");
  });

  it("rejects forged eligibility and missing review evidence", () => {
    const pending = registerBersaImageCandidate(candidate);
    const approved = reviewBersaImageCandidate(pending, "approved", action);
    expect(() => selectApprovedBersaImageCandidates([{
      ...approved,
      candidate: { ...approved.candidate, privacy: "sensitive" },
    }])).toThrow("Approved BERSA Image candidate metadata no longer matches");
    expect(() => selectApprovedBersaImageCandidates([{
      ...approved,
      reviewerId: "",
    }])).toThrow("missing valid review evidence");
  });

  it("rejects duplicate assets in the approved training selection", () => {
    const first = reviewBersaImageCandidate(
      registerBersaImageCandidate(candidate), "approved", action,
    );
    const second = reviewBersaImageCandidate(
      registerBersaImageCandidate({ ...candidate, candidateId: "image-002" }),
      "approved",
      action,
    );
    expect(() => selectApprovedBersaImageCandidates([first, second]))
      .toThrow("Duplicate approved BERSA Image asset");
  });
});
