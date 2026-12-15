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
    remoteRows.push(...page);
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

  return remoteRows.length + toCloud.length;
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
