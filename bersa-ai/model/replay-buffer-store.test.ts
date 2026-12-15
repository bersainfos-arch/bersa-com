import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { buildBersaReplayBuffer } from "./continual-learning";
import { loadBersaReplayBuffer, saveBersaReplayBuffer } from "./replay-buffer-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array): Promise<void> { this.values.set(key, value.slice()); }
}

const buffer = buildBersaReplayBuffer([
  {
    recordId: "record-001", language: "fr", dossierId: "education",
    inputTokenIds: [1, 2], targetTokenIds: [2, 3],
  },
], { maximumExamples: 10 }, "2026-12-15T12:00:00.000Z");

describe("BERSA replay buffer storage", () => {
  it("persists and reloads an immutable replay snapshot", async () => {
    const store = new MemoryStore();
    await saveBersaReplayBuffer(store, "replay-v001", buffer);
    const loaded = await loadBersaReplayBuffer(store, "replay-v001");
    expect(loaded.examples).toEqual(buffer.examples);
    await expect(saveBersaReplayBuffer(store, "replay-v001", buffer))
      .rejects.toThrow("cannot be reused");
  });

  it("detects a corrupted payload", async () => {
    const store = new MemoryStore();
    await saveBersaReplayBuffer(store, "replay-v002", buffer);
    store.values.set("replay-buffers/replay-v002/revisions/data.json", new Uint8Array([1, 2, 3]));
    await expect(loadBersaReplayBuffer(store, "replay-v002")).rejects.toThrow("missing or corrupted");
  });

  it("enforces loading memory limits", async () => {
    const store = new MemoryStore();
    await saveBersaReplayBuffer(store, "replay-v003", buffer);
    await expect(loadBersaReplayBuffer(store, "replay-v003", { maximumBytes: 1 }))
      .rejects.toThrow("exceeds configured limits");
  });
});
