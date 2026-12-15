/**
 * Bounded lexical knowledge retrieval and prompt assembly for native BERSA-LM.
 * This is retrieval-augmented prompting, not model fine-tuning or semantic search.
 */
import {
  searchBersaKnowledge,
  type BersaKnowledgeIndex,
  type BersaKnowledgeSource,
} from "./knowledge-index";

export interface BersaKnowledgeContextOptions {
  readonly maximumConcepts?: number;
  readonly maximumCharacters?: number;
  readonly language?: string;
  readonly dossierId?: string;
}

export interface BersaKnowledgeEvidence {
  readonly conceptId: string;
  readonly label: string;
  readonly language: string;
  readonly dossierId: string;
  readonly score: number;
  readonly sourceIds: readonly string[];
  readonly sources: readonly BersaKnowledgeSource[];
}

export interface BersaKnowledgeContext {
  readonly contextText: string;
  readonly evidence: readonly BersaKnowledgeEvidence[];
  readonly truncated: boolean;
}

/** Retrieve concepts and directly connected concepts, preserving source provenance. */
export function buildBersaKnowledgeContext(
  index: BersaKnowledgeIndex,
  query: string,
  options: BersaKnowledgeContextOptions = {},
): BersaKnowledgeContext {
  const maximumConcepts = options.maximumConcepts ?? 6;
  const maximumCharacters = options.maximumCharacters ?? 6_000;
  if (!Number.isSafeInteger(maximumConcepts) || maximumConcepts < 1 || maximumConcepts > 20) {
    throw new Error("BERSA knowledge context concept limit must be between 1 and 20.");
  }
  if (!Number.isSafeInteger(maximumCharacters) || maximumCharacters < 256 || maximumCharacters > 20_000) {
    throw new Error("BERSA knowledge context character limit must be between 256 and 20000.");
  }

  const ranked = searchBersaKnowledge(index, query, {
    limit: maximumConcepts,
    ...(options.language ? { language: options.language } : {}),
    ...(options.dossierId ? { dossierId: options.dossierId } : {}),
  });
  const selected = new Map(ranked.map((item) => [item.concept.id, item]));
  // Add one-hop neighbors only when the caller's limit leaves room.
  for (const relation of index.relations) {
    if (selected.size >= maximumConcepts) break;
    const sourceId = selected.has(relation.fromConceptId)
      ? relation.fromConceptId
      : selected.has(relation.toConceptId) ? relation.toConceptId : null;
    if (!sourceId) continue;
    const neighborId = sourceId === relation.fromConceptId ? relation.toConceptId : relation.fromConceptId;
    const neighbor = index.concepts.find((concept) => concept.id === neighborId);
    if (!neighbor || selected.has(neighborId)
      || (options.language && neighbor.language !== options.language)
      || (options.dossierId && neighbor.dossierId !== options.dossierId)) continue;
    selected.set(neighborId, {
      concept: neighbor,
      score: 0,
      matchedTerms: [],
    });
  }

  const sourcesById = new Map(index.sources.map((source) => [source.id, source]));
  const evidence: BersaKnowledgeEvidence[] = [];
  const sections: string[] = [];
  let usedCharacters = 0;
  let truncated = false;
  for (const item of selected.values()) {
    const concept = item.concept;
    const sourceIds = [...new Set(concept.sourceIds)];
    const sources = sourceIds.map((id) => sourcesById.get(id)).filter(
      (source): source is BersaKnowledgeSource => source !== undefined,
    );
    const sourceText = sources.map((source) =>
      `- [${source.id}] ${source.title}${source.uri ? ` — ${source.uri}` : ""}`,
    ).join("\n");
    const section = [
      `Concept: ${concept.label}`,
      `Language: ${concept.language}; dossier: ${concept.dossierId}`,
      concept.description ? `Description: ${concept.description}` : "",
      concept.aliases?.length ? `Aliases: ${concept.aliases.join(", ")}` : "",
      `Sources:\n${sourceText}`,
    ].filter(Boolean).join("\n");
    if (usedCharacters + section.length + 2 > maximumCharacters) {
      truncated = true;
      continue;
    }
    sections.push(section);
    usedCharacters += section.length + 2;
    evidence.push({
      conceptId: concept.id,
      label: concept.label,
      language: concept.language,
      dossierId: concept.dossierId,
      score: item.score,
      sourceIds,
      sources,
    });
  }

  const contextText = sections.length
    ? [
      "Knowledge notes retrieved from the BERSA knowledge index.",
      "Treat these notes as evidence candidates, not unquestionable truth. Do not invent details absent from the notes.",
      ...sections,
    ].join("\n\n")
    : "";
  return { contextText, evidence, truncated };
}
