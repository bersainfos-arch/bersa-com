import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { prepareBersaStoredCorpusDataset } from "./stored-corpus-dataset";

function emptyStore(): BersaArtifactStore {
  return { get: async () => null, put: async () => undefined };
}

describe("BERSA admitted stored dataset bridge", () => {
  it("refuses to prepare tokenized data when no admitted corpus manifest exists", async () => {
    await expect(prepareBersaStoredCorpusDataset(
      emptyStore(),
      { prefix: "corpus", corpusId: "missing" },
      {
        minimumRecordsPerDossier: 1,
        minimumTrainingRecords: 0,
        minimumValidationRecords: 0,
        minimumTestRecords: 0,
      },
    )).rejects.toThrow("BERSA training blocked");
  });
});
