import { describe, expect, it } from "vitest";
import {
  appendBersaConversationMessage,
  buildBersaConversationContext,
  loadBersaConversationMemory,
} from "./conversation-memory";
import type { BersaArtifactStore } from "./artifact-store";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}
const message = (id: string, role: "user" | "assistant", content: string) => ({
  id, role, content, createdAt: "2026-12-15T10:00:00.000Z",
});

describe("BERSA conversation memory", () => {
  it("persists, reloads and appends messages in order", async () => {
    const store = new MemoryStore();
    await appendBersaConversationMessage(store, "chat-001", message("m-1", "user", "Bonjour"));
    const saved = await appendBersaConversationMessage(
      store, "chat-001", message("m-2", "assistant", "Bonjour. Comment aider ?"),
    );
    const loaded = await loadBersaConversationMemory(store, "chat-001");
    expect(loaded?.revision).toBe(2);
    expect(loaded?.messages.map((item) => item.id)).toEqual(["m-1", "m-2"]);
    expect(buildBersaConversationContext(saved)).toContain("Utilisateur: Bonjour");
  });

  it("keeps only newest complete messages within configured limits", async () => {
    const store = new MemoryStore();
    await appendBersaConversationMessage(store, "chat-002", message("m-1", "user", "Ancien"));
    const saved = await appendBersaConversationMessage(
      store, "chat-002", message("m-2", "assistant", "Réponse"),
      { maximumMessages: 2, maximumTotalCharacters: 8 },
    );
    expect(saved.messages.map((item) => item.id)).toEqual(["m-2"]);
  });

  it("rejects duplicate IDs and oversized messages", async () => {
    const store = new MemoryStore();
    const first = message("m-1", "user", "Salut");
    await appendBersaConversationMessage(store, "chat-003", first);
    await expect(appendBersaConversationMessage(store, "chat-003", first)).rejects.toThrow("Duplicate");
    await expect(appendBersaConversationMessage(
      store, "chat-003", message("m-2", "user", "trop long"), { maximumMessageCharacters: 3 },
    )).rejects.toThrow("Invalid BERSA conversation message");
  });

  it("returns empty context for a new conversation", () => {
    expect(buildBersaConversationContext(null)).toBe("");
  });
});
