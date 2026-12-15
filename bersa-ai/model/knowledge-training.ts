/**
 * Convert reviewed BERSA knowledge into provenance-preserving corpus inputs.
 *
 * No licence is inferred from a URL or source metadata. The caller must
 * explicitly provide an authorization decision for each source.
 */
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaKnowledgeIndex, BersaKnowledgeSource } from "./knowledge-index";

export interface BersaKnowledgeTrainingApproval {
  readonly authorization: CorpusAuthorization;
  readonly includeInTraining: boolean;
  readonly userConsent?: boolean;
  readonly attribution?: string;
}

export interface BersaKnowledgeTrainingOptions {
  /** Explicit decision keyed by the exact knowledge source ID. */
  readonly approvals: Readonly<Record<string, BersaKnowledgeTrainingApproval>>;
  /** Optional strict allow-list of dossier IDs supplied by the application. */
  readonly allowedDossiers?: readonly string[];
}

export interface BersaKnowledgeTrainingIssue {
  readonly conceptId: string;
  readonly sourceId: string;
  readonly reason: string;
}

export interface BersaKnowledgeTrainingConversion {
  readonly records: readonly CorpusInputRecord[];
  readonly issues: readonly BersaKnowledgeTrainingIssue[];
  readonly consideredConcepts: number;
  readonly generatedRecords: number;
}

/** Stable identifier safe for corpus records and independent of array order. */
function recordId(conceptId: string, sourceId: string): string {
  const raw = `knowledge-${conceptId}-${sourceId}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 180);
}

function sourceAttribution(source: BersaKnowledgeSource): string {
  return [
    source.title,
    source.publisher ? `Éditeur : ${source.publisher}` : "",
    source.uri ? `URL : ${source.uri}` : "",
    source.license ? `Licence déclarée dans la fiche : ${source.license}` : "",
    source.retrievedAt ? `Consulté le : ${source.retrievedAt}` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Produce one training candidate per concept/source pair.
 * Unapproved or rights-unclear sources are reported and never silently added.
 */
export function convertBersaKnowledgeToTrainingRecords(
  index: BersaKnowledgeIndex,
  options: BersaKnowledgeTrainingOptions,
): BersaKnowledgeTrainingConversion {
  if (index.format !== "BERSA-KNOWLEDGE-INDEX" || index.version !== 1) {
    throw new Error("Unsupported BERSA knowledge index for training conversion.");
  }
  const sourceById = new Map(index.sources.map((source) => [source.id, source]));
  const allowedDossiers = options.allowedDossiers
    ? new Set(options.allowedDossiers)
    : null;
  const records: CorpusInputRecord[] = [];
  const issues: BersaKnowledgeTrainingIssue[] = [];
  const seenIds = new Set<string>();

  for (const concept of index.concepts) {
    if (allowedDossiers && !allowedDossiers.has(concept.dossierId)) {
      for (const sourceId of concept.sourceIds) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Dossier non autorisé par la configuration." });
      }
      continue;
    }
    for (const sourceId of concept.sourceIds) {
      const source = sourceById.get(sourceId);
      const approval = options.approvals[sourceId];
      if (!source) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Source introuvable dans l'index." });
        continue;
      }
      if (!approval || approval.includeInTraining !== true) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Inclusion dans l'entraînement non approuvée explicitement." });
        continue;
      }
      if (approval.authorization === "unknown" || approval.authorization === "restricted"
        || (approval.authorization === "user-authorized" && approval.userConsent !== true)) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Droits insuffisants ou consentement explicite absent." });
        continue;
      }

      const id = recordId(concept.id, sourceId);
      if (seenIds.has(id)) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Identifiant de corpus dupliqué." });
        continue;
      }
      const text = [
        concept.label,
        concept.description ?? "",
        concept.aliases?.length ? `Autres appellations : ${concept.aliases.join(", ")}` : "",
        concept.tags?.length ? `Mots-clés : ${concept.tags.join(", ")}` : "",
        `Dossier : ${concept.dossierId}`,
        `Langue : ${concept.language}`,
        `Source documentaire : ${source.title}`,
      ].filter(Boolean).join("\n");

      if (text.length < 40) {
        issues.push({ conceptId: concept.id, sourceId, reason: "Contenu trop court pour constituer un enregistrement d'entraînement." });
        continue;
      }
      seenIds.add(id);
      records.push({
        id,
        title: concept.label.slice(0, 300),
        text,
        language: concept.language,
        dossierId: concept.dossierId,
        authorization: approval.authorization,
        includeInTraining: true,
        ...(approval.userConsent !== undefined ? { userConsent: approval.userConsent } : {}),
        ...(source.uri ? { sourceUrl: source.uri } : {}),
        attribution: approval.attribution?.trim() || sourceAttribution(source),
      });
    }
  }

  return {
    records,
    issues,
    consideredConcepts: index.concepts.length,
    generatedRecords: records.length,
  };
}
