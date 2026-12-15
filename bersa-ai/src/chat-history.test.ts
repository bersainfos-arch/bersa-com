import { describe, expect, it } from "vitest";
import { loadChatHistory, saveChatHistory, type Chat } from "./chat-history";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    value: (key: string) => values.get(key),
  };
}

const sample: Chat = {
  id: "chat-1",
  title: "Conversation de test",
  updatedAt: 123,
  messages: [
    { id: "m1", role: "user", content: "Bonjour" },
    { id: "m2", role: "assistant", content: "Bonjour !", imageUrl: "data:image/png;base64,secret" },
  ],
};

describe("BERSA AI chat history persistence", () => {
  it("loads the legacy array format so existing conversations remain available", () => {
    const storage = memoryStorage({ history: JSON.stringify([sample]) });
    expect(loadChatHistory(storage, "history")[0]?.messages).toHaveLength(2);
  });

  it("writes a versioned format and excludes generated image payloads", () => {
    const storage = memoryStorage();
    expect(saveChatHistory(storage, "history", [sample], sample.id)).toBe(true);
    const saved = JSON.parse(storage.value("history") || "{}");
    expect(saved.version).toBe(1);
    expect(saved.chats[0].messages[1].imageUrl).toBeUndefined();
    expect(loadChatHistory(storage, "history")[0]?.messages[1]?.content).toBe("Bonjour !");
  });

  it("ignores malformed conversations without failing the whole restore", () => {
    const storage = memoryStorage({
      history: JSON.stringify([sample, { id: "broken", messages: "not-an-array" }]),
    });
    expect(loadChatHistory(storage, "history")).toHaveLength(1);
  });

  it("returns an empty history for corrupt JSON or unavailable storage", () => {
    expect(loadChatHistory(memoryStorage({ history: "{" }), "history")).toEqual([]);
    const unavailable = { getItem: () => { throw new Error("blocked"); } };
    expect(loadChatHistory(unavailable, "history")).toEqual([]);
  });

  it("keeps the active conversation when older conversations exceed the retention limit", () => {
    const chats = Array.from({ length: 31 }, (_, index) => ({
      ...sample,
      id: `chat-${index}`,
      updatedAt: index,
    }));
    const storage = memoryStorage();
    expect(saveChatHistory(storage, "history", chats, "chat-0")).toBe(true);
    const restored = loadChatHistory(storage, "history");
    expect(restored).toHaveLength(30);
    expect(restored.some((chat) => chat.id === "chat-0")).toBe(true);
  });

  it("reports storage quota failures instead of throwing into the chat", () => {
    const fullStorage = { setItem: () => { throw new Error("quota exceeded"); } };
    expect(saveChatHistory(fullStorage, "history", [sample], sample.id)).toBe(false);
  });
});
