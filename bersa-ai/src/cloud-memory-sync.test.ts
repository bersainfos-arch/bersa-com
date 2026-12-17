import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listKnowledge: vi.fn(),
  upsertLocalKnowledgeItem: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  updateOwnerFilter: vi.fn(),
  updateIdFilter: vi.fn(),
  deleteKnowledge: vi.fn(),
}));

vi.mock("../../src/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));

vi.mock("./local-knowledge", () => ({
  listKnowledge: mocks.listKnowledge,
  upsertLocalKnowledgeItem: mocks.upsertLocalKnowledgeItem,
  deleteKnowledge: mocks.deleteKnowledge,
}));

import { deleteCloudMemory, syncUserMemories } from "./cloud-memory-sync";

const localMemory = (id: string, updatedAt: number, content = "local") => ({
  id, owner: "user-1", kind: "memory" as const, title: id, content,
  mimeType: "text/plain", createdAt: updatedAt - 100, updatedAt,
});

const remoteMemory = (id: string, updatedAt: string, content = "cloud") => ({
  id, user_id: "user-1", title: id, content, deleted_at: null,
  created_at: Number.isFinite(Date.parse(updatedAt)) ? new Date(Date.parse(updatedAt) - 100).toISOString() : "2026-12-01T00:00:00.000Z",
  updated_at: updatedAt,
});

function configureQuery(data: unknown, error: unknown = null) {
  mocks.range.mockResolvedValue({ data, error });
  mocks.order.mockReturnValue({ range: mocks.range });
  mocks.eq.mockReturnValue({ order: mocks.order });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.updateIdFilter.mockResolvedValue({ error: null });
  mocks.updateOwnerFilter.mockReturnValue({ eq: mocks.updateIdFilter });
  mocks.update.mockReturnValue({ eq: mocks.updateOwnerFilter });
  mocks.from.mockReturnValue({
    select: mocks.select,
    upsert: mocks.upsert,
    update: mocks.update,
  });
}

describe("BERSA AI private cloud memory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listKnowledge.mockResolvedValue([]);
    mocks.upsertLocalKnowledgeItem.mockResolvedValue(undefined);
    mocks.deleteKnowledge.mockResolvedValue(undefined);
    configureQuery([]);
  });

  it("does not contact the cloud for a guest account", async () => {
    await expect(syncUserMemories("guest")).resolves.toBe(0);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("restores remote memories into the current user's local library", async () => {
    configureQuery([remoteMemory("remote-1", "2026-12-14T10:00:00.000Z", "remember this")]);
    await syncUserMemories("user-1");
    expect(mocks.from).toHaveBeenCalledWith("user_ai_memories");
    expect(mocks.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(mocks.upsertLocalKnowledgeItem).toHaveBeenCalledWith(expect.objectContaining({
      id: "remote-1", owner: "user-1", content: "remember this", kind: "memory",
    }));
  });

  it("never imports a cloud memory belonging to another account", async () => {
    configureQuery([{ ...remoteMemory("foreign-1", "2026-12-14T10:00:00.000Z"), user_id: "user-2" }]);
    await syncUserMemories("user-1");
    expect(mocks.upsertLocalKnowledgeItem).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("ignores malformed cloud memory rows without corrupting local data", async () => {
    configureQuery([{ ...remoteMemory("broken-1", "not-a-date"), content: "" }]);
    await syncUserMemories("user-1");
    expect(mocks.upsertLocalKnowledgeItem).not.toHaveBeenCalled();
  });

  it("uploads local memories that are newer than their cloud copies", async () => {
    mocks.listKnowledge.mockResolvedValue([localMemory("local-1", Date.parse("2026-12-15T10:00:00.000Z"), "new local")]);
    configureQuery([remoteMemory("local-1", "2026-12-14T10:00:00.000Z", "old cloud")]);
    await syncUserMemories("user-1");
    expect(mocks.upsert).toHaveBeenCalledWith([expect.objectContaining({
      user_id: "user-1", id: "local-1", content: "new local",
    })], { onConflict: "user_id,id" });
  });

  it("uploads local documents and research sources to the private Supabase knowledge table", async () => {
    mocks.listKnowledge.mockResolvedValue([
      { id: "doc-1", owner: "user-1", kind: "document", title: "Mémoire", content: "Texte du document", mimeType: "application/pdf", createdAt: 100, updatedAt: 200 },
      { id: "source-1", owner: "user-1", kind: "source", title: "Source", content: "{\"url\":\"https://example.org\"}", mimeType: "application/x-bersa-web-source+json", createdAt: 110, updatedAt: 210 },
    ]);
    configureQuery([]);
    await syncUserMemories("user-1");
    expect(mocks.from).toHaveBeenCalledWith("user_ai_knowledge");
    expect(mocks.upsert).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ user_id: "user-1", id: "doc-1", kind: "document", content: "Texte du document" }),
      expect.objectContaining({ user_id: "user-1", id: "source-1", kind: "source" }),
    ]), { onConflict: "user_id,id" });
  });

  it("propagates a newer cloud tombstone instead of resurrecting a deleted local memory", async () => {
    const deletedAt = "2026-12-15T10:00:00.000Z";
    mocks.listKnowledge.mockResolvedValue([localMemory("gone-1", Date.parse("2026-12-14T10:00:00.000Z"), "stale local")]);
    configureQuery([{ ...remoteMemory("gone-1", deletedAt), deleted_at: deletedAt }]);
    await syncUserMemories("user-1");
    expect(mocks.deleteKnowledge).toHaveBeenCalledWith("user-1", "gone-1");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("preserves local data and reports a clear error when the cloud table is unavailable", async () => {
    configureQuery(null, { message: "relation does not exist" });
    await expect(syncUserMemories("user-1")).rejects.toThrow("Vos souvenirs locaux sont conservés");
  });

  it("deletes only the requested memory belonging to the signed-in user", async () => {
    await deleteCloudMemory("user-1", "memory-7");
    expect(mocks.from).toHaveBeenCalledWith("user_ai_memories");
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ deleted_at: expect.any(String), updated_at: expect.any(String) }));
    expect(mocks.updateOwnerFilter).toHaveBeenCalledWith("user_id", "user-1");
    expect(mocks.updateIdFilter).toHaveBeenCalledWith("id", "memory-7");
  });
});
