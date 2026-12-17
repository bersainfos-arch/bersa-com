import { supabase } from "../../src/integrations/supabase/client";
import { deleteKnowledge, listKnowledge, upsertLocalKnowledgeItem, type KnowledgeItem } from "./local-knowledge";

type CloudMemoryRow = {
  id: string;
  user_id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

function toLocalMemory(row: CloudMemoryRow): KnowledgeItem {
  return {
    id: row.id,
    owner: row.user_id,
    kind: "memory",
    title: row.title,
    content: row.content.slice(0, 180000),
    mimeType: "text/plain",
    createdAt: Date.parse(row.created_at) || Date.now(),
    updatedAt: Date.parse(row.updated_at) || Date.now(),
  };
}

type CloudKnowledgeRow = CloudMemoryRow & {
  kind: "document" | "source";
  mime_type: string;
};

function toLocalKnowledge(row: CloudKnowledgeRow): KnowledgeItem {
  return {
    id: row.id,
    owner: row.user_id,
    kind: row.kind,
    title: row.title,
    content: row.content.slice(0, 180000),
    mimeType: row.mime_type,
    createdAt: Date.parse(row.created_at) || Date.now(),
    updatedAt: Date.parse(row.updated_at) || Date.now(),
  };
}

async function syncUserKnowledgeItems(userId: string): Promise<number> {
  const client = supabase as any;
  const remoteRows: CloudKnowledgeRow[] = [];
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await client
      .from("user_ai_knowledge")
      .select("id,user_id,kind,title,content,mime_type,created_at,updated_at,deleted_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .range(offset, offset + 199);
    if (error) throw new Error("La synchronisation des documents personnels n'est pas encore disponible. Vos fichiers locaux sont conservés.");
    const page = (Array.isArray(data) ? data : []) as CloudKnowledgeRow[];
    const ownedRows = page.filter((row) =>
      row && row.user_id === userId &&
      (row.kind === "document" || row.kind === "source") &&
      typeof row.id === "string" && row.id.trim().length > 0 &&
      typeof row.title === "string" && row.title.trim().length > 0 &&
      typeof row.content === "string" && row.content.length <= 180000 &&
      typeof row.mime_type === "string" &&
      typeof row.created_at === "string" && Number.isFinite(Date.parse(row.created_at)) &&
      typeof row.updated_at === "string" && Number.isFinite(Date.parse(row.updated_at)) &&
      (row.deleted_at === null || (typeof row.deleted_at === "string" && Number.isFinite(Date.parse(row.deleted_at))))
    );
    remoteRows.push(...ownedRows);
    if (page.length < 200) break;
  }

  const localItems = (await listKnowledge(userId)).filter((item) => item.kind === "document" || item.kind === "source");
  const localById = new Map(localItems.map((item) => [item.id, item]));
  const remoteById = new Map(remoteRows.map((row) => [row.id, row]));
  const toCloud: KnowledgeItem[] = [];

  for (const row of remoteRows) {
    const local = localById.get(row.id);
    const remoteTime = Date.parse(row.updated_at) || 0;
    if (row.deleted_at) {
      const deletedAt = Date.parse(row.deleted_at) || remoteTime;
      if (local && deletedAt >= local.updatedAt) await deleteKnowledge(userId, row.id);
      continue;
    }
    if (!local || remoteTime > local.updatedAt) await upsertLocalKnowledgeItem(toLocalKnowledge(row));
  }

  for (const local of localItems) {
    const remote = remoteById.get(local.id);
    if (!remote || local.updatedAt > (Date.parse(remote.updated_at) || 0)) toCloud.push(local);
  }

  for (let offset = 0; offset < toCloud.length; offset += 4) {
    const batch = toCloud.slice(offset, offset + 4).map((item) => ({
      user_id: userId,
      id: item.id,
      kind: item.kind,
      title: item.title.slice(0, 180),
      content: item.content.slice(0, 180000),
      mime_type: item.mimeType.slice(0, 200),
      created_at: new Date(item.createdAt).toISOString(),
      updated_at: new Date(item.updatedAt).toISOString(),
      deleted_at: null,
    }));
    const { error: upsertError } = await client
      .from("user_ai_knowledge")
      .upsert(batch, { onConflict: "user_id,id" });
    if (upsertError) throw new Error("La synchronisation des documents personnels est momentanément indisponible. Vos fichiers locaux sont conservés.");
  }

  return remoteRows.length + toCloud.length;
}

/**
 * Merge local memories with the signed-in user's private cloud memories.
 * No service-role key is used: Supabase RLS enforces user_id = auth.uid().
 * Local data is never deleted by a failed or partial cloud sync.
 */
export async function syncUserMemories(userId: string): Promise<number> {
  if (!userId.trim() || userId === "guest") return 0;

  const client = supabase as any;
  const remoteRows: CloudMemoryRow[] = [];
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await client
      .from("user_ai_memories")
      .select("id,user_id,title,content,created_at,updated_at,deleted_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .range(offset, offset + 199);
    if (error) throw new Error("La synchronisation de la mémoire n'est pas encore disponible. Vos souvenirs locaux sont conservés.");
    const page = (Array.isArray(data) ? data : []) as CloudMemoryRow[];
    // Defense in depth: never import a row that does not belong to the requested
    // account, even if an upstream query or mock unexpectedly returns mixed data.
    const ownedRows = page.filter((row) =>
      row && row.user_id === userId &&
      typeof row.id === "string" && row.id.trim().length > 0 &&
      typeof row.title === "string" && row.title.trim().length > 0 &&
      typeof row.content === "string" && row.content.trim().length > 0 &&
      typeof row.created_at === "string" && Number.isFinite(Date.parse(row.created_at)) &&
      typeof row.updated_at === "string" && Number.isFinite(Date.parse(row.updated_at)) &&
      (row.deleted_at === null || (typeof row.deleted_at === "string" && Number.isFinite(Date.parse(row.deleted_at))))
    );
    remoteRows.push(...ownedRows);
    if (page.length < 200) break;
  }
  const localItems = (await listKnowledge(userId)).filter((item) => item.kind === "memory");
  const localById = new Map(localItems.map((item) => [item.id, item]));
  const remoteById = new Map(remoteRows.map((row) => [row.id, row]));
  const toCloud: KnowledgeItem[] = [];

  for (const row of remoteRows) {
    const local = localById.get(row.id);
    const remoteTime = Date.parse(row.updated_at) || 0;
    if (row.deleted_at) {
      const deletedAt = Date.parse(row.deleted_at) || remoteTime;
      if (local && deletedAt >= local.updatedAt) {
        await deleteKnowledge(userId, row.id);
      }
      continue;
    }
    if (!local || remoteTime > local.updatedAt) {
      await upsertLocalKnowledgeItem(toLocalMemory(row));
    }
  }

  for (const local of localItems) {
    const remote = remoteById.get(local.id);
    if (!remote || local.updatedAt > (Date.parse(remote.updated_at) || 0)) {
      toCloud.push(local);
    }
  }

  for (let offset = 0; offset < toCloud.length; offset += 50) {
    const batch = toCloud.slice(offset, offset + 50).map((item) => ({
      user_id: userId,
      id: item.id,
      title: item.title.slice(0, 180),
      content: item.content.slice(0, 180000),
      created_at: new Date(item.createdAt).toISOString(),
      updated_at: new Date(item.updatedAt).toISOString(),
      deleted_at: null,
    }));
    const { error: upsertError } = await client
      .from("user_ai_memories")
      .upsert(batch, { onConflict: "user_id,id" });
    if (upsertError) throw new Error("La synchronisation est momentanément indisponible. Vos souvenirs locaux sont conservés.");
  }

  const knowledgeCount = await syncUserKnowledgeItems(userId);
  return remoteRows.length + toCloud.length + knowledgeCount;
}

export async function deleteCloudMemory(userId: string, id: string): Promise<void> {
  if (!userId.trim() || userId === "guest") return;
  const client = supabase as any;
  const deletedAt = new Date().toISOString();
  const { error } = await client
    .from("user_ai_memories")
    .update({ deleted_at: deletedAt, updated_at: deletedAt })
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw new Error("Impossible de supprimer le souvenir synchronisé. Réessayez lorsque la connexion sera rétablie.");
}
export async function deleteCloudKnowledge(userId: string, id: string): Promise<void> {
  if (!userId.trim() || userId === "guest") return;
  const client = supabase as any;
  const deletedAt = new Date().toISOString();
  const { error } = await client
    .from("user_ai_knowledge")
    .update({ deleted_at: deletedAt, updated_at: deletedAt })
    .eq("user_id", userId)
    .eq("id", id);
  if (error) throw new Error("Impossible de supprimer le document synchronisé. Réessayez lorsque la connexion sera rétablie.");
}
