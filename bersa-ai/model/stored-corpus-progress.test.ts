import { describe, expect, it } from "vitest";
import { getBersaStoredCorpusProgress } from "./stored-corpus-progress";
import type { BersaArtifactStore } from "./artifact-store";

class EmptyStore implements BersaArtifactStore {
  async get() { return null; }
  async put() { /* no-op */ }
}

describe("stored BERSA corpus progress", () => {
  it("reports all ten dossiers from persisted storage, not source candidates", async () => {
    const report = await getBersaStoredCorpusProgress(new EmptyStore(), {
      prefix: "corpora", corpusId: "bersa-lm-v1",
    }, { minimumRecordsPerDossier: 5 });
    expect(report.dossiers).toHaveLength(10);
    expect(report.acceptedTotal).toBe(0);
    expect(report.targetTotal).toBe(50);
    expect(report.remainingTotal).toBe(50);
    expect(report.completionPercent).toBe(0);
    expect(report.ready).toBe(false);
    expect(report.dossiers.every((dossier) => dossier.remaining === 5)).toBe(true);
    expect(report.auditFailures).toContain("Manifeste du corpus absent.");
  });

  it("reports remaining language-specific corpus targets separately", async () => {
    const report = await getBersaStoredCorpusProgress(new EmptyStore(), {
      prefix: "corpora", corpusId: "language-progress",
    }, {
      minimumRecordsPerDossier: 1,
      minimumRecordsByLanguageByDossier: { general: { fr: 2, ln: 3 } },
    });
    const general = report.dossiers.find((dossier) => dossier.dossierId === "general")!;
    expect(general.languageTargets).toEqual({ fr: 2, ln: 3 });
    expect(general.languageShortages).toEqual({ fr: 2, ln: 3 });
  });

  it("rejects an invalid dossier target", async () => {
    await expect(getBersaStoredCorpusProgress(new EmptyStore(), {
      prefix: "corpora", corpusId: "bersa-lm-v1",
    }, { minimumRecordsPerDossier: 0 })).rejects.toThrow("Invalid BERSA dossier corpus target");
  });
});
