import { describe, expect, it } from "vitest";
import { persistApprovedBersaReview } from "./approved-review-persistence";
import type { BersaArtifactStore } from "./artifact-store";

class MemoryStore implements BersaArtifactStore {
  writes = 0;
  async get() { return null; }
  async put() { this.writes += 1; }
}

describe("legacy file-backed rights admission", () => {
  it("fails closed and never writes corpus data", async () => {
    const store = new MemoryStore();
    await expect(persistApprovedBersaReview("review-1", {
      store,
      language: "fr",
      includeInTraining: true,
      reviewQueue: { prefix: "review", queueId: "queue" },
      corpus: { prefix: "corpus", corpusId: "native-v1" },
    })).rejects.toThrow("Legacy BERSA file-backed rights admission is disabled");
    expect(store.writes).toBe(0);
  });
});
