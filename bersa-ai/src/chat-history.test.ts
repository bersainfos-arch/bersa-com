import { describe, expect, it } from "vitest";
import { buildConversationRecallContext, loadChatHistory, saveChatHistory, loadLocalChatTrash, moveChatToLocalTrash, restoreChatFromLocalTrash, permanentlyDeleteLocalTrashChat, mergeChatHistoryWithoutDataLoss, type Chat } from "./chat-history";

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

  it("persists verified public research links with the assistant answer", () => {
    const sourcedChat: Chat = {
      ...sample,
      messages: [
        { id: "u1", role: "user", content: "Recherche scientifique." },
        {
          id: "a1",
          role: "assistant",
          content: "Voici la synthèse.",
          researchSources: [{
            title: "Publication scientifique",
            url: "https://doi.org/10.1000/example",
            excerpt: "Résumé disponible.",
            provider: "Crossref",
            publishedAt: "2025",
          }],
        },
      ],
    };
    const storage = memoryStorage();
    expect(saveChatHistory(storage, "history", [sourcedChat], sourcedChat.id)).toBe(true);
    expect(loadChatHistory(storage, "history")[0]?.messages[1]?.researchSources).toEqual([
      {
        title: "Publication scientifique",
        url: "https://doi.org/10.1000/example",
        excerpt: "Résumé disponible.",
        provider: "Crossref",
        publishedAt: "2025",
      },
    ]);
  });

  it("persists the interrupted state so a partial answer can be continued after reload", () => {
    const interruptedChat: Chat = {
      ...sample,
      messages: [
        { id: "u1", role: "user", content: "Explique ce sujet." },
        { id: "a1", role: "assistant", content: "Premier passage conservé.", interrupted: true },
      ],
    };
    const storage = memoryStorage();
    expect(saveChatHistory(storage, "history", [interruptedChat], interruptedChat.id)).toBe(true);
    expect(loadChatHistory(storage, "history")[0]?.messages[1]).toMatchObject({
      content: "Premier passage conservé.",
      interrupted: true,
    });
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

  it("keeps the last valid snapshot when a later primary write is damaged", () => {
    const storage = memoryStorage();
    expect(saveChatHistory(storage, "history", [sample], sample.id)).toBe(true);
    const newer = { ...sample, title: "Version plus récente", updatedAt: 456 };
    expect(saveChatHistory(storage, "history", [newer], newer.id)).toBe(true);
    storage.setItem("history", "{");
    expect(loadChatHistory(storage, "history")[0]?.title).toBe("Conversation de test");
  });

  it("recovers the previous complete history when the primary record is corrupt", () => {
    const storage = memoryStorage({ history: "{", "history:backup": JSON.stringify({ version: 1, chats: [sample] }) });
    expect(loadChatHistory(storage, "history")[0]?.id).toBe("chat-1");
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


describe("BERSA guest conversation trash", () => {
  it("moves a conversation to device trash and restores all its messages", () => {
    const storage = memoryStorage();
    expect(moveChatToLocalTrash(storage, "guest-history", sample, 456)).toBe(true);
    expect(loadLocalChatTrash(storage, "guest-history")[0]?.deletedAt).toBe(456);
    const restored = restoreChatFromLocalTrash(storage, "guest-history", "chat-1");
    expect(restored?.messages).toHaveLength(2);
    expect(loadChatHistory(storage, "guest-history")[0]?.id).toBe("chat-1");
    expect(loadLocalChatTrash(storage, "guest-history")).toEqual([]);
  });


  it("keeps the trash copy when the main history cannot be written", () => {
    const storage = memoryStorage();
    expect(moveChatToLocalTrash(storage, "guest-history", sample, 456)).toBe(true);
    const failingStorage = {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        if (key === "guest-history") throw new Error("quota exceeded");
        storage.setItem(key, value);
      },
    };
    expect(restoreChatFromLocalTrash(failingStorage, "guest-history", "chat-1")).toBeNull();
    expect(loadLocalChatTrash(storage, "guest-history")[0]?.chat.id).toBe("chat-1");
  });

  it("requires an explicit permanent deletion from device trash", () => {
    const storage = memoryStorage();
    moveChatToLocalTrash(storage, "guest-history", sample, 789);
    expect(permanentlyDeleteLocalTrashChat(storage, "guest-history", "chat-1")).toBe(true);
    expect(loadLocalChatTrash(storage, "guest-history")).toEqual([]);
  });

  it("recovers a damaged guest trash record from its backup", () => {
    const storage = memoryStorage({
      "guest-history:trash": "{",
      "guest-history:trash:backup": JSON.stringify([{ chat: sample, deletedAt: 999 }]),
    });
    expect(loadLocalChatTrash(storage, "guest-history")[0]?.chat.id).toBe("chat-1");
  });
});


describe("BERSA local and remote history merge", () => {
  it("adds remote conversations that are not present locally", () => {
    const remote: Chat = { ...sample, id: "remote-1", title: "Distant", updatedAt: 456 };
    const result = mergeChatHistoryWithoutDataLoss([sample], [{ chat: remote, revision: 1 }]);
    expect(result.chats.map((chat) => chat.id)).toEqual(["remote-1", "chat-1"]);
    expect(result.conflicts).toEqual([]);
  });

  it("keeps the local copy and reports divergent copies as a conflict", () => {
    const local = { ...sample, title: "Modification locale", updatedAt: 200 };
    const remote = { ...sample, title: "Modification distante", updatedAt: 300 };
    const result = mergeChatHistoryWithoutDataLoss([local], [{ chat: remote, revision: 2 }]);
    expect(result.chats).toEqual([local]);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.local).toEqual(local);
    expect(result.conflicts[0]?.remote.chat).toEqual(remote);
  });

  it("does not report identical local and remote conversations as conflicts", () => {
    const result = mergeChatHistoryWithoutDataLoss([sample], [{ chat: sample, revision: 1 }]);
    expect(result.chats).toEqual([sample]);
    expect(result.conflicts).toEqual([]);
  });
});
