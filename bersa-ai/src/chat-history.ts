export type ChatResearchSource = {
  title: string;
  url: string;
  excerpt: string;
  provider: string;
  publishedAt?: string;
  updatedAt?: string;
  contentFetched?: boolean;
  downloadable?: boolean;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  researching?: boolean;
  researchProviders?: string[];
  researchSources?: ChatResearchSource[];
  imageUrl?: string;
  imagePath?: string;
  interrupted?: boolean;
};

export type Chat = {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
};

const HISTORY_VERSION = 1;
const MAX_CHATS = 30;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isChatResearchSource(value: unknown): value is ChatResearchSource {
  if (!isRecord(value)
    || typeof value["title"] !== "string"
    || typeof value["url"] !== "string"
    || typeof value["excerpt"] !== "string"
    || typeof value["provider"] !== "string") return false;
  try {
    const url = new URL(value["url"]);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
  } catch { return false; }
  return (value["publishedAt"] === undefined || typeof value["publishedAt"] === "string")
    && (value["updatedAt"] === undefined || typeof value["updatedAt"] === "string")
    && (value["contentFetched"] === undefined || typeof value["contentFetched"] === "boolean")
    && (value["downloadable"] === undefined || typeof value["downloadable"] === "boolean");
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!isRecord(value)) return false;
  return typeof value['id'] === "string" &&
    (value['role'] === "user" || value['role'] === "assistant") &&
    typeof value['content'] === "string" &&
    (value["imagePath"] === undefined || (typeof value["imagePath"] === "string" && value["imagePath"].length <= 512)) &&
    (value["researchSources"] === undefined
      || (Array.isArray(value["researchSources"])
        && value["researchSources"].length <= 20
        && value["researchSources"].every(isChatResearchSource)));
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
  const parse = (raw: string | null): Chat[] | null => {
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      const candidates = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed) && parsed['version'] === HISTORY_VERSION && Array.isArray(parsed['chats'])
          ? parsed['chats']
          : null;
      if (!candidates) return null;
      return candidates.filter(isChat).slice(0, MAX_CHATS).map((chat) => ({
        ...chat,
        messages: chat.messages.map((message) => ({
          id: message.id, role: message.role, content: message.content,
          ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
          ...(typeof message.interrupted === "boolean" ? { interrupted: message.interrupted } : {}),
          ...(typeof message.imagePath === "string" ? { imagePath: message.imagePath } : {}),
          ...(Array.isArray(message.researchProviders)
            ? { researchProviders: message.researchProviders.filter((provider): provider is string => typeof provider === "string").slice(0, 30) }
            : {}),
          ...(Array.isArray(message.researchSources)
            ? { researchSources: message.researchSources.filter(isChatResearchSource).slice(0, 20) }
            : {}),
        })),
      }));
    } catch { return null; }
  };
  try {
    const current = parse(storage.getItem(key));
    if (current !== null) return current;
    // A failed or interrupted write must not turn a damaged primary record
    // into an empty history that is immediately saved over the backup.
    return parse(storage.getItem(key + ":backup")) ?? [];
  } catch { return []; }
}

function isValidHistorySnapshot(raw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw);
    const candidates = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && parsed["version"] === HISTORY_VERSION && Array.isArray(parsed["chats"])
        ? parsed["chats"]
        : null;
    return Array.isArray(candidates) && candidates.some(isChat);
  } catch {
    return false;
  }
}

/** Persist text history only; generated image data is deliberately excluded. */
export function saveChatHistory(
  storage: Pick<Storage, "setItem"> & Partial<Pick<Storage, "getItem">>,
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
    const previous = storage.getItem?.(key);
    if (previous && isValidHistorySnapshot(previous)) storage.setItem(key + ":backup", previous);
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


export type LocalChatTrashEntry = {
  chat: Chat;
  deletedAt: number;
};

function parseLocalTrash(raw: string | null): LocalChatTrashEntry[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((entry): entry is LocalChatTrashEntry =>
      isRecord(entry) &&
      typeof entry["deletedAt"] === "number" &&
      Number.isFinite(entry["deletedAt"]) &&
      isChat(entry["chat"]),
    ).map((entry) => ({
      deletedAt: entry["deletedAt"],
      chat: {
        ...entry["chat"],
        messages: entry["chat"].messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          ...(typeof message.researching === "boolean" ? { researching: message.researching } : {}),
          ...(Array.isArray(message.researchProviders)
            ? { researchProviders: message.researchProviders.filter((provider): provider is string => typeof provider === "string").slice(0, 30) }
            : {}),
        })),
      },
    }));
  } catch {
    return null;
  }
}

/** Read the guest's device-only trash, recovering its backup if the main record is damaged. */
export function loadLocalChatTrash(storage: Pick<Storage, "getItem">, key: string): LocalChatTrashEntry[] {
  try {
    const current = parseLocalTrash(storage.getItem(key + ":trash"));
    if (current !== null) return current;
    return parseLocalTrash(storage.getItem(key + ":trash:backup")) ?? [];
  } catch {
    return [];
  }
}

function saveLocalTrash(storage: Pick<Storage, "getItem" | "setItem">, key: string, entries: LocalChatTrashEntry[]): boolean {
  try {
    const previous = storage.getItem(key + ":trash");
    if (previous && parseLocalTrash(previous) !== null) storage.setItem(key + ":trash:backup", previous);
    storage.setItem(key + ":trash", JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

/** Move a guest conversation into a recoverable, device-local trash. */
export function moveChatToLocalTrash(storage: Pick<Storage, "getItem" | "setItem">, key: string, chat: Chat, deletedAt = Date.now()): boolean {
  const entries = loadLocalChatTrash(storage, key).filter((entry) => entry["chat"].id !== chat.id);
  return saveLocalTrash(storage, key, [{ chat, deletedAt }, ...entries]);
}

/** Restore a guest conversation and remove its tombstone only after the trash write succeeds. */
export function restoreChatFromLocalTrash(storage: Pick<Storage, "getItem" | "setItem">, key: string, chatId: string): Chat | null {
  const entries = loadLocalChatTrash(storage, key);
  const entry = entries.find((item) => item.chat.id === chatId);
  if (!entry) return null;

  // Write the recovered conversation to the primary history first. Keep the
  // trash copy until that durable write succeeds; a failed cleanup may create
  // a harmless duplicate, but must never destroy the only recoverable copy.
  const currentHistory = loadChatHistory(storage, key);
  const nextHistory = [entry["chat"], ...currentHistory.filter((chat) => chat.id !== chatId)];
  if (!saveChatHistory(storage, key, nextHistory, chatId)) return null;
  if (!saveLocalTrash(storage, key, entries.filter((item) => item.chat.id !== chatId))) return null;
  return entry["chat"];
}

/** Irreversibly remove one guest conversation from the device-local trash. */
export function permanentlyDeleteLocalTrashChat(storage: Pick<Storage, "getItem" | "setItem">, key: string, chatId: string): boolean {
  const entries = loadLocalChatTrash(storage, key);
  if (!entries.some((item) => item.chat.id === chatId)) return false;
  return saveLocalTrash(storage, key, entries.filter((item) => item.chat.id !== chatId));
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
 * Merge a remote snapshot into local history without overwriting local edits.
 * Local copies win on ID collisions; divergent copies are returned as conflicts.
 */
export function mergeChatHistoryWithoutDataLoss(
  localChats: Chat[],
  remoteSnapshots: RemoteChatSnapshot[],
): ChatHistoryMergeResult {
  const localById = new Map(localChats.map((chat) => [chat.id, chat]));
  const merged = [...localChats];
  const conflicts: ChatHistoryMergeResult["conflicts"] = [];

  for (const remote of remoteSnapshots) {
    const local = localById.get(remote.chat.id);
    if (!local) {
      merged.push(remote.chat);
      continue;
    }

    if (
      local.title !== remote.chat.title ||
      local.updatedAt !== remote.chat.updatedAt ||
      JSON.stringify(local.messages) !== JSON.stringify(remote.chat.messages)
    ) {
      conflicts.push({ chatId: local.id, local, remote });
    }
  }

  merged.sort((a, b) => b.updatedAt - a.updatedAt);
  return { chats: merged.slice(0, MAX_CHATS), conflicts };
}

