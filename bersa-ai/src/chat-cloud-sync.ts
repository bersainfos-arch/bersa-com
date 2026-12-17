import type { Chat, ChatMessage, ChatResearchSource } from "./chat-history";

type CloudConversation = {
  id: string;
  title: string;
  payload: unknown;
  revision: number;
  updatedAt: string;
  deletedAt?: string | null;
};

type CloudListResponse = {
  items?: CloudConversation[];
  nextCursor?: { updatedAt: string; id: string } | null;
};

export class BersaChatSyncError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "BersaChatSyncError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanResearchSources(value: unknown): ChatResearchSource[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ChatResearchSource => {
    if (!isRecord(item)
      || typeof item["title"] !== "string"
      || typeof item["url"] !== "string"
      || typeof item["excerpt"] !== "string"
      || typeof item["provider"] !== "string") return false;
    try {
      const url = new URL(item["url"]);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
    } catch { return false; }
    return (item["publishedAt"] === undefined || typeof item["publishedAt"] === "string")
      && (item["updatedAt"] === undefined || typeof item["updatedAt"] === "string")
      && (item["contentFetched"] === undefined || typeof item["contentFetched"] === "boolean");
  }).slice(0, 12);
}

function cleanMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ChatMessage =>
    isRecord(item) &&
    typeof item["id"] === "string" &&
    (item["role"] === "user" || item["role"] === "assistant") &&
    typeof item["content"] === "string",
  ).map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
    ...(typeof message.interrupted === "boolean" ? { interrupted: message.interrupted } : {}),
    ...(typeof message.imagePath === "string" ? { imagePath: message.imagePath.slice(0, 512) } : {}),
    ...(Array.isArray(message.researchProviders)
      ? { researchProviders: message.researchProviders.filter((provider): provider is string => typeof provider === "string").slice(0, 30) }
      : {}),
    ...(Array.isArray(message.researchSources)
      ? { researchSources: cleanResearchSources(message.researchSources) }
      : {}),
  }));
}

function toLocalChat(item: CloudConversation): Chat | null {
  if (!isRecord(item.payload)) return null;
  const messages = cleanMessages(item.payload["messages"]);
  const updatedAt = typeof item.payload["updatedAt"] === "number" && Number.isFinite(item.payload["updatedAt"])
    ? item.payload["updatedAt"]
    : Date.parse(item.updatedAt);
  if (!Number.isFinite(updatedAt)) return null;
  return { id: item["id"], title: item.title, updatedAt, messages };
}

async function callApi<T>(
  path: string,
  accessToken: string,
  init: RequestInit,
  fetcher: typeof fetch,
): Promise<T> {
  if (!accessToken.trim()) throw new BersaChatSyncError("Session utilisateur absente.", 401);
  const headers = new Headers(init.headers);
  headers.set("authorization", "Bearer " + accessToken);
  headers.set("accept", "application/json");
  if (init.body !== undefined) headers.set("content-type", "application/json");
  let response: Response;
  try {
    response = await fetcher(path, { ...init, headers, credentials: "same-origin" });
  } catch {
    throw new BersaChatSyncError("Synchronisation des conversations indisponible.", 0);
  }
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const message = isRecord(body) && typeof body["error"] === "string"
      ? body["error"]
      : "Synchronisation des conversations indisponible.";
    throw new BersaChatSyncError(message, response.status);
  }
  return body as T;
}

function toPayload(chat: Chat) {
  return {
    updatedAt: chat.updatedAt,
    messages: chat.messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
      ...(typeof message.interrupted === "boolean" ? { interrupted: message.interrupted } : {}),
      ...(message.imagePath ? { imagePath: message.imagePath.slice(0, 512) } : {}),
      ...(message.researchProviders ? { researchProviders: message.researchProviders } : {}),
      ...(message.researchSources ? { researchSources: cleanResearchSources(message.researchSources) } : {}),
    })),
  };
}

/** Cloud adapter only. Callers must keep local history as the source of recovery. */
export async function listCloudChats(
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<{ chats: Chat[]; revisions: Record<string, number>; deletedIds: string[]; nextCursor: CloudListResponse["nextCursor"] }> {
  const allItems: CloudConversation[] = [];
  const seenCursors = new Set<string>();
  let cursor: CloudListResponse["nextCursor"] = null;
  let pageCount = 0;

  do {
    pageCount += 1;
    if (pageCount > 1000) {
      throw new BersaChatSyncError("La pagination du stockage BERSA dépasse la limite de sécurité.", 502);
    }
    const query = new URLSearchParams({ limit: "50" });
    if (cursor) query.set("cursor", JSON.stringify(cursor));
    const result = await callApi<CloudListResponse>(
      "/api/bersa-ai/conversations?" + query.toString(),
      accessToken,
      { method: "GET" },
      fetcher,
    );
    if (!Array.isArray(result.items)) {
      throw new BersaChatSyncError("Réponse de pagination BERSA invalide.", 502);
    }
    allItems.push(...result.items);
    const next = result.nextCursor ?? null;
    if (next !== null) {
      if (!isRecord(next) || typeof next.updatedAt !== "string" || typeof next.id !== "string" ||
          !next.updatedAt.trim() || !next.id.trim()) {
        throw new BersaChatSyncError("Curseur de pagination BERSA invalide.", 502);
      }
      const cursorKey = next.updatedAt + "\\n" + next.id;
      if (seenCursors.has(cursorKey)) {
        throw new BersaChatSyncError("La pagination BERSA a retourné un curseur répétitif.", 502);
      }
      seenCursors.add(cursorKey);
    }
    cursor = next;
  } while (cursor);

  const uniqueItems = [...new Map(allItems.map((item) => [item["id"], item])).values()];
  const deletedIds = uniqueItems
    .filter((item) => typeof item.deletedAt === "string" && item.deletedAt.length > 0)
    .map((item) => item["id"]);
  const activeItems = uniqueItems.filter((item) => !deletedIds.includes(item["id"]));
  return {
    chats: activeItems
      .map(toLocalChat)
      .filter((chat): chat is Chat => chat !== null),
    deletedIds,
    revisions: Object.fromEntries(activeItems
      .filter((item) => typeof item["id"] === "string" && Number.isSafeInteger(item.revision) && item.revision > 0)
      .map((item) => [item["id"], item.revision])),
    nextCursor: null,
  };
}

export async function createCloudChat(
  chat: Chat,
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<{ revision: number }> {
  const result = await callApi<{ conversation?: { revision?: number } }>(
    "/api/bersa-ai/conversations",
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ id: chat.id, title: chat.title, payload: toPayload(chat) }),
    },
    fetcher,
  );
  const revision = result.conversation?.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision)) {
    throw new BersaChatSyncError("Réponse de synchronisation invalide.", 502);
  }
  return { revision };
}

export async function updateCloudChat(
  chat: Chat,
  expectedRevision: number,
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<{ revision: number }> {
  const result = await callApi<{ conversation?: { revision?: number } }>(
    "/api/bersa-ai/conversations/" + encodeURIComponent(chat.id),
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        expectedRevision,
        title: chat.title,
        payload: toPayload(chat),
      }),
    },
    fetcher,
  );
  const revision = result.conversation?.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision)) {
    throw new BersaChatSyncError("Réponse de synchronisation invalide.", 502);
  }
  return { revision };
}

export async function deleteCloudChat(
  chatId: string,
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  await callApi<{ deleted: boolean }>(
    "/api/bersa-ai/conversations/" + encodeURIComponent(chatId),
    accessToken,
    { method: "DELETE" },
    fetcher,
  );
}

/** Lists only soft-deleted conversations for the authenticated account. */
export async function listCloudTrash(accessToken: string, fetcher: typeof fetch = fetch): Promise<Chat[]> {
  const allItems: CloudConversation[] = [];
  const seenCursors = new Set<string>();
  let cursor: CloudListResponse["nextCursor"] = null;
  let pageCount = 0;
  do {
    if (++pageCount > 1000) throw new BersaChatSyncError("La corbeille BERSA dépasse la limite de pagination.", 502);
    const query = new URLSearchParams({ limit: "50" });
    if (cursor) query.set("cursor", JSON.stringify(cursor));
    const result = await callApi<CloudListResponse>(
      "/api/bersa-ai/conversations/trash?" + query.toString(),
      accessToken,
      { method: "GET" },
      fetcher,
    );
    if (!Array.isArray(result.items)) throw new BersaChatSyncError("Corbeille BERSA invalide.", 502);
    allItems.push(...result.items);
    const next = result.nextCursor ?? null;
    if (next !== null) {
      if (!isRecord(next) || typeof next.updatedAt !== "string" || typeof next.id !== "string" ||
          !next.updatedAt.trim() || !next.id.trim()) {
        throw new BersaChatSyncError("Curseur de corbeille BERSA invalide.", 502);
      }
      const key = next.updatedAt + ":" + next.id;
      if (seenCursors.has(key)) throw new BersaChatSyncError("Pagination répétée dans la corbeille BERSA.", 502);
      seenCursors.add(key);
    }
    cursor = next;
  } while (cursor);
  const unique = [...new Map(allItems.map((item) => [item["id"], item])).values()];
  return unique
    .filter((item) => typeof item.deletedAt === "string" && item.deletedAt)
    .map(toLocalChat)
    .filter((chat): chat is Chat => chat !== null);
}

/** Restore a tombstoned conversation without changing its identity or messages. */
export async function restoreCloudChat(chatId: string, accessToken: string, fetcher: typeof fetch = fetch): Promise<Chat> {
  const result = await callApi<{ conversation?: CloudConversation }>("/api/bersa-ai/conversations/" + encodeURIComponent(chatId) + "/restore", accessToken, { method: "POST" }, fetcher);
  if (!result.conversation) throw new BersaChatSyncError("Réponse de restauration invalide.", 502);
  const chat = toLocalChat(result.conversation);
  if (!chat) throw new BersaChatSyncError("Conversation restaurée invalide.", 502);
  return chat;
}

/** Permanent deletion is deliberately a separate, explicit operation. */
export async function permanentlyDeleteCloudChat(chatId: string, accessToken: string, fetcher: typeof fetch = fetch): Promise<void> {
  await callApi<{ deleted: boolean; permanent: boolean }>("/api/bersa-ai/conversations/" + encodeURIComponent(chatId) + "/permanent", accessToken, { method: "DELETE" }, fetcher);
}
