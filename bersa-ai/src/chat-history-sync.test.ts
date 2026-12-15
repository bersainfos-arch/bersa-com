import { describe, expect, it, vi } from "vitest";
import { synchronizeChatHistory } from "./chat-history-sync";
import type { Chat } from "./chat-history";

const local: Chat = {
  id: "local-1",
  title: "Version locale",
  updatedAt: 200,
  messages: [{ id: "m1", role: "user", content: "Texte local" }],
};

function cloudItem(id: string, title: string, updatedAt: number, revision: number) {
  return {
    id,
    title,
    revision,
    updatedAt: new Date(updatedAt).toISOString(),
    payload: { updatedAt, messages: [{ id: "m1", role: "assistant", content: "Texte cloud" }] },
  };
}

describe("BERSA local/cloud history reconciliation", () => {
  it("uploads local-only chats and downloads cloud-only chats without deleting either", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [cloudItem("cloud-1", "Cloud", 100, 2)], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ conversation: { revision: 1 } }, { status: 201 }));
    const result = await synchronizeChatHistory([local], "token", fetcher);
    expect(result.chats.map((chat) => chat.id).sort()).toEqual(["cloud-1", "local-1"]);
    expect(result.uploaded).toBe(1);
    expect(result.downloaded).toBe(1);
  });

  it("keeps newer local content and submits the cloud revision for optimistic update", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [cloudItem("local-1", "Ancien", 100, 7)], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ conversation: { revision: 8 } }));
    const result = await synchronizeChatHistory([local], "token", fetcher);
    expect(result.chats[0]?.title).toBe("Version locale");
    expect(result.uploaded).toBe(1);
    const [, updateInit] = fetcher.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(updateInit.body)).expectedRevision).toBe(7);
  });

  it("uses the newer cloud version when it is ahead of local history", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      items: [cloudItem("local-1", "Version cloud", 300, 4)],
      nextCursor: null,
    }));
    const result = await synchronizeChatHistory([local], "token", fetcher);
    expect(result.chats[0]?.title).toBe("Version cloud");
    expect(result.downloaded).toBe(1);
    expect(result.uploaded).toBe(0);
  });

  it("preserves local-only image attachments when a newer cloud text version is downloaded", async () => {
    const localWithImage: Chat = {
      ...local,
      updatedAt: 100,
      messages: [{ id: "m1", role: "assistant", content: "Texte local", imageUrl: "data:image/png;base64,local-image" }],
    };
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      items: [cloudItem("local-1", "Version cloud", 300, 4)],
      nextCursor: null,
    }));
    const result = await synchronizeChatHistory([localWithImage], "token", fetcher);
    expect(result.chats[0]?.title).toBe("Version cloud");
    expect(result.chats[0]?.messages[0]?.imageUrl).toBe("data:image/png;base64,local-image");
  });

  it("does not resurrect a locally cached conversation marked deleted in the cloud", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      items: [{
        id: "local-1",
        title: "Version locale",
        revision: 2,
        updatedAt: "2026-12-15T12:00:00.000Z",
        deletedAt: "2026-12-15T12:00:00.000Z",
        payload: { updatedAt: 200, messages: [] },
      }],
      nextCursor: null,
    }));
    const result = await synchronizeChatHistory([local], "token", fetcher);
    expect(result.chats).toEqual([]);
    expect(result.uploaded).toBe(0);
  });

  it("preserves local history when cloud storage is unavailable", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(
      { error: "D1 non configurée" },
      { status: 503 },
    ));
    await expect(synchronizeChatHistory([local], "token", fetcher)).rejects.toMatchObject({ status: 503 });
    expect(local.messages[0]?.content).toBe("Texte local");
  });

  it("retains local content and reports a revision conflict without overwriting", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [cloudItem("local-1", "Cloud", 100, 5)], nextCursor: null }))
      .mockResolvedValueOnce(Response.json({ error: "Conflit" }, { status: 409 }));
    const result = await synchronizeChatHistory([local], "token", fetcher);
    expect(result.chats[0]?.title).toBe("Version locale");
    expect(result.conflicts).toContain("local-1");
    expect(result.uploaded).toBe(0);
  });
});
