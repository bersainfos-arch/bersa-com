/**
 * Provider-neutral persistent conversation memory for BERSA-LM.
 * Stores bounded, explicit user/assistant turns; it does not infer or summarize
 * private facts. The application must supply its own session authorization.
 */
import type { BersaArtifactStore } from "./artifact-store";

export type BersaConversationRole = "user" | "assistant";

export interface BersaConversationMessage {
  readonly id: string;
  readonly role: BersaConversationRole;
  readonly content: string;
  readonly createdAt: string;
}

export interface BersaConversationMemory {
  readonly format: "BERSA-CONVERSATION-MEMORY";
  readonly version: 1;
  readonly conversationId: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly messages: readonly BersaConversationMessage[];
}

export interface BersaConversationMemoryOptions {
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTotalCharacters?: number;
}

const DEFAULTS = {
  maximumMessages: 40,
  maximumMessageCharacters: 8_000,
  maximumTotalCharacters: 24_000,
};

function validateId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}$/.test(value)) {
    throw new Error("Invalid BERSA conversation ID.");
  }
  return value;
}

function validateLimits(options: BersaConversationMemoryOptions) {
  const limits = { ...DEFAULTS, ...options };
  if (!Number.isSafeInteger(limits.maximumMessages) || limits.maximumMessages < 2
    || limits.maximumMessages > 200
    || !Number.isSafeInteger(limits.maximumMessageCharacters) || limits.maximumMessageCharacters < 1
    || limits.maximumMessageCharacters > 20_000
    || !Number.isSafeInteger(limits.maximumTotalCharacters) || limits.maximumTotalCharacters < 1
    || limits.maximumTotalCharacters > 100_000) {
    throw new Error("Invalid BERSA conversation memory limits.");
  }
  return limits;
}

function validateMemory(value: unknown, expectedId: string): BersaConversationMemory {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA conversation memory.");
  const memory = value as BersaConversationMemory;
  if (memory.format !== "BERSA-CONVERSATION-MEMORY" || memory.version !== 1
    || memory.conversationId !== expectedId || !Number.isSafeInteger(memory.revision)
    || memory.revision < 1 || !Array.isArray(memory.messages)
    || !Number.isFinite(Date.parse(memory.updatedAt))) {
    throw new Error("Unsupported or invalid BERSA conversation memory.");
  }
  const ids = new Set<string>();
  for (const message of memory.messages) {
    if (!message || typeof message.id !== "string" || !message.id.trim()
      || ids.has(message.id) || (message.role !== "user" && message.role !== "assistant")
      || typeof message.content !== "string" || !message.content.trim()
      || !Number.isFinite(Date.parse(message.createdAt))) {
      throw new Error("Invalid message in BERSA conversation memory.");
    }
    ids.add(message.id);
  }
  return memory;
}

function memoryKey(id: string): string {
  return `conversations/${validateId(id)}/memory.json`;
}

export async function loadBersaConversationMemory(
  store: BersaArtifactStore,
  conversationId: string,
  options: BersaConversationMemoryOptions = {},
): Promise<BersaConversationMemory | null> {
  const id = validateId(conversationId);
  const limits = validateLimits(options);
  const bytes = await store.get(memoryKey(id));
  if (!bytes) return null;
  const maximumSerializedBytes = limits.maximumTotalCharacters * 4
    + limits.maximumMessages * 512 + 2_048;
  if (bytes.byteLength > maximumSerializedBytes) {
    throw new Error("BERSA conversation memory exceeds its loading limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA conversation memory is not valid JSON.");
  }
  const memory = validateMemory(parsed, id);
  if (memory.messages.length > limits.maximumMessages
    || memory.messages.some((message) => message.content.length > limits.maximumMessageCharacters)
    || memory.messages.reduce((sum, message) => sum + message.content.length, 0) > limits.maximumTotalCharacters) {
    throw new Error("Stored BERSA conversation memory exceeds configured limits.");
  }
  return memory;
}

/** Append one explicit turn message and persist the new bounded snapshot. */
export async function appendBersaConversationMessage(
  store: BersaArtifactStore,
  conversationId: string,
  message: BersaConversationMessage,
  options: BersaConversationMemoryOptions = {},
  createdAt = new Date().toISOString(),
): Promise<BersaConversationMemory> {
  const id = validateId(conversationId);
  const limits = validateLimits(options);
  if (!Number.isFinite(Date.parse(createdAt)) || !message.id.trim()
    || (message.role !== "user" && message.role !== "assistant")
    || !message.content.trim() || message.content.length > limits.maximumMessageCharacters
    || !Number.isFinite(Date.parse(message.createdAt))) {
    throw new Error("Invalid BERSA conversation message.");
  }
  const previous = await loadBersaConversationMemory(store, id, options);
  if (previous?.messages.some((item) => item.id === message.id)) {
    throw new Error("Duplicate BERSA conversation message ID.");
  }
  const messages = [...(previous?.messages ?? []), { ...message }];
  // Retain the newest complete messages. Never truncate a message mid-sentence.
  while (messages.length > limits.maximumMessages
    || messages.reduce((sum, item) => sum + item.content.length, 0) > limits.maximumTotalCharacters) {
    if (messages.length <= 1) throw new Error("A single message exceeds the BERSA memory budget.");
    messages.shift();
  }
  const memory: BersaConversationMemory = {
    format: "BERSA-CONVERSATION-MEMORY",
    version: 1,
    conversationId: id,
    revision: (previous?.revision ?? 0) + 1,
    updatedAt: createdAt,
    messages,
  };
  await store.put(memoryKey(id), new TextEncoder().encode(JSON.stringify(memory)), {
    "content-type": "application/json",
    "bersa-format": "conversation-memory-v1",
  });
  return memory;
}

/** Build a bounded transcript; the caller decides how to combine it with the current prompt. */
export function buildBersaConversationContext(
  memory: BersaConversationMemory | null,
  maximumCharacters = 12_000,
): string {
  if (!Number.isSafeInteger(maximumCharacters) || maximumCharacters < 1 || maximumCharacters > 50_000) {
    throw new Error("Invalid BERSA conversation context character limit.");
  }
  if (!memory) return "";
  const selected: string[] = [];
  let used = 0;
  for (let index = memory.messages.length - 1; index >= 0; index -= 1) {
    const message = memory.messages[index]!;
    const line = `${message.role === "user" ? "Utilisateur" : "BERSA"}: ${message.content}`;
    if (used + line.length + 1 > maximumCharacters) break;
    selected.unshift(line);
    used += line.length + 1;
  }
  return selected.length
    ? `Historique récent de cette conversation (du plus ancien au plus récent) :\n${selected.join("\n")}`
    : "";
}
