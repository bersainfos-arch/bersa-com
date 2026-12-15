/**
 * Deterministic memory review and unified context assembly.
 *
 * Similarity and contradiction flags are review hints, never automatic
 * overwrites. Semantic equivalence requires a human or a trained classifier.
 */
import { normalizeBersaTextForIndex } from "./language-profile";
import type { BersaConversationMemory } from "./conversation-memory";
import { buildBersaConversationContext } from "./conversation-memory";
import type {
  BersaLongTermMemoryEntry,
  BersaLongTermMemorySnapshot,
} from "./long-term-memory";
import {
  buildBersaLongTermMemoryContext,
  searchBersaLongTermMemory,
} from "./long-term-memory";
import type { BersaKnowledgeIndex } from "./knowledge-index";
import { buildBersaKnowledgeContext } from "./knowledge-context";

export interface BersaMemoryReviewCandidate {
  readonly entryId: string;
  readonly similarity: number;
  readonly sharedTerms: readonly string[];
  readonly possibleContradiction: boolean;
  readonly reason: string;
}

export interface BersaMemoryReview {
  readonly exactDuplicate: boolean;
  readonly candidates: readonly BersaMemoryReviewCandidate[];
  readonly recommendedAction: "save" | "review" | "do_not_duplicate";
}

export interface BersaUnifiedContextOptions {
  readonly maximumCharacters?: number;
  readonly conversationCharacters?: number;
  readonly longTermCharacters?: number;
  readonly knowledgeCharacters?: number;
  readonly language?: string;
  readonly dossierId?: string;
  readonly now?: string;
}

export interface BersaUnifiedContextResult {
  readonly text: string;
  readonly sections: {
    readonly conversation: boolean;
    readonly longTermMemory: boolean;
    readonly knowledge: boolean;
  };
  readonly truncated: boolean;
}

function terms(value: string): Set<string> {
  return new Set(
    normalizeBersaTextForIndex(value).toLocaleLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [],
  );
}

function similarity(left: Set<string>, right: Set<string>): {
  score: number; shared: string[];
} {
  const shared = [...left].filter((term) => right.has(term));
  const union = new Set([...left, ...right]).size;
  return { score: union ? shared.length / union : 0, shared };
}

const NEGATION_TERMS = new Set([
  "ne", "pas", "jamais", "aucun", "aucune", "sans", "non",
  "not", "never", "no", "without", "nunca", "sin",
]);

/**
 * Review a proposed explicit fact against existing entries.
 * A high lexical overlap or same-category opposing negation is only a warning.
 */
export function reviewBersaLongTermMemoryEntry(
  snapshot: BersaLongTermMemorySnapshot | null,
  proposed: Pick<BersaLongTermMemoryEntry, "id" | "category" | "content" | "keywords">,
  options: { readonly duplicateThreshold?: number; readonly now?: string } = {},
): BersaMemoryReview {
  const threshold = options.duplicateThreshold ?? 0.72;
  const now = options.now ?? new Date().toISOString();
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1
    || !Number.isFinite(Date.parse(now)) || !proposed.id.trim() || !proposed.content.trim()) {
    throw new Error("Invalid BERSA memory review input.");
  }
  if (!snapshot) return { exactDuplicate: false, candidates: [], recommendedAction: "save" };

  const proposedTerms = terms([proposed.content, ...proposed.keywords].join(" "));
  const proposedNegated = [...proposedTerms].some((term) => NEGATION_TERMS.has(term));
  const candidates: BersaMemoryReviewCandidate[] = [];
  let exactDuplicate = false;
  for (const entry of snapshot.entries) {
    if (entry.id === proposed.id || (entry.expiresAt && Date.parse(entry.expiresAt) <= Date.parse(now))) {
      continue;
    }
    const entryTerms = terms([entry.content, ...entry.keywords].join(" "));
    const comparison = similarity(proposedTerms, entryTerms);
    const normalizedProposed = normalizeBersaTextForIndex(proposed.content).toLocaleLowerCase().trim();
    const normalizedExisting = normalizeBersaTextForIndex(entry.content).toLocaleLowerCase().trim();
    const isExact = proposed.category === entry.category && normalizedProposed === normalizedExisting;
    if (isExact) exactDuplicate = true;

    const existingNegated = [...entryTerms].some((term) => NEGATION_TERMS.has(term));
    const possibleContradiction = proposed.category === entry.category
      && comparison.shared.length >= 2 && proposedNegated !== existingNegated;
    if (isExact || comparison.score >= threshold || possibleContradiction) {
      candidates.push({
        entryId: entry.id,
        similarity: comparison.score,
        sharedTerms: comparison.shared,
        possibleContradiction,
        reason: isExact ? "Même contenu normalisé et même catégorie."
          : possibleContradiction ? "Formulations proches avec présence différente d'une négation."
          : "Chevauchement lexical important ; vérifier s'il s'agit d'un doublon.",
      });
    }
  }
  candidates.sort((a, b) =>
    Number(b.possibleContradiction) - Number(a.possibleContradiction)
    || b.similarity - a.similarity
    || a.entryId.localeCompare(b.entryId));
  return {
    exactDuplicate,
    candidates,
    recommendedAction: exactDuplicate ? "do_not_duplicate" : candidates.length ? "review" : "save",
  };
}

/** Stable priority score for ordering retrieved facts; not a truth or importance judgement. */
export function scoreBersaMemoryEntry(
  entry: BersaLongTermMemoryEntry,
  query: string,
  now = new Date().toISOString(),
): number {
  if (!Number.isFinite(Date.parse(now))) throw new Error("Invalid BERSA memory scoring date.");
  if (entry.expiresAt && Date.parse(entry.expiresAt) <= Date.parse(now)) return 0;
  const queryTerms = terms(query);
  const entryTerms = terms([entry.content, ...entry.keywords].join(" "));
  const overlap = [...queryTerms].filter((term) => entryTerms.has(term)).length;
  const categoryWeight = entry.category === "project" ? 1.15
    : entry.category === "preference" ? 1.1 : 1;
  const ageDays = Math.max(0, (Date.parse(now) - Date.parse(entry.updatedAt)) / 86_400_000);
  const recencyWeight = 1 / (1 + ageDays / 365);
  return overlap * categoryWeight * recencyWeight;
}

/**
 * Merge bounded conversation, explicit long-term facts and indexed knowledge.
 * Each source remains labelled; the function does not merge contradictory facts.
 */
export function buildBersaUnifiedContext(input: {
  readonly query: string;
  readonly conversation?: BersaConversationMemory | null;
  readonly longTermMemory?: BersaLongTermMemorySnapshot | null;
  readonly knowledgeIndex?: BersaKnowledgeIndex | null;
}, options: BersaUnifiedContextOptions = {}): BersaUnifiedContextResult {
  const maximumCharacters = options.maximumCharacters ?? 12_000;
  const conversationCharacters = options.conversationCharacters ?? 4_000;
  const longTermCharacters = options.longTermCharacters ?? 3_000;
  const knowledgeCharacters = options.knowledgeCharacters ?? 4_000;
  for (const limit of [maximumCharacters, conversationCharacters, longTermCharacters, knowledgeCharacters]) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20_000) {
      throw new Error("Invalid BERSA unified context size limit.");
    }
  }

  const conversation = buildBersaConversationContext(
    input.conversation ?? null, Math.min(conversationCharacters, maximumCharacters),
  );
  const memoryResults = searchBersaLongTermMemory(
    input.longTermMemory ?? null,
    input.query,
    { limit: 20, ...(options.now ? { now: options.now } : {}) },
  );
  const rankedMemory = [...memoryResults].sort((a, b) =>
    scoreBersaMemoryEntry(b.entry, input.query, options.now) -
    scoreBersaMemoryEntry(a.entry, input.query, options.now));
  const longTerm = buildBersaLongTermMemoryContext(
    rankedMemory, Math.min(longTermCharacters, maximumCharacters),
  );
  const knowledge = input.knowledgeIndex
    ? buildBersaKnowledgeContext(input.knowledgeIndex, input.query, {
      maximumConcepts: 10,
      maximumCharacters: Math.min(knowledgeCharacters, 20_000),
      ...(options.language ? { language: options.language } : {}),
      ...(options.dossierId ? { dossierId: options.dossierId } : {}),
    }).contextText
    : "";

  const candidates = [
    { name: "Historique conversationnel", text: conversation },
    { name: "Mémoire durable", text: longTerm },
    { name: "Connaissances documentaires", text: knowledge },
  ].filter((section) => section.text);
  const sections: string[] = [];
  let used = 0;
  let truncated = false;
  for (const section of candidates) {
    const block = `## ${section.name}\n${section.text}`;
    if (used + block.length + 2 > maximumCharacters) {
      truncated = true;
      continue;
    }
    sections.push(block);
    used += block.length + 2;
  }
  return {
    text: sections.join("\n\n"),
    sections: {
      conversation: Boolean(conversation),
      longTermMemory: Boolean(longTerm),
      knowledge: Boolean(knowledge),
    },
    truncated,
  };
}
