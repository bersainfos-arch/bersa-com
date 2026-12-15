/**
 * Multi-dossier training orchestration for the BERSA native language model.
 *
 * Dossiers organize independently curated corpora; all accepted dossiers feed
 * one shared tokenizer and one shared language model to preserve cross-domain
 * language ability. No external AI provider is used.
 */
import type { CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaModelConfig } from "./architecture";
import {
  trainBersaFromAuthorizedCorpus,
  type BersaFromCorpusOptions,
  type BersaFromCorpusResult,
} from "./train-from-corpus";

export interface BersaTrainingDossier {
  readonly id: string;
  readonly folder: string;
  readonly title: string;
  readonly purpose: string;
  readonly recommendedLanguages: readonly string[];
}

export const BERSA_TRAINING_DOSSIERS: readonly BersaTrainingDossier[] = [
  { id: "general", folder: "01-general", title: "Langue générale et raisonnement", purpose: "Compréhension, rédaction, explication, dialogue et raisonnement transversal.", recommendedLanguages: ["fr", "en", "sw", "ln", "kg"] },
  { id: "education", folder: "02-education", title: "Éducation et pédagogie", purpose: "Apprentissage, didactique, programmes, formation et alphabétisation.", recommendedLanguages: ["fr", "en", "sw", "ln"] },
  { id: "science", folder: "03-sciences", title: "Sciences fondamentales", purpose: "Physique, chimie, biologie, sciences de la Terre et méthode scientifique.", recommendedLanguages: ["fr", "en"] },
  { id: "mathematics", folder: "04-mathematiques", title: "Mathématiques et statistiques", purpose: "Arithmétique, algèbre, géométrie, probabilités et statistiques.", recommendedLanguages: ["fr", "en"] },
  { id: "law-governance", folder: "05-droit-gouvernance", title: "Droit et gouvernance", purpose: "Droit congolais, OHADA, institutions, administration publique et gouvernance.", recommendedLanguages: ["fr", "en"] },
  { id: "history-culture", folder: "06-histoire-cultures", title: "Histoire et cultures", purpose: "Histoire africaine, patrimoine, langues, sociétés et cultures.", recommendedLanguages: ["fr", "en", "sw", "ln", "kg"] },
  { id: "technology", folder: "07-technologies-numerique", title: "Technologies et numérique", purpose: "Informatique, programmation, ingénierie, données et intelligence artificielle.", recommendedLanguages: ["fr", "en"] },
  { id: "economy-development", folder: "08-economie-developpement", title: "Économie et développement", purpose: "Économie, entrepreneuriat, finances publiques, agriculture et développement.", recommendedLanguages: ["fr", "en", "sw"] },
  { id: "health", folder: "09-sante", title: "Santé et sciences de la vie", purpose: "Connaissances sanitaires générales et sciences biomédicales validées.", recommendedLanguages: ["fr", "en"] },
  { id: "environment", folder: "10-environnement", title: "Environnement et agriculture", purpose: "Biodiversité, climat, ressources naturelles et systèmes agricoles.", recommendedLanguages: ["fr", "en", "sw", "ln"] },
] as const;

export interface BersaDossierInputRecord extends CorpusInputRecord {
  readonly dossierId: string;
}

export interface BersaDossierTrainingSummary {
  readonly dossierId: string;
  readonly folder: string;
  readonly inputRecords: number;
  readonly acceptedRecords: number;
  readonly trainingExamples: number;
  readonly validationExamples: number;
  readonly testExamples: number;
  readonly rejectedRecords: number;
}

export interface BersaMultiDossierTrainingResult {
  readonly training: BersaFromCorpusResult;
  readonly dossiers: readonly BersaDossierTrainingSummary[];
  readonly sharedModel: true;
}

const DOSSIER_BY_ID = new Map(BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, dossier]));

/** Validate dossier IDs before any corpus processing or model allocation. */
export function validateBersaDossierInputs(
  dossiers: Readonly<Record<string, readonly CorpusInputRecord[]>>,
): BersaDossierInputRecord[] {
  const records: BersaDossierInputRecord[] = [];
  const seenRecordIds = new Set<string>();
  for (const [dossierId, inputs] of Object.entries(dossiers)) {
    if (!DOSSIER_BY_ID.has(dossierId)) {
      throw new Error(`Unknown BERSA training dossier: ${dossierId}`);
    }
    for (const input of inputs) {
      const recordId = input.id.trim();
      if (!recordId || seenRecordIds.has(recordId)) {
        throw new Error(`Training record IDs must be non-empty and globally unique: ${recordId || "(empty)"}`);
      }
      seenRecordIds.add(recordId);
      records.push({ ...input, dossierId });
    }
  }
  if (records.length === 0) throw new Error("At least one dossier must contain corpus records.");
  return records;
}

/**
 * Train one shared BERSA model from multiple independently curated dossier
 * folders. Dossier metadata remains attached to every generated example.
 */
export function trainBersaFromDossiers(
  dossiers: Readonly<Record<string, readonly CorpusInputRecord[]>>,
  config: BersaModelConfig,
  options: BersaFromCorpusOptions,
): BersaMultiDossierTrainingResult {
  const inputs = validateBersaDossierInputs(dossiers);
  const training = trainBersaFromAuthorizedCorpus(inputs, config, options);
  const summaries = BERSA_TRAINING_DOSSIERS
    .filter((dossier) => Object.prototype.hasOwnProperty.call(dossiers, dossier.id))
    .map((dossier): BersaDossierTrainingSummary => {
      const accepted = training.corpus.records.filter((record) => record.dossierId === dossier.id);
      const rejectedIds = new Set(training.corpus.rejected.map((record) => record.id));
      const examples = (split: "train" | "validation" | "test") =>
        training.dataset.splits[split].examples.filter((example) => example.dossierId === dossier.id).length;
      return {
        dossierId: dossier.id,
        folder: dossier.folder,
        inputRecords: dossiers[dossier.id]!.length,
        acceptedRecords: accepted.length,
        trainingExamples: examples("train"),
        validationExamples: examples("validation"),
        testExamples: examples("test"),
        rejectedRecords: dossiers[dossier.id]!.filter((record) => rejectedIds.has(record.id)).length,
      };
    });
  return { training, dossiers: summaries, sharedModel: true };
}
