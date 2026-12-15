import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { buildBersaKnowledgeIndex, type BersaKnowledgeIndexInput } from "./knowledge-index";
import { loadBersaKnowledgeIndex, saveBersaKnowledgeIndex } from "./knowledge-index-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array): Promise<void> { this.values.set(key, value.slice()); }
}

const sourceData: BersaKnowledgeIndexInput = {
  sources: [{ id: "src-001", title: "Source vérifiable" }],
  concepts: [{
    id: "concept-001", label: "Souveraineté numérique", language: "fr",
    dossierId: "technology", sourceIds: ["src-001"],
  }],
  relations: [],
};
const index = buildBersaKnowledgeIndex(sourceData, "2026-12-15T10:00:00.000Z");

describe("BERSA knowledge index storage", () => {
  it("saves and reloads an immutable, provenance-checked snapshot", async () => {
    const store = new MemoryStore();
    await saveBersaKnowledgeIndex(store, "knowledge-v001", index);
    const loaded = await loadBersaKnowledgeIndex(store, "knowledge-v001");
    expect(loaded).toEqual(index);
    await expect(saveBersaKnowledgeIndex(store, "knowledge-v001", index))
      .rejects.toThrow("cannot be reused");
  });

  it("detects modified payload bytes", async () => {
    const store = new MemoryStore();
    await saveBersaKnowledgeIndex(store, "knowledge-v002", index);
    store.values.set("knowledge-indexes/knowledge-v002/revisions/index.json", new Uint8Array([1, 2, 3]));
    await expect(loadBersaKnowledgeIndex(store, "knowledge-v002"))
      .rejects.toThrow("missing or corrupted");
  });

  it("enforces size and concept-count limits", async () => {
    const store = new MemoryStore();
    await saveBersaKnowledgeIndex(store, "knowledge-v003", index);
    await expect(loadBersaKnowledgeIndex(store, "knowledge-v003", { maximumBytes: 1 }))
      .rejects.toThrow("exceeds configured limits");
    await expect(loadBersaKnowledgeIndex(store, "knowledge-v003", { maximumConcepts: 0 }))
      .rejects.toThrow("positive safe integers");
  });

  it("refuses concepts whose provenance source is absent", async () => {
    const store = new MemoryStore();
    const invalid = {
      ...index,
      concepts: [{ ...index.concepts[0]!, sourceIds: ["missing-source"] }],
    };
    await expect(saveBersaKnowledgeIndex(store, "knowledge-v004", invalid))
      .rejects.toThrow("Unknown BERSA knowledge source");
  });
});
