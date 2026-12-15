import { describe, expect, it, vi } from "vitest";
import { handleBersaConversations } from "./bersa-conversations-api";
import type { BersaD1Database, BersaD1Statement } from "./bersa-conversation-repository";

const authEnv = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

class Statement implements BersaD1Statement {
  values: unknown[] = [];
  constructor(
    readonly query: string,
    private readonly firstResult: unknown = null,
  ) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() { return this.firstResult as T | null; }
  async all<T>() { return { results: [] as T[] }; }
}

function databaseWith(result: unknown) {
  const statements: Statement[] = [];
  const database: BersaD1Database = {
    prepare(query) {
      const statement = new Statement(query, result);
      statements.push(statement);
      return statement;
    },
  };
  return { database, statements };
}

function authFetcher(userId = "verified-user-1") {
  return vi.fn().mockResolvedValue(Response.json({ id: userId }));
}

describe("BERSA authenticated conversation API", () => {
  it("rejects a missing session before accessing D1", async () => {
    const prepare = vi.fn();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations"),
      { ...authEnv, BERSA_CONVERSATIONS_DB: { prepare } },
    );
    expect(response.status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("fails closed when the D1 binding is not configured", async () => {
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      authFetcher(),
    );
    expect(response.status).toBe(503);
  });

  it("rejects cross-origin requests before authentication", async () => {
    const fetcher = vi.fn();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        headers: { origin: "https://attacker.test", authorization: "Bearer token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects POST on an individual conversation path", async () => {
    const { database } = databaseWith(null);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ title: "Titre", payload: [] }),
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher(),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, PUT, DELETE");
  });

  it("rejects PUT on the collection path", async () => {
    const { database } = databaseWith(null);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "PUT",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: 1, title: "Titre", payload: [] }),
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher(),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
  });

  it("records an authenticated soft-delete tombstone through DELETE", async () => {
    const row = {
      id: "chat-1",
      owner_id: "verified-user-1",
      title: "Mon échange",
      payload_json: JSON.stringify({ messages: [] }),
      revision: 1,
      created_at: "2026-12-15T10:00:00.000Z",
      updated_at: "2026-12-15T10:00:00.000Z",
      deleted_at: "2026-12-15T12:00:00.000Z",
    };
    const { database, statements } = databaseWith(row);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1", {
        method: "DELETE",
        headers: { authorization: "Bearer valid-token" },
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher("verified-user-1"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(statements[0]?.query).toContain("UPDATE bersa_conversations SET deleted_at");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });


  it("lists only the authenticated owner's recoverable trash", async () => {
    const { database, statements } = databaseWith(null);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/trash?limit=25", {
        headers: { authorization: "Bearer valid-token" },
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher("verified-user-1"),
    );
    expect(response.status).toBe(200);
    expect(statements[0]?.query).toContain("owner_id = ? AND deleted_at IS NOT NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", 25]);
  });

  it("restores a deleted conversation only through its authenticated owner-scoped action", async () => {
    const row = {
      id: "chat-1", owner_id: "verified-user-1", title: "Restaurée",
      payload_json: JSON.stringify({ messages: [] }), revision: 3,
      created_at: "2026-12-15T10:00:00.000Z", updated_at: "2026-12-15T12:00:00.000Z",
      deleted_at: null,
    };
    const { database, statements } = databaseWith(row);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1/restore", {
        method: "POST", headers: { authorization: "Bearer valid-token" },
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher("verified-user-1"),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).restored).toBe(true);
    expect(statements[0]?.query).toContain("deleted_at = NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });

  it("restricts irreversible deletion to tombstoned rows and explicit DELETE", async () => {
    const { database, statements } = databaseWith({ id: "chat-1" });
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1/permanent", {
        method: "DELETE", headers: { authorization: "Bearer valid-token" },
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher("verified-user-1"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, permanent: true });
    expect(statements[0]?.query).toContain("owner_id = ? AND id = ? AND deleted_at IS NOT NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });

  it("rejects client-supplied owner identity", async () => {
    const { database, statements } = databaseWith(null);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ id: "chat-1", ownerId: "attacker", payload: [] }),
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher(),
    );
    expect(response.status).toBe(400);
    expect(statements).toHaveLength(0);
  });

  it("uses only the verified Auth user ID when creating a conversation", async () => {
    const row = {
      id: "chat-1",
      owner_id: "verified-user-1",
      title: "Mon échange",
      payload_json: JSON.stringify([{ role: "user", content: "Bonjour" }]),
      revision: 1,
      created_at: "2026-12-15T10:00:00.000Z",
      updated_at: "2026-12-15T10:00:00.000Z",
    };
    const { database, statements } = databaseWith(row);
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ id: "chat-1", title: "Mon échange", payload: [{ role: "user", content: "Bonjour" }] }),
      }),
      { ...authEnv, BERSA_CONVERSATIONS_DB: database },
      authFetcher("verified-user-1"),
    );
    expect(response.status).toBe(201);
    expect(statements[0]?.values[1]).toBe("verified-user-1");
    expect(statements[0]?.values[1]).not.toBe("attacker");
  });
});
