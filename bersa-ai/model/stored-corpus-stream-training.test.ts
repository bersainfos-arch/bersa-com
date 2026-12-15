import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import { trainBersaFromStoredCorpusStreams } from "./stored-corpus-stream-training";

class MemoryStore implements BersaArtifactStore {
  async get() { return null; }
  async put() {}
}

describe("legacy durable corpus stream trainer", () => {
  it("blocks before rights lookup, tokenizer training, or model allocation when corpus admission fails", async () => {
    const store = new MemoryStore();
    let rightsLookupCalled = false;
    await expect(trainBersaFromStoredCorpusStreams({} as BersaModelConfig, {
      store,
      rightsEvidenceProvider: {
        async getApprovedCorpusEvidence() {
          rightsLookupCalled = true;
          throw new Error("No approval");
        },
      },
      checkpointPrefix: "training/legacy",
      tokenizerPrefix: "tokenizers/legacy",
      corpus: {
        store,
        storage: { prefix: "corpora", corpusId: "missing-legacy-corpus" },
        minimumRecordsPerDossier: 1,
      },
      epochs: 1,
      maximumTrainingExamplesPerEpoch: 8,
    })).rejects.toThrow("BERSA training blocked");
    expect(rightsLookupCalled).toBe(false);
  });
});
