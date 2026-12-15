export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  researching?: boolean;
  researchProviders?: string[];
  imageUrl?: string;
};

export type Chat = {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
};

const HISTORY_VERSION = 1;
const MAX_CHATS = 30;

/** Prevent an older async generation from releasing a newer request's UI lock. */
export function isCurrentChatRequest(
  activeRequest: AbortController | null,
  request: AbortController,
): boolean {
  return activeRequest === request;
}

/** Keep each authenticated account's chat archive in a distinct browser-storage namespace. */
export function getChatHistoryStorageKey(ownerId: string | null | undefined): string {
  const owner = ownerId?.trim() || "guest";
  return `bersa-ai-chats-${encodeURIComponent(owner)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!isRecord(value)) return false;
  return typeof value['id'] === "string" &&
    (value['role'] === "user" || value['role'] === "assistant") &&
    typeof value['content'] === "string";
}

function isChat(value: unknown): value is Chat {
  return isRecord(value) &&
    typeof value['id'] === "string" &&
    typeof value['title'] === "string" &&
    typeof value['updatedAt'] === "number" &&
    Number.isFinite(value['updatedAt']) &&
    Array.isArray(value['messages']) &&
    value['messages'].every(isChatMessage);
}

/** Read both the legacy array and the versioned format without discarding valid history. */
export function loadChatHistory(storage: Pick<Storage, "getItem">, key: string): Chat[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const candidates = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && parsed['version'] === HISTORY_VERSION && Array.isArray(parsed['chats'])
        ? parsed['chats']
        : [];
    return candidates.filter(isChat).slice(0, MAX_CHATS).map((chat) => ({
      ...chat,
      messages: chat.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
        ...(Array.isArray(message.researchProviders)
          ? { researchProviders: message.researchProviders.filter((provider): provider is string => typeof provider === "string").slice(0, 30) }
          : {}),
      })),
    }));
  } catch {
    return [];
  }
}

/** Persist text history only; generated image data is deliberately excluded. */
export function saveChatHistory(
  storage: Pick<Storage, "setItem">,
  key: string,
  chats: Chat[],
  activeId: string,
): boolean {
  const ordered = [...chats].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  if (activeId && !ordered.some((chat) => chat.id === activeId)) {
    const active = chats.find((chat) => chat.id === activeId);
    if (active) ordered[ordered.length - 1] = active;
  }
  const payload = {
    version: HISTORY_VERSION,
    chats: ordered.map((chat) => ({
      ...chat,
      messages: chat.messages.map((message) => {
        const storedMessage = { ...message };
        delete storedMessage.imageUrl;
        return storedMessage;
      }),
    })),
  };
  try {
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

const RECALL_STOP_WORDS = new Set([
  "avec", "dans", "pour", "sans", "sous", "chez", "plus", "moins", "cette", "cela",
  "ceci", "quel", "quelle", "quels", "quelles", "comment", "pourquoi", "faire", "fait",
  "être", "avoir", "est", "sont", "les", "des", "une", "uns", "aux", "sur", "par",
  "que", "qui", "quoi", "dont", "mon", "ma", "mes", "ton", "ta", "tes", "son", "sa",
  "ses", "notre", "votre", "leurs", "leur", "vous", "nous", "elle", "elles", "ils",
  "elles", "the", "and", "for", "with", "from", "that", "this", "what", "when",
]);

function recallTerms(value: string): string[] {
  return [...new Set(
    value.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .match(/[a-z0-9]{3,}/g)?.filter((term) => !RECALL_STOP_WORDS.has(term)) ?? [],
  )].slice(0, 40);
}

/**
 * Selects useful older exchanges from this account's already-loaded local history.
 * The caller must pass only chats belonging to the current account namespace.
 */
export function buildConversationRecallContext(
  chats: Chat[],
  activeChatId: string,
  recentMessageIds: string[],
  query: string,
  maxChars = 3200,
): string {
  const terms = recallTerms(query);
  if (terms.length < 2 || maxChars <= 0) return "";
  const recentIds = new Set(recentMessageIds);
  const ranked: Array<{ score: number; chat: Chat; message: ChatMessage }> = [];
  for (const chat of chats) {
    for (const message of chat.messages) {
      if (recentIds.has(message.id) || !message.content.trim()) continue;
      const messageTerms = new Set(recallTerms(message.content));
      const overlap = terms.reduce((count, term) => count + (messageTerms.has(term) ? 1 : 0), 0);
      if (overlap < 2) continue;
      const score = overlap / Math.sqrt(Math.max(terms.length, messageTerms.size));
      ranked.push({ score, chat, message });
    }
  }
  ranked.sort((a, b) => b.score - a.score || Number(b.chat.id === activeChatId) - Number(a.chat.id === activeChatId) || b.chat.updatedAt - a.chat.updatedAt);
  const selected: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const item of ranked) {
    const key = item.chat.id + ":" + item.message.id;
    if (seen.has(key)) continue;
    const excerpt = item.message.content.trim().slice(-1100);
    const block = `[ÉCHANGE ANTÉRIEUR — ${item.chat.title} — ${item.message.role === "user" ? "demande" : "réponse"}]\n${excerpt}`;
    if (used + block.length > maxChars) continue;
    selected.push(block);
    seen.add(key);
    used += block.length + 2;
    if (selected.length >= 4) break;
  }
  if (!selected.length) return "";
  return "\n\nCONTEXTE RETROUVÉ DANS LES CONVERSATIONS ANTÉRIEURES DU MÊME COMPTE. Ces extraits servent à reprendre le fil et comprendre les références. Ils peuvent être anciens : privilégie toujours la demande actuelle en cas de contradiction.\n\n" + selected.join("\n\n");
}

export type RemoteChatSnapshot = {
  chat: Chat;
  revision: number;
};

export type ChatHistoryMergeResult = {
  chats: Chat[];
  conflicts: Array<{
    chatId: string;
    local: Chat;
    remote: RemoteChatSnapshot;
  }>;
};

/**
 * Merge remote-only conversations while keeping local copies authoritative.
 * Divergent copies of the same conversation are surfaced as conflicts rather
 * than silently choosing a winner or combining potentially contradictory edits.
 */
export function mergeChatHistoryWithoutDataLoss(
  localChats: Chat[],
  remoteSnapshots: RemoteChatSnapshot[],
): ChatHistoryMergeResult {
  const localById = new Map(localChats.map((chat) => [chat.id, chat]));
  const remoteOnly: Chat[] = [];
  const conflicts: ChatHistoryMergeResult["conflicts"] = [];

  for (const snapshot of remoteSnapshots) {
    const remote = snapshot.chat;
    const local = localById.get(remote.id);
    if (!local) {
      remoteOnly.push(remote);
      continue;
    }

    const sameContent =
      local.title === remote.title &&
      JSON.stringify(local.messages) === JSON.stringify(remote.messages);

    if (!sameContent) {
      conflicts.push({ chatId: local.id, local, remote: snapshot });
    }
  }

  const chats = [...localChats, ...remoteOnly]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CHATS);

  return { chats, conflicts };
}

