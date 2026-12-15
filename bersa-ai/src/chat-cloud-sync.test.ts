import { describe, expect, it, vi } from "vitest";
import {
  BersaChatSyncError,
  createCloudChat,
  listCloudChats,
  listCloudTrash,
  restoreCloudChat,
  permanentlyDeleteCloudChat,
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

  it("synchronizes interrupted response state without losing the partial text", async () => {
    const interruptedChat: Chat = {
      ...chat,
      messages: [{ id: "a1", role: "assistant", content: "Texte partiel.", interrupted: true }],
    };
    const fetcher = vi.fn().mockResolvedValue(Response.json({ conversation: { revision: 2 } }));
    await updateCloudChat(interruptedChat, 1, "token", fetcher);
    const body = JSON.parse(String((fetcher.mock.calls[0]?.[1] as RequestInit).body));
    expect(body.payload.messages[0]).toMatchObject({ content: "Texte partiel.", interrupted: true });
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

  it("follows every cloud page and collects revisions for older conversations", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({
        items: [{
          id: "chat-new",
          title: "Récent",
          revision: 2,
          updatedAt: "2026-12-15T12:00:00.000Z",
          payload: { updatedAt: 1_797_340_000_000, messages: [] },
        }],
        nextCursor: { updatedAt: "2026-12-15T12:00:00.000Z", id: "chat-new" },
      }))
      .mockResolvedValueOnce(Response.json({
        items: [{
          id: "chat-old",
          title: "Ancien",
          revision: 7,
          updatedAt: "2026-12-14T12:00:00.000Z",
          payload: { updatedAt: 1_797_250_000_000, messages: [] },
        }],
        nextCursor: null,
      }));
    const result = await listCloudChats("token", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const secondUrl = String(fetcher.mock.calls[1]?.[0]);
    expect(secondUrl).toContain("cursor=");
    expect(result.chats.map((item) => item.id)).toEqual(["chat-new", "chat-old"]);
    expect(result.revisions).toEqual({ "chat-new": 2, "chat-old": 7 });
    expect(result.nextCursor).toBeNull();
  });

  it("rejects a repeated pagination cursor instead of silently returning partial history", async () => {
    const repeated = { updatedAt: "2026-12-15T12:00:00.000Z", id: "chat-1" };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [], nextCursor: repeated }))
      .mockResolvedValueOnce(Response.json({ items: [], nextCursor: repeated }));
    await expect(listCloudChats("token", fetcher)).rejects.toMatchObject({ status: 502 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("returns deleted conversation IDs without restoring their payloads", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      items: [{
        id: "deleted-chat",
        title: "Deleted",
        revision: 1,
        updatedAt: "2026-12-15T12:00:00.000Z",
        deletedAt: "2026-12-15T12:00:00.000Z",
        payload: { updatedAt: 1_797_340_000_000, messages: [] },
      }],
      nextCursor: null,
    }));
    const result = await listCloudChats("token", fetcher);
    expect(result.chats).toEqual([]);
    expect(result.deletedIds).toEqual(["deleted-chat"]);
  });


  it("loads every page of the account trash without duplicates", async () => {
    const first = {
      id: "trashed-1", title: "À récupérer", revision: 4,
      updatedAt: "2026-12-15T12:00:00.000Z", deletedAt: "2026-12-15T12:10:00.000Z",
      payload: { updatedAt: 1_797_340_000_000, messages: [{ id: "m1", role: "user", content: "Important" }] },
    };
    const second = {
      id: "trashed-2", title: "Deuxième page", revision: 2,
      updatedAt: "2026-12-14T12:00:00.000Z", deletedAt: "2026-12-14T12:10:00.000Z",
      payload: { updatedAt: 1_797_250_000_000, messages: [{ id: "m2", role: "assistant", content: "À retrouver" }] },
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [first], nextCursor: { updatedAt: first.updatedAt, id: first.id } }))
      .mockResolvedValueOnce(Response.json({ items: [second], nextCursor: null }));
    const result = await listCloudTrash("token", fetcher);
    expect(result.map((chat) => chat.id)).toEqual(["trashed-1", "trashed-2"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1]?.[0])).toContain("cursor=");
  });

  it("restores a conversation through the explicit restore endpoint", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({
      restored: true,
      conversation: {
        id: "trashed-1", title: "Récupérée", revision: 5,
        updatedAt: "2026-12-15T12:15:00.000Z", deletedAt: null,
        payload: { updatedAt: 1_797_341_000_000, messages: [{ id: "m1", role: "user", content: "Important" }] },
      },
    }));
    const result = await restoreCloudChat("trashed-1", "token", fetcher);
    expect(result.id).toBe("trashed-1");
    expect(new Headers((fetcher.mock.calls[0]?.[1] as RequestInit).headers).get("authorization")).toBe("Bearer token");
    expect((fetcher.mock.calls[0]?.[1] as RequestInit).method).toBe("POST");
  });

  it("uses a separate endpoint for irreversible deletion", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ deleted: true, permanent: true }));
    await permanentlyDeleteCloudChat("trashed-1", "token", fetcher);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/conversations/trashed-1/permanent");
    expect((fetcher.mock.calls[0]?.[1] as RequestInit).method).toBe("DELETE");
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
