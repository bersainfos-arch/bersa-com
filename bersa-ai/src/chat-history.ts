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
