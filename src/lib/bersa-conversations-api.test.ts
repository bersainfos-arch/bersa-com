import { describe, expect, it, vi } from "vitest";
import { handleBersaConversations } from "./bersa-conversations-api";

const authEnv = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

type RestHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function apiFetcher(rest: RestHandler = () => Response.json([]), userId = "verified-user-1") {
  const calls: Array<{ url: URL; init?: RequestInit }> = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, ...(init ? { init } : {}) });
    if (url.pathname === "/auth/v1/user") return Response.json({ id: userId });
    return rest(url, init);
  });
  return { fetcher, calls };
}

const row = {
  id: "chat-1",
  user_id: "verified-user-1",
  title: "Mon échange",
  payload: { messages: [{ id: "m1", role: "user", content: "Bonjour" }] },
  revision: 1,
  created_at: "2026-12-15T10:00:00.000Z",
  updated_at: "2026-12-15T10:00:00.000Z",
  deleted_at: null,
};

describe("BERSA Supabase conversation API", () => {
  it("rejects a missing session before accessing Supabase", async () => {
    const { fetcher } = apiFetcher();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations"),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses Supabase storage without requiring a Cloudflare D1 binding", async () => {
    const { fetcher, calls } = apiFetcher(() => Response.json([]));
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url.pathname).toBe("/rest/v1/bersa_ai_conversations");
    expect(calls[1]?.init?.headers).toBeDefined();
  });

  it("rejects cross-origin requests before authentication", async () => {
    const { fetcher } = apiFetcher();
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
    const { fetcher, calls } = apiFetcher();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ title: "Titre", payload: [] }),
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, PUT, DELETE");
    expect(calls).toHaveLength(1);
  });

  it("rejects PUT on the collection path", async () => {
    const { fetcher, calls } = apiFetcher();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "PUT",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: 1, title: "Titre", payload: [] }),
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
    expect(calls).toHaveLength(1);
  });

  it("records an authenticated soft-delete tombstone in Supabase", async () => {
    const { fetcher, calls } = apiFetcher((url, init) => {
      if (init?.method === "GET") return Response.json([row]);
      if (init?.method === "PATCH") return Response.json([{ ...row, revision: 2, deleted_at: "2026-12-15T12:00:00.000Z" }]);
      return Response.json([]);
    });
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1", {
        method: "DELETE",
        headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    const patch = calls.find((call) => call.init?.method === "PATCH");
    expect(patch?.url.searchParams.get("user_id")).toBe("eq.verified-user-1");
    expect(patch?.url.searchParams.get("id")).toBe("eq.chat-1");
    expect(patch?.url.searchParams.get("revision")).toBe("eq.1");
  });

  it("lists only the authenticated owner's recoverable trash", async () => {
    const { fetcher, calls } = apiFetcher(() => Response.json([]));
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/trash?limit=25", {
        headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(200);
    const list = calls[1]?.url;
    expect(list?.searchParams.get("user_id")).toBe("eq.verified-user-1");
    expect(list?.searchParams.get("deleted_at")).toBe("not.is.null");
    expect(list?.searchParams.get("limit")).toBe("25");
  });

  it("restores a deleted conversation only through its authenticated owner-scoped action", async () => {
    const deleted = { ...row, deleted_at: "2026-12-15T12:00:00.000Z" };
    const { fetcher, calls } = apiFetcher((url, init) => {
      if (init?.method === "GET") return Response.json([deleted]);
      if (init?.method === "PATCH") return Response.json([{ ...row, revision: 3 }]);
      return Response.json([]);
    });
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1/restore", {
        method: "POST", headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(200);
    expect((await response.json()).restored).toBe(true);
    const patch = calls.find((call) => call.init?.method === "PATCH");
    expect(patch?.url.searchParams.get("deleted_at")).toBe("not.is.null");
  });

  it("restricts irreversible deletion to tombstoned rows and explicit DELETE", async () => {
    const { fetcher, calls } = apiFetcher(() => Response.json([{ id: "chat-1" }]));
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations/chat-1/permanent", {
        method: "DELETE", headers: { authorization: "Bearer valid-token" },
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, permanent: true });
    expect(calls[1]?.init?.method).toBe("DELETE");
    expect(calls[1]?.url.searchParams.get("deleted_at")).toBe("not.is.null");
  });

  it("rejects client-supplied owner identity", async () => {
    const { fetcher, calls } = apiFetcher();
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ id: "chat-1", ownerId: "attacker", payload: [] }),
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it("uses only the verified Auth user ID when creating a conversation", async () => {
    const { fetcher, calls } = apiFetcher((url, init) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Response.json([{ ...row, id: body["id"], title: body["title"], payload: body["payload"], user_id: "verified-user-1" }], { status: 201 });
      }
      return Response.json([]);
    });
    const response = await handleBersaConversations(
      new Request("https://bersa.test/api/bersa-ai/conversations", {
        method: "POST",
        headers: { authorization: "Bearer valid-token", "content-type": "application/json" },
        body: JSON.stringify({ id: "chat-1", title: "Mon échange", payload: [{ role: "user", content: "Bonjour" }] }),
      }),
      authEnv,
      fetcher,
    );
    expect(response.status).toBe(201);
    const body = JSON.parse(String(calls[1]?.init?.body)) as Record<string, unknown>;
    expect(body["user_id"]).toBe("verified-user-1");
    expect(body["user_id"]).not.toBe("attacker");
  });
});
