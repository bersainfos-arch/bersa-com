import { describe, expect, it } from "vitest";
import { auditBersaSourceCandidates, normalizeBersaSourceUrl } from "./source-candidate-quality";

const candidate = (overrides: Partial<Parameters<typeof auditBersaSourceCandidates>[0][number]> = {}) => ({
  dossierId: "science",
  candidateId: "candidate-1",
  canonicalUrl: "https://Example.org/paper/?utm_source=test#section",
  title: "Scientific paper",
  provider: "Example",
  excerpt: "A verified metadata excerpt.",
  ...overrides,
});

describe("BERSA source candidate quality audit", () => {
  it("normalizes tracking parameters and fragments without dropping meaningful query values", () => {
    expect(normalizeBersaSourceUrl("https://Example.org/a/?q=2&utm_source=x#part"))
      .toBe("https://example.org/a?q=2");
    expect(normalizeBersaSourceUrl("javascript:alert(1)")).toBeNull();
  });

  it("finds same-URL candidates across dossiers without deleting either", () => {
    const report = auditBersaSourceCandidates([
      candidate(),
      candidate({ dossierId: "education", candidateId: "candidate-2", canonicalUrl: "https://example.org/paper" }),
    ]);
    expect(report.totalCandidates).toBe(2);
    expect(report.uniqueUrls).toBe(1);
    expect(report.duplicateGroups).toHaveLength(1);
    expect(report.duplicateGroups[0]?.crossDossier).toBe(true);
    expect(report.duplicateGroups[0]?.candidateIds).toEqual(["candidate-1", "candidate-2"]);
  });

  it("reports empty excerpts and incomplete metadata without granting eligibility", () => {
    const report = auditBersaSourceCandidates([
      candidate({ excerpt: "", title: "" }),
      candidate({ candidateId: "candidate-2", canonicalUrl: "not a URL" }),
    ]);
    expect(report.emptyExcerptCandidateIds).toEqual(["candidate-1"]);
    expect(report.missingMetadataCandidateIds).toContain("candidate-1");
    expect(report.missingMetadataCandidateIds).toContain("candidate-2");
    expect(report.trainingEligibleCount).toBe(0);
  });

  it("does not flag distinct URLs as duplicates", () => {
    const report = auditBersaSourceCandidates([
      candidate(),
      candidate({ candidateId: "candidate-2", canonicalUrl: "https://example.org/another-paper" }),
    ]);
    expect(report.duplicateGroups).toHaveLength(0);
    expect(report.uniqueUrls).toBe(2);
  });
});
