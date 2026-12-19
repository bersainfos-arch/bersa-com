/**
 * Multi-dossier training orchestration for the BERSA native language model.
 *
 * Dossiers organize independently curated corpora; all accepted dossiers feed
 * one shared tokenizer and one shared language model to preserve cross-domain
 * language ability. No external AI provider is used.
 */
import { prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import { assertBersaCorpusAdmitted } from "./corpus-admission";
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


/** Minimum source records required to represent each dossier; generated-example volume is gated separately. */
export const BERSA_MIN_RECORDS_PER_DOSSIER = 1;
export const BERSA_MIN_TOTAL_CORPUS_RECORDS =
  BERSA_MIN_RECORDS_PER_DOSSIER * BERSA_TRAINING_DOSSIERS.length;

export interface BersaDossierCoverage {
  readonly dossierId: string;
  readonly folder: string;
  readonly acceptedRecords: number;
  readonly requiredRecords: number;
  readonly missingRecords: number;
  readonly ready: boolean;
  readonly languages: Readonly<Record<string, number>>;
}

export interface BersaCorpusCoverageReport {
  readonly dossiers: readonly BersaDossierCoverage[];
  readonly acceptedTotal: number;
  readonly requiredTotal: number;
  readonly ready: boolean;
}

/**
 * Counts only technically prepared records. This prevents empty templates,
 * rejected documents or synthetic filler from being reported as training data.
 */
export function assessBersaCorpusCoverage(
  records: readonly import("../src/corpus-preparation").PreparedCorpusRecord[],
  minimumPerDossier = BERSA_MIN_RECORDS_PER_DOSSIER,
): BersaCorpusCoverageReport {
  if (!Number.isSafeInteger(minimumPerDossier) || minimumPerDossier < 1) {
    throw new Error("Minimum dossier corpus size must be a positive safe integer.");
  }
  const dossiers = BERSA_TRAINING_DOSSIERS.map((dossier): BersaDossierCoverage => {
    const dossierRecords = records.filter((record) => record.dossierId === dossier.id);
    const languages: Record<string, number> = {};
    for (const record of dossierRecords) {
      languages[record.language] = (languages[record.language] ?? 0) + 1;
    }
    const acceptedRecords = dossierRecords.length;
    const missingRecords = Math.max(0, minimumPerDossier - acceptedRecords);
    return {
      dossierId: dossier.id,
      folder: dossier.folder,
      acceptedRecords,
      requiredRecords: minimumPerDossier,
      missingRecords,
      ready: missingRecords === 0,
      languages,
    };
  });
  const acceptedTotal = dossiers.reduce((sum, dossier) => sum + dossier.acceptedRecords, 0);
  const requiredTotal = minimumPerDossier * BERSA_TRAINING_DOSSIERS.length;
  return {
    dossiers,
    acceptedTotal,
    requiredTotal,
    ready: dossiers.every((dossier) => dossier.ready),
  };
}

/** Fail closed before the full training run if even one dossier is under target. */
export function assertBersaCorpusReady(
  records: readonly import("../src/corpus-preparation").PreparedCorpusRecord[],
  minimumPerDossier = BERSA_MIN_RECORDS_PER_DOSSIER,
): BersaCorpusCoverageReport {
  const report = assessBersaCorpusCoverage(records, minimumPerDossier);
  if (!report.ready) {
    const shortages = report.dossiers
      .filter((dossier) => !dossier.ready)
      .map((dossier) => `${dossier.dossierId}: ${dossier.missingRecords} manquants`)
      .join(", ");
    throw new Error(`BERSA corpus incomplete; full training blocked. ${shortages}`);
  }
  return report;
}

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
  const prepared = prepareTrainingCorpus(inputs);
  assertBersaCorpusReady(prepared.records);
  assertBersaCorpusAdmitted(prepared.records, {
    minimumRecords: BERSA_MIN_TOTAL_CORPUS_RECORDS,
    minimumTrainingRecords: 1,
    minimumValidationRecords: 1,
    minimumTestRecords: 1,
    requiredDossiers: BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
    requiredLanguages: ["fr"],
    requireAttribution: true,
    requireSourceUrl: true,
    maximumCharactersPerRecord: 100_000,
  });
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
