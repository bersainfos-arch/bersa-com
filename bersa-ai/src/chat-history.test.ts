import { describe, expect, it } from "vitest";
import { buildConversationRecallContext, getChatHistoryStorageKey, isCurrentChatRequest, loadChatHistory, mergeChatHistoryWithoutDataLoss, saveChatHistory, type Chat } from "./chat-history";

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
  it("does not let a stale request release the current account request lock", () => {
    const previous = new AbortController();
    const current = new AbortController();
    expect(isCurrentChatRequest(current, previous)).toBe(false);
    expect(isCurrentChatRequest(current, current)).toBe(true);
    expect(isCurrentChatRequest(null, previous)).toBe(false);
  });

  it("isolates authenticated accounts in separate storage namespaces and preserves the guest namespace", () => {
    expect(getChatHistoryStorageKey("account-a")).not.toBe(getChatHistoryStorageKey("account-b"));
    expect(getChatHistoryStorageKey("account/a")).not.toBe(getChatHistoryStorageKey("account%2Fa"));
    expect(getChatHistoryStorageKey(null)).toBe("bersa-ai-chats-guest");
    expect(getChatHistoryStorageKey("  ")).toBe("bersa-ai-chats-guest");
  });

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

describe("BERSA AI conversation recall", () => {
  it("retrieves relevant older exchanges and respects the current recent-message window", () => {
    const chats: Chat[] = [
      {
        id: "active",
        title: "Projet BERSA",
        updatedAt: 200,
        messages: [
          { id: "old-user", role: "user", content: "Nous construisons un moteur indépendant pour BERSA sans fournisseur commercial." },
          { id: "recent-user", role: "user", content: "Continuer le travail." },
        ],
      },
      {
        id: "other",
        title: "Autre sujet",
        updatedAt: 100,
        messages: [
          { id: "other-user", role: "user", content: "Explique la photosynthèse des plantes vertes." },
        ],
      },
    ];
    const context = buildConversationRecallContext(chats, "active", ["recent-user"], "Comment poursuivre le moteur indépendant BERSA ?");
    expect(context).toContain("moteur indépendant");
    expect(context).toContain("Projet BERSA");
    expect(context).not.toContain("photosynthèse");
    expect(context).not.toContain("Continuer le travail");
  });

  it("returns no recall for vague queries and enforces the context budget", () => {
    const chats: Chat[] = [{
      ...sample,
      messages: [{ id: "long", role: "assistant", content: "BERSA moteur indépendant architecture " + "détail ".repeat(500) }],
    }];
    expect(buildConversationRecallContext(chats, sample.id, [], "continuer")).toBe("");
    expect(buildConversationRecallContext(chats, sample.id, [], "BERSA moteur indépendant", 500).length).toBeLessThanOrEqual(500);
  });
});

describe("BERSA AI local and remote history merge", () => {
  it("adds remote-only conversations without changing local conversations", () => {
    const local = { ...sample, id: "local", title: "Local" };
    const remote = { ...sample, id: "remote", title: "Distant", updatedAt: 456 };
    const result = mergeChatHistoryWithoutDataLoss([local], [{ chat: remote, revision: 1 }]);
    expect(result.chats.map((chat) => chat.id)).toEqual(["remote", "local"]);
    expect(result.conflicts).toEqual([]);
    expect(result.chats.find((chat) => chat.id === "local")).toEqual(local);
  });

  it("keeps the local copy and reports divergent copies instead of overwriting either", () => {
    const local = { ...sample, title: "Version locale" };
    const remote = { ...sample, title: "Version distante", updatedAt: 456 };
    const result = mergeChatHistoryWithoutDataLoss([local], [{ chat: remote, revision: 3 }]);
    expect(result.chats).toEqual([local]);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toEqual({ chatId: local.id, local, remote: { chat: remote, revision: 3 } });
  });

  it("does not report an unchanged remote copy as a conflict", () => {
    const result = mergeChatHistoryWithoutDataLoss([sample], [{ chat: sample, revision: 2 }]);
    expect(result.chats).toEqual([sample]);
    expect(result.conflicts).toEqual([]);
  });
});

