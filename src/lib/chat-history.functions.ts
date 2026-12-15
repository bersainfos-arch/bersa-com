import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  researching?: boolean;
  researchProviders?: string[];
};

type StoredChat = {
  id: string;
  title: string;
  updatedAt: number;
  messages: StoredMessage[];
};

const MAX_CHATS = 30;
const MAX_MESSAGES_PER_CHAT = 120;
const MAX_CHAT_BYTES = 256 * 1024;

function validateChat(input: unknown): StoredChat {
  if (!input || typeof input !== "object") throw new Error("Conversation invalide.");
  const value = input as Record<string, unknown>;
  if (typeof value.id !== "string" || !value.id.trim() || value.id.length > 128) throw new Error("Identifiant de conversation invalide.");
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 180) throw new Error("Titre de conversation invalide.");
  if (!Array.isArray(value.messages) || value.messages.length > MAX_MESSAGES_PER_CHAT) throw new Error("Nombre de messages non autorisé.");
  const messages = value.messages.map((entry): StoredMessage => {
    if (!entry || typeof entry !== "object") throw new Error("Message invalide.");
    const message = entry as Record<string, unknown>;
    if (typeof message.id !== "string" || !message.id.trim() || message.id.length > 128) throw new Error("Identifiant de message invalide.");
    if (message.role !== "user" && message.role !== "assistant") throw new Error("Rôle de message invalide.");
    if (typeof message.content !== "string" || !message.content.trim() || message.content.length > 16000) throw new Error("Contenu de message invalide.");
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
      ...(Array.isArray(message.researchProviders)
        ? { researchProviders: message.researchProviders.filter((item): item is string => typeof item === "string").slice(0, 30) }
        : {}),
    };
  });
  const chat: StoredChat = {
    id: value.id,
    title: value.title,
    updatedAt: typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt) ? value.updatedAt : Date.now(),
    messages,
  };
  if (new TextEncoder().encode(JSON.stringify(chat)).byteLength > MAX_CHAT_BYTES) throw new Error("Cette conversation dépasse la taille autorisée.");
  return chat;
}

/** List only rows visible to the authenticated user; RLS is the database boundary. */
export const listCloudChatHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }: { context: { supabase: unknown; userId: string } }) => {
    const db = context.supabase as any;
    const { data, error } = await db
      .from("user_ai_conversations")
      .select("id,title,messages,revision,created_at,updated_at")
      .eq("user_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(MAX_CHATS);
    if (error) throw new Error("L'historique distant est momentanément indisponible.");
    return (Array.isArray(data) ? data : [])
      .filter((row: any) => row && typeof row.id === "string" && Array.isArray(row.messages))
      .map((row: any) => ({
        id: row.id,
        title: row.title,
        messages: row.messages,
        revision: row.revision,
        updatedAt: Date.parse(row.updated_at) || Date.now(),
      }));
  });

/** Optimistic revision check prevents a stale device from silently overwriting a newer copy. */
export const saveCloudChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { chat: unknown; expectedRevision?: number | null }) => {
    const chat = validateChat(input?.chat);
    const expectedRevision = input?.expectedRevision;
    if (expectedRevision !== undefined && expectedRevision !== null &&
      (!Number.isInteger(expectedRevision) || expectedRevision < 1)) {
      throw new Error("Révision de conversation invalide.");
    }
    return { chat, expectedRevision: expectedRevision ?? null };
  })
  .handler(async ({ data, context }: { data: { chat: StoredChat; expectedRevision: number | null }; context: { supabase: unknown; userId: string } }) => {
    const db = context.supabase as any;
    const { data: current, error: readError } = await db
      .from("user_ai_conversations")
      .select("revision")
      .eq("user_id", context.userId)
      .eq("id", data.chat.id)
      .maybeSingle();
    if (readError) throw new Error("Impossible de vérifier la version de cette conversation.");
    if (!current) {
      if (data.expectedRevision !== null) throw new Error("Cette conversation a changé sur un autre appareil. Rechargez l'historique avant de réessayer.");
      const { data: inserted, error } = await db
        .from("user_ai_conversations")
        .insert({
          user_id: context.userId,
          id: data.chat.id,
          title: data.chat.title,
          messages: data.chat.messages,
          revision: 1,
          updated_at: new Date(data.chat.updatedAt).toISOString(),
        })
        .select("revision")
        .maybeSingle();
      if (error || !inserted) throw new Error("Impossible d'enregistrer cette conversation. Votre historique local est conservé.");
      return { revision: inserted.revision as number };
    }
    if (data.expectedRevision === null || current.revision !== data.expectedRevision) {
      throw new Error("Cette conversation a changé sur un autre appareil. Rechargez l'historique avant de réessayer.");
    }
    const { data: updated, error } = await db
      .from("user_ai_conversations")
      .update({
        title: data.chat.title,
        messages: data.chat.messages,
        revision: current.revision + 1,
        updated_at: new Date(data.chat.updatedAt).toISOString(),
      })
      .eq("user_id", context.userId)
      .eq("id", data.chat.id)
      .eq("revision", data.expectedRevision)
      .select("revision")
      .maybeSingle();
    if (error || !updated) throw new Error("Conflit de synchronisation : rechargez l'historique avant de réessayer.");
    return { revision: updated.revision as number };
  });

export const deleteCloudChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { chatId: string }) => {
    if (typeof input?.chatId !== "string" || !input.chatId.trim() || input.chatId.length > 128) {
      throw new Error("Identifiant de conversation invalide.");
    }
    return { chatId: input.chatId };
  })
  .handler(async ({ data, context }: { data: { chatId: string }; context: { supabase: unknown; userId: string } }) => {
    const db = context.supabase as any;
    const { error } = await db
      .from("user_ai_conversations")
      .delete()
      .eq("user_id", context.userId)
      .eq("id", data.chatId);
    if (error) throw new Error("Impossible de supprimer cette conversation distante.");
    return { deleted: true };
  });
