import { describe, expect, it, vi } from "vitest";
import {
  BersaChatSyncError,
  createCloudChat,
  listCloudChats,
  updateCloudChat,
} from "./chat-cloud-sync";
import type { Chat } from "./chat-history";

const chat: Chat = {
  id: "chat-1",
  title: "Étude",
  updatedAt: 1_797_340_000_000,
  messages: [{ id: "m1", role: "user", content: "Bonjour", imageUrl: "data:image/png;base64,private" }],
};

describe("BERSA cloud chat adapter", () => {
  it("sends the current bearer token and excludes generated image data", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ conversation: { revision: 1 } }, { status: 201 }));
    await createCloudChat(chat, "current-access-token", fetcher);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/bersa-ai/conversations");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer current-access-token");
    const body = JSON.parse(String(init.body));
    expect(body.payload.messages[0]).not.toHaveProperty("imageUrl");
    expect(body.payload.messages[0].content).toBe("Bonjour");
  });

  it("maps cloud conversations back into local chat records", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      items: [{
        id: "chat-1",
        title: "Étude",
        revision: 3,
        updatedAt: "2026-12-15T10:00:00.000Z",
        payload: { updatedAt: 1_797_340_000_000, messages: [{ id: "m1", role: "assistant", content: "Réponse" }] },
      }],
      nextCursor: null,
    }));
    const result = await listCloudChats("token", fetcher);
    expect(result.chats[0]).toMatchObject({
      id: "chat-1",
      title: "Étude",
      messages: [{ id: "m1", role: "assistant", content: "Réponse" }],
    });
  });

  it("sends the expected revision when updating", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ conversation: { revision: 2 } }));
    await updateCloudChat(chat, 1, "token", fetcher);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/bersa-ai/conversations/chat-1");
    expect(JSON.parse(String(init.body)).expectedRevision).toBe(1);
  });

  it("does not send a request without a session token", async () => {
    const fetcher = vi.fn();
    await expect(listCloudChats("", fetcher)).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("surfaces a missing D1 binding without discarding local data", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(
      { error: "Le stockage des conversations BERSA n'est pas encore configuré." },
      { status: 503 },
    ));
    let caught: unknown;
    try { await listCloudChats("token", fetcher); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(BersaChatSyncError);
    expect(caught).toMatchObject({ status: 503 });
  });
});
