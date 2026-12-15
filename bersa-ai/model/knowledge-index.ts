/**
 * Provider-neutral, provenance-aware concept index for BERSA-LM.
 * Retrieval is lexical and deterministic; it does not use embeddings.
 */
import { normalizeBersaTextForIndex } from "./language-profile";

export type BersaKnowledgeRelationType =
  | "related_to"
  | "part_of"
  | "causes"
  | "supports"
  | "contrasts_with"
  | "instance_of"
  | "applies_to";

export interface BersaKnowledgeSource {
  readonly id: string;
  readonly title: string;
  readonly uri?: string;
  readonly publisher?: string;
  readonly retrievedAt?: string;
  readonly license?: string;
}

export interface BersaKnowledgeConcept {
  readonly id: string;
  readonly label: string;
  readonly language: string;
  readonly dossierId: string;
  readonly description?: string;
  readonly aliases?: readonly string[];
  readonly tags?: readonly string[];
  readonly sourceIds: readonly string[];
}

export interface BersaKnowledgeRelation {
  readonly id: string;
  readonly fromConceptId: string;
  readonly toConceptId: string;
  readonly type: BersaKnowledgeRelationType;
  readonly sourceIds: readonly string[];
}

export interface BersaKnowledgeIndexInput {
  readonly sources: readonly BersaKnowledgeSource[];
  readonly concepts: readonly BersaKnowledgeConcept[];
  readonly relations: readonly BersaKnowledgeRelation[];
}

export interface BersaKnowledgeIndex extends BersaKnowledgeIndexInput {
  readonly format: "BERSA-KNOWLEDGE-INDEX";
  readonly version: 1;
  readonly createdAt: string;
}

export interface BersaKnowledgeSearchResult {
  readonly concept: BersaKnowledgeConcept;
  readonly score: number;
  readonly matchedTerms: readonly string[];
}

const RELATION_TYPES = new Set<BersaKnowledgeRelationType>([
  "related_to", "part_of", "causes", "supports", "contrasts_with", "instance_of", "applies_to",
]);

function requireText(value: string, field: string): void {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`BERSA knowledge ${field} must be a non-empty string.`);
  }
}

function validateSourceIds(ids: readonly string[], sourceIds: ReadonlySet<string>, field: string): void {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new Error(`BERSA knowledge ${field} requires at least one provenance source.`);
  }
  for (const id of ids) {
    requireText(id, "source ID");
    if (!sourceIds.has(id)) throw new Error(`Unknown BERSA knowledge source: ${id}.`);
  }
}

export function buildBersaKnowledgeIndex(
  input: BersaKnowledgeIndexInput,
  createdAt = new Date().toISOString(),
): BersaKnowledgeIndex {
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error("BERSA knowledge index timestamp is invalid.");
  const sourceIds = new Set<string>();
  for (const source of input.sources) {
    requireText(source.id, "source ID");
    requireText(source.title, "source title");
    if (sourceIds.has(source.id)) throw new Error(`Duplicate BERSA knowledge source ID: ${source.id}.`);
    sourceIds.add(source.id);
    if (source.retrievedAt && !Number.isFinite(Date.parse(source.retrievedAt))) {
      throw new Error(`Invalid retrieval date for source: ${source.id}.`);
    }
  }

  const conceptIds = new Set<string>();
  for (const concept of input.concepts) {
    requireText(concept.id, "concept ID");
    requireText(concept.label, "concept label");
    requireText(concept.language, "concept language");
    requireText(concept.dossierId, "concept dossier");
    if (conceptIds.has(concept.id)) throw new Error(`Duplicate BERSA concept ID: ${concept.id}.`);
    conceptIds.add(concept.id);
    validateSourceIds(concept.sourceIds, sourceIds, `concept ${concept.id}`);
  }

  const relationIds = new Set<string>();
  for (const relation of input.relations) {
    requireText(relation.id, "relation ID");
    if (relationIds.has(relation.id)) throw new Error(`Duplicate BERSA relation ID: ${relation.id}.`);
    relationIds.add(relation.id);
    if (!conceptIds.has(relation.fromConceptId) || !conceptIds.has(relation.toConceptId)) {
      throw new Error(`BERSA relation ${relation.id} references an unknown concept.`);
    }
    if (!RELATION_TYPES.has(relation.type)) throw new Error(`Unsupported BERSA relation type: ${relation.type}.`);
    validateSourceIds(relation.sourceIds, sourceIds, `relation ${relation.id}`);
  }

  return {
    format: "BERSA-KNOWLEDGE-INDEX",
    version: 1,
    createdAt,
    sources: input.sources.map((source) => ({ ...source })),
    concepts: input.concepts.map((concept) => ({
      ...concept,
      ...(concept.aliases ? { aliases: [...concept.aliases] } : {}),
      ...(concept.tags ? { tags: [...concept.tags] } : {}),
      sourceIds: [...concept.sourceIds],
    })),
    relations: input.relations.map((relation) => ({ ...relation, sourceIds: [...relation.sourceIds] })),
  };
}

function terms(text: string): string[] {
  return normalizeBersaTextForIndex(text)
    .toLocaleLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** Search labels, descriptions, aliases and tags using bounded lexical ranking. */
export function searchBersaKnowledge(
  index: BersaKnowledgeIndex,
  query: string,
  options: { readonly limit?: number; readonly language?: string; readonly dossierId?: string } = {},
): readonly BersaKnowledgeSearchResult[] {
  if (index.format !== "BERSA-KNOWLEDGE-INDEX" || index.version !== 1) {
    throw new Error("Unsupported BERSA knowledge index.");
  }
  const limit = options.limit ?? 10;
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 100) {
    throw new Error("BERSA knowledge result limit must be between 1 and 100.");
  }
  const queryTerms = [...new Set(terms(query))];
  if (queryTerms.length === 0) return [];
  const candidates = index.concepts.filter((concept) =>
    (!options.language || concept.language === options.language)
    && (!options.dossierId || concept.dossierId === options.dossierId));
  const documents = candidates.map((concept) => terms([
    concept.label,
    concept.description ?? "",
    ...(concept.aliases ?? []),
    ...(concept.tags ?? []),
  ].join(" ")));
  const documentFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    documentFrequency.set(term, documents.filter((document) => document.includes(term)).length);
  }
  const results: BersaKnowledgeSearchResult[] = [];
  candidates.forEach((concept, indexPosition) => {
    const document = documents[indexPosition]!;
    const matchedTerms = queryTerms.filter((term) => document.includes(term));
    if (matchedTerms.length === 0) return;
    let score = 0;
    for (const term of matchedTerms) {
      const frequency = document.filter((item) => item === term).length;
      const inverseFrequency = Math.log(1 + (candidates.length + 1) / (documentFrequency.get(term)! + 1));
      score += (1 + Math.log(frequency)) * inverseFrequency;
    }
    results.push({ concept, score, matchedTerms });
  });
  return results
    .sort((left, right) => right.score - left.score || left.concept.id.localeCompare(right.concept.id))
    .slice(0, limit);
}
