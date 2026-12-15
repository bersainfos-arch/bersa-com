/**
 * Explicit, consent-based long-term memory for BERSA.
 *
 * Only facts deliberately submitted by the application/user are stored.
 * This module does not infer facts from raw conversations and does not store
 * credentials or secrets. The application remains responsible for identity,
 * authorization, consent collection and deletion requests.
 */
import type { BersaArtifactStore } from "./artifact-store";
import { normalizeBersaTextForIndex } from "./language-profile";

export type BersaLongTermMemoryCategory =
  | "preference"
  | "project"
  | "learning_goal"
  | "user_provided_context";

export interface BersaLongTermMemoryEntry {
  readonly id: string;
  readonly category: BersaLongTermMemoryCategory;
  readonly content: string;
  readonly keywords: readonly string[];
  readonly sourceDescription: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt?: string;
}

export interface BersaLongTermMemorySnapshot {
  readonly format: "BERSA-LONG-TERM-MEMORY";
  readonly version: 1;
  readonly ownerId: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly entries: readonly BersaLongTermMemoryEntry[];
}

export interface BersaLongTermMemoryLimits {
  readonly maximumEntries?: number;
  readonly maximumEntryCharacters?: number;
  readonly maximumTotalCharacters?: number;
}

export interface BersaLongTermMemorySearchResult {
  readonly entry: BersaLongTermMemoryEntry;
  readonly score: number;
  readonly matchedTerms: readonly string[];
}

const DEFAULT_LIMITS = {
  maximumEntries: 500,
  maximumEntryCharacters: 2_000,
  maximumTotalCharacters: 100_000,
};

const CATEGORIES = new Set<BersaLongTermMemoryCategory>([
  "preference", "project", "learning_goal", "user_provided_context",
]);

function validateOwnerId(ownerId: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}$/.test(ownerId)) {
    throw new Error("Invalid BERSA long-term memory owner ID.");
  }
  return ownerId;
}

function validateLimits(options: BersaLongTermMemoryLimits) {
  const limits = { ...DEFAULT_LIMITS, ...options };
  if (!Number.isSafeInteger(limits.maximumEntries) || limits.maximumEntries < 1
    || limits.maximumEntries > 5_000
    || !Number.isSafeInteger(limits.maximumEntryCharacters) || limits.maximumEntryCharacters < 1
    || limits.maximumEntryCharacters > 10_000
    || !Number.isSafeInteger(limits.maximumTotalCharacters) || limits.maximumTotalCharacters < 256
    || limits.maximumTotalCharacters > 1_000_000) {
    throw new Error("Invalid BERSA long-term memory limits.");
  }
  return limits;
}

function key(ownerId: string): string {
  return `long-term-memory/${validateOwnerId(ownerId)}/snapshot.json`;
}

function validateSnapshot(value: unknown, ownerId: string): BersaLongTermMemorySnapshot {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA long-term memory snapshot.");
  const snapshot = value as BersaLongTermMemorySnapshot;
  if (snapshot.format !== "BERSA-LONG-TERM-MEMORY" || snapshot.version !== 1
    || snapshot.ownerId !== ownerId || !Number.isSafeInteger(snapshot.revision)
    || snapshot.revision < 1 || !Number.isFinite(Date.parse(snapshot.updatedAt))
    || !Array.isArray(snapshot.entries)) {
    throw new Error("Unsupported or invalid BERSA long-term memory snapshot.");
  }
  const ids = new Set<string>();
  for (const entry of snapshot.entries) {
    if (!entry || typeof entry.id !== "string" || !entry.id.trim() || ids.has(entry.id)
      || !CATEGORIES.has(entry.category) || typeof entry.content !== "string"
      || !entry.content.trim() || !Array.isArray(entry.keywords)
      || typeof entry.sourceDescription !== "string" || !entry.sourceDescription.trim()
      || !Number.isFinite(Date.parse(entry.createdAt))
      || !Number.isFinite(Date.parse(entry.updatedAt))
      || (entry.expiresAt !== undefined && !Number.isFinite(Date.parse(entry.expiresAt)))) {
      throw new Error("Invalid entry in BERSA long-term memory.");
    }
    ids.add(entry.id);
  }
  return snapshot;
}

export async function loadBersaLongTermMemory(
  store: BersaArtifactStore,
  ownerId: string,
  options: BersaLongTermMemoryLimits = {},
): Promise<BersaLongTermMemorySnapshot | null> {
  const id = validateOwnerId(ownerId);
  const limits = validateLimits(options);
  const bytes = await store.get(key(id));
  if (!bytes) return null;
  if (bytes.byteLength > limits.maximumTotalCharacters * 4 + 16_384) {
    throw new Error("BERSA long-term memory snapshot exceeds its loading limit.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA long-term memory snapshot is not valid JSON.");
  }
  const snapshot = validateSnapshot(parsed, id);
  if (snapshot.entries.length > limits.maximumEntries
    || snapshot.entries.some((entry) => entry.content.length > limits.maximumEntryCharacters)
    || snapshot.entries.reduce((sum, entry) => sum + entry.content.length, 0) > limits.maximumTotalCharacters) {
    throw new Error("Stored BERSA long-term memory exceeds configured limits.");
  }
  return snapshot;
}

/**
 * Store or replace a fact only after explicit consent has been obtained.
 * Replacing an existing ID preserves its original creation timestamp.
 */
export async function rememberBersaLongTermFact(
  store: BersaArtifactStore,
  ownerId: string,
  input: Omit<BersaLongTermMemoryEntry, "createdAt" | "updatedAt">,
  options: BersaLongTermMemoryLimits & { readonly consentConfirmed: boolean } ,
  now = new Date().toISOString(),
): Promise<BersaLongTermMemorySnapshot> {
  const id = validateOwnerId(ownerId);
  const limits = validateLimits(options);
  if (options.consentConfirmed !== true) {
    throw new Error("Explicit consent is required to save BERSA long-term memory.");
  }
  if (!input.id.trim() || !CATEGORIES.has(input.category) || !input.content.trim()
    || input.content.length > limits.maximumEntryCharacters
    || !input.sourceDescription.trim() || !Array.isArray(input.keywords)
    || input.keywords.some((word) => typeof word !== "string" || !word.trim())
    || !Number.isFinite(Date.parse(now))
    || (input.expiresAt !== undefined && !Number.isFinite(Date.parse(input.expiresAt)))) {
    throw new Error("Invalid BERSA long-term memory entry.");
  }
  const previous = await loadBersaLongTermMemory(store, id, options);
  const existing = previous?.entries.find((entry) => entry.id === input.id);
  const entry: BersaLongTermMemoryEntry = {
    ...input,
    keywords: [...new Set(input.keywords.map((word) => word.trim()))],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const entries = [...(previous?.entries.filter((item) => item.id !== input.id) ?? []), entry]
    .filter((item) => !item.expiresAt || Date.parse(item.expiresAt) > Date.parse(now))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  while (entries.length > limits.maximumEntries
    || entries.reduce((sum, item) => sum + item.content.length, 0) > limits.maximumTotalCharacters) {
    if (entries.length <= 1) throw new Error("A single entry exceeds the BERSA long-term memory budget.");
    entries.shift();
  }
  const snapshot: BersaLongTermMemorySnapshot = {
    format: "BERSA-LONG-TERM-MEMORY",
    version: 1,
    ownerId: id,
    revision: (previous?.revision ?? 0) + 1,
    updatedAt: now,
    entries,
  };
  await store.put(key(id), new TextEncoder().encode(JSON.stringify(snapshot)), {
    "content-type": "application/json",
    "bersa-format": "long-term-memory-v1",
  });
  return snapshot;
}

/** Remove a saved fact by its exact ID. */
export async function forgetBersaLongTermFact(
  store: BersaArtifactStore,
  ownerId: string,
  entryId: string,
  now = new Date().toISOString(),
): Promise<BersaLongTermMemorySnapshot | null> {
  const id = validateOwnerId(ownerId);
  if (!entryId.trim() || !Number.isFinite(Date.parse(now))) {
    throw new Error("Invalid BERSA long-term memory deletion request.");
  }
  const previous = await loadBersaLongTermMemory(store, id);
  if (!previous) return null;
  const entries = previous.entries.filter((entry) => entry.id !== entryId);
  if (entries.length === previous.entries.length) return previous;
  const snapshot: BersaLongTermMemorySnapshot = {
    ...previous,
    revision: previous.revision + 1,
    updatedAt: now,
    entries,
  };
  await store.put(key(id), new TextEncoder().encode(JSON.stringify(snapshot)), {
    "content-type": "application/json",
    "bersa-format": "long-term-memory-v1",
  });
  return snapshot;
}

function terms(value: string): string[] {
  return normalizeBersaTextForIndex(value).toLocaleLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** Deterministic lexical retrieval; expired facts are never returned. */
export function searchBersaLongTermMemory(
  snapshot: BersaLongTermMemorySnapshot | null,
  query: string,
  options: { readonly limit?: number; readonly category?: BersaLongTermMemoryCategory; readonly now?: string } = {},
): readonly BersaLongTermMemorySearchResult[] {
  if (!snapshot) return [];
  const limit = options.limit ?? 8;
  const now = options.now ?? new Date().toISOString();
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 || !Number.isFinite(Date.parse(now))) {
    throw new Error("Invalid BERSA long-term memory search options.");
  }
  const queryTerms = [...new Set(terms(query))];
  if (!queryTerms.length) return [];
  return snapshot.entries
    .filter((entry) => (!options.category || entry.category === options.category)
      && (!entry.expiresAt || Date.parse(entry.expiresAt) > Date.parse(now)))
    .map((entry) => {
      const searchable = terms([entry.content, ...entry.keywords, entry.sourceDescription].join(" "));
      const matchedTerms = queryTerms.filter((term) => searchable.includes(term));
      return {
        entry,
        matchedTerms,
        score: matchedTerms.reduce((score, term) =>
          score + 1 + Math.log(searchable.filter((item) => item === term).length), 0),
      };
    })
    .filter((result) => result.matchedTerms.length > 0)
    .sort((left, right) => right.score - left.score || left.entry.id.localeCompare(right.entry.id))
    .slice(0, limit);
}

/** Convert retrieved facts into a bounded, clearly labelled prompt section. */
export function buildBersaLongTermMemoryContext(
  results: readonly BersaLongTermMemorySearchResult[],
  maximumCharacters = 4_000,
): string {
  if (!Number.isSafeInteger(maximumCharacters) || maximumCharacters < 1 || maximumCharacters > 20_000) {
    throw new Error("Invalid BERSA long-term memory context limit.");
  }
  const lines: string[] = [];
  let used = 0;
  for (const result of results) {
    const line = `- [${result.entry.category}] ${result.entry.content}`;
    if (used + line.length + 1 > maximumCharacters) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.length
    ? `Informations mémorisées explicitement avec consentement. Elles peuvent être anciennes : vérifiez leur pertinence avant de les appliquer.\n${lines.join("\n")}`
    : "";
}
