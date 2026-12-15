import { describe, expect, it } from "vitest";
import {
  createBersaConversationRepository,
  type BersaD1Database,
  type BersaD1Statement,
} from "./bersa-conversation-repository";

class FakeStatement implements BersaD1Statement {
  values: unknown[] = [];
  constructor(
    readonly query: string,
    private readonly result: { first?: unknown; rows?: unknown[] },
  ) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() { return (this.result.first ?? null) as T | null; }
  async all<T>() { return { results: (this.result.rows ?? []) as T[] }; }
}

function fakeDatabase(result: { first?: unknown; rows?: unknown[] } = {}) {
  const statements: FakeStatement[] = [];
  const database: BersaD1Database = {
    prepare(query: string) {
      const statement = new FakeStatement(query, result);
      statements.push(statement);
      return statement;
    },
  };
  return { database, statements };
}

const row = {
  id: "chat-1",
  owner_id: "verified-user-1",
  title: "Mon échange",
  payload_json: JSON.stringify([{ role: "user", content: "Bonjour" }]),
  revision: 1,
  created_at: "2026-12-15T10:00:00.000Z",
  updated_at: "2026-12-15T10:00:00.000Z",
};

describe("BERSA D1 conversation repository", () => {
  it("scopes reads to the authenticated owner and conversation ID", async () => {
    const { database, statements } = fakeDatabase({ first: row });
    const repository = createBersaConversationRepository(database);
    const result = await repository.get("verified-user-1", "chat-1");
    expect(result?.payload).toEqual([{ role: "user", content: "Bonjour" }]);
    expect(statements[0]?.query).toContain("WHERE owner_id = ? AND id = ?");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });

  it("takes the owner from its trusted argument when creating a conversation", async () => {
    const { database, statements } = fakeDatabase({ first: row });
    const repository = createBersaConversationRepository(database);
    await repository.create("verified-user-1", {
      id: "chat-1",
      title: "Mon échange",
      payload: [{ role: "user", content: "Bonjour" }],
    });
    expect(statements[0]?.query).toContain("ON CONFLICT(owner_id, id) DO NOTHING");
    expect(statements[0]?.values).toEqual([
      "chat-1",
      "verified-user-1",
      "Mon échange",
      JSON.stringify([{ role: "user", content: "Bonjour" }]),
    ]);
  });

  it("uses owner, ID and expected revision for optimistic updates", async () => {
    const updated = { ...row, revision: 2, title: "Modifié" };
    const { database, statements } = fakeDatabase({ first: updated });
    const repository = createBersaConversationRepository(database);
    const result = await repository.update("verified-user-1", {
      id: "chat-1",
      expectedRevision: 1,
      title: "Modifié",
      payload: [{ role: "assistant", content: "Réponse" }],
    });
    expect(result.revision).toBe(2);
    expect(statements[0]?.query).toContain("WHERE owner_id = ? AND id = ? AND revision = ?");
    expect(statements[0]?.values.slice(2)).toEqual(["verified-user-1", "chat-1", 1]);
  });

  it("records an owner-scoped soft-delete tombstone instead of erasing the conversation", async () => {
    const { database, statements } = fakeDatabase({ first: { id: "chat-1" } });
    const repository = createBersaConversationRepository(database);
    await expect(repository.delete("verified-user-2", "chat-1")).resolves.toBe(true);
    expect(statements[0]?.query).toContain("UPDATE bersa_conversations SET deleted_at");
    expect(statements[0]?.query).toContain("WHERE owner_id = ? AND id = ?");
    expect(statements[0]?.query).toContain("RETURNING id");
    expect(statements[0]?.query).toContain("revision = CASE WHEN deleted_at IS NULL THEN revision + 1 ELSE revision END");
    expect(statements[0]?.values).toEqual(["verified-user-2", "chat-1"]);
  });


  it("lists only deleted conversations within the authenticated owner's trash", async () => {
    const deletedRow = { ...row, deleted_at: "2026-12-15T11:00:00.000Z" };
    const { database, statements } = fakeDatabase({ rows: [deletedRow] });
    const repository = createBersaConversationRepository(database);
    const result = await repository.listDeleted("verified-user-1", { limit: 50 });
    expect(result.items[0]?.deletedAt).toBe(deletedRow.deleted_at);
    expect(statements[0]?.query).toContain("owner_id = ? AND deleted_at IS NOT NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", 50]);
  });

  it("restores only a deleted conversation and advances its revision", async () => {
    const restoredRow = { ...row, revision: 3, deleted_at: null };
    const { database, statements } = fakeDatabase({ first: restoredRow });
    const repository = createBersaConversationRepository(database);
    const result = await repository.restore("verified-user-1", "chat-1");
    expect(result.revision).toBe(3);
    expect(statements[0]?.query).toContain("deleted_at = NULL");
    expect(statements[0]?.query).toContain("revision = revision + 1");
    expect(statements[0]?.query).toContain("WHERE owner_id = ? AND id = ? AND deleted_at IS NOT NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });

  it("permits permanent deletion only for a conversation already in the owner's trash", async () => {
    const { database, statements } = fakeDatabase({ first: { id: "chat-1" } });
    const repository = createBersaConversationRepository(database);
    await expect(repository.permanentlyDelete("verified-user-1", "chat-1")).resolves.toBe(true);
    expect(statements[0]?.query).toContain("DELETE FROM bersa_conversations");
    expect(statements[0]?.query).toContain("owner_id = ? AND id = ? AND deleted_at IS NOT NULL");
    expect(statements[0]?.values).toEqual(["verified-user-1", "chat-1"]);
  });

  it("bounds page size and applies an owner-scoped keyset cursor", async () => {
    const { database, statements } = fakeDatabase({ rows: [] });
    const repository = createBersaConversationRepository(database);
    await repository.list("verified-user-1", {
      limit: 500,
      cursor: { updatedAt: "2026-12-15T10:00:00.000Z", id: "chat-9" },
    });
    expect(statements[0]?.query).toContain("WHERE owner_id = ?");
    expect(statements[0]?.query).toContain("updated_at < ?");
    expect(statements[0]?.values.at(-1)).toBe(50);
  });

  it("rejects oversized payloads before issuing a database statement", async () => {
    const { database, statements } = fakeDatabase();
    const repository = createBersaConversationRepository(database);
    await expect(repository.create("verified-user-1", {
      id: "chat-large",
      payload: { text: "x".repeat(262_145) },
    })).rejects.toThrow("taille maximale");
    expect(statements).toHaveLength(0);
  });

  it("rejects invalid revision numbers before issuing an update", async () => {
    const { database, statements } = fakeDatabase();
    const repository = createBersaConversationRepository(database);
    await expect(repository.update("verified-user-1", {
      id: "chat-1",
      expectedRevision: 0,
      title: "Titre",
      payload: [],
    })).rejects.toThrow("Révision");
    expect(statements).toHaveLength(0);
  });
});
