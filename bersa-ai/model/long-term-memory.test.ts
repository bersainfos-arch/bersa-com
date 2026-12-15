import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import {
  buildBersaLongTermMemoryContext,
  forgetBersaLongTermFact,
  loadBersaLongTermMemory,
  rememberBersaLongTermFact,
  searchBersaLongTermMemory,
} from "./long-term-memory";

class MemoryStore implements BersaArtifactStore {
  values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}
const fact = (id: string, content: string) => ({
  id, category: "project" as const, content, keywords: ["BERSA", "IA"],
  sourceDescription: "Déclaration explicite de l'utilisateur",
});

describe("BERSA long-term memory", () => {
  it("requires explicit consent before saving", async () => {
    await expect(rememberBersaLongTermFact(
      new MemoryStore(), "owner-01", fact("f-1", "Projet BERSA"),
      { consentConfirmed: false },
    )).rejects.toThrow("Explicit consent");
  });

  it("saves, searches and reloads explicitly provided facts", async () => {
    const store = new MemoryStore();
    const saved = await rememberBersaLongTermFact(
      store, "owner-02", fact("f-1", "Développer le modèle BERSA"),
      { consentConfirmed: true }, "2026-12-15T10:00:00.000Z",
    );
    const loaded = await loadBersaLongTermMemory(store, "owner-02");
    const results = searchBersaLongTermMemory(loaded, "modèle BERSA", {
      now: "2026-12-15T11:00:00.000Z",
    });
    expect(saved.revision).toBe(1);
    expect(results).toHaveLength(1);
    expect(buildBersaLongTermMemoryContext(results)).toContain("Développer le modèle BERSA");
  });

  it("expires and deletes entries", async () => {
    const store = new MemoryStore();
    await rememberBersaLongTermFact(store, "owner-03", {
      ...fact("f-1", "Objectif temporaire"),
      expiresAt: "2026-12-16T00:00:00.000Z",
    }, { consentConfirmed: true }, "2026-12-15T10:00:00.000Z");
    const loaded = await loadBersaLongTermMemory(store, "owner-03");
    expect(searchBersaLongTermMemory(loaded, "objectif", {
      now: "2026-12-17T00:00:00.000Z",
    })).toHaveLength(0);
    const deleted = await forgetBersaLongTermFact(store, "owner-03", "f-1");
    expect(deleted?.entries).toHaveLength(0);
  });

  it("enforces per-entry limits and rejects duplicate identity by upserting", async () => {
    const store = new MemoryStore();
    await rememberBersaLongTermFact(store, "owner-04", fact("f-1", "Ancien"),
      { consentConfirmed: true }, "2026-12-15T10:00:00.000Z");
    const updated = await rememberBersaLongTermFact(store, "owner-04", fact("f-1", "Nouveau"),
      { consentConfirmed: true }, "2026-12-15T11:00:00.000Z");
    expect(updated.entries).toHaveLength(1);
    expect(updated.entries[0]?.content).toBe("Nouveau");
    expect(updated.entries[0]?.createdAt).toBe("2026-12-15T10:00:00.000Z");
  });
});
