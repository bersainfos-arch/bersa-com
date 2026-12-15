/**
 * Admission audit for prepared BERSA training corpora.
 *
 * This gate checks structure, provenance, balance and split readiness before
 * tokenization/model allocation. It does not certify legal rights or factual
 * correctness; those approvals remain the research team's responsibility.
 */
import type { PreparedCorpusRecord } from "../src/corpus-preparation";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";

export interface BersaCorpusAdmissionPolicy {
  readonly minimumRecords: number;
  readonly minimumTrainingRecords: number;
  readonly minimumValidationRecords: number;
  readonly minimumTestRecords: number;
  readonly requiredDossiers: readonly string[];
  readonly requiredLanguages: readonly string[];
  readonly requireAttribution: boolean;
  readonly requireSourceUrl: boolean;
  readonly maximumCharactersPerRecord: number;
}

export interface BersaCorpusAdmissionReport {
  readonly passed: boolean;
  readonly recordCount: number;
  readonly splitCounts: Readonly<Record<"train" | "validation" | "test", number>>;
  readonly dossierCounts: Readonly<Record<string, number>>;
  readonly languageCounts: Readonly<Record<string, number>>;
  readonly missingAttribution: number;
  readonly missingSourceUrl: number;
  readonly failures: readonly string[];
  readonly warnings: readonly string[];
}

function positiveInteger(value: number, label: string, allowZero = false): void {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    throw new Error(`BERSA corpus admission ${label} must be a valid integer.`);
  }
}

/**
 * Fail-closed gate. All minimums and required coverage are supplied by the
 * caller so a research team can set thresholds appropriate to each run.
 */
export function assessBersaCorpusAdmission(
  records: readonly PreparedCorpusRecord[],
  policy: BersaCorpusAdmissionPolicy,
): BersaCorpusAdmissionReport {
  positiveInteger(policy.minimumRecords, "minimumRecords");
  positiveInteger(policy.minimumTrainingRecords, "minimumTrainingRecords", true);
  positiveInteger(policy.minimumValidationRecords, "minimumValidationRecords", true);
  positiveInteger(policy.minimumTestRecords, "minimumTestRecords", true);
  positiveInteger(policy.maximumCharactersPerRecord, "maximumCharactersPerRecord");
  if (policy.requiredDossiers.length === 0 || policy.requiredLanguages.length === 0
    || policy.requiredDossiers.some((value) => !value.trim())
    || policy.requiredLanguages.some((value) => !value.trim())) {
    throw new Error("BERSA corpus admission policy must specify dossier and language coverage.");
  }
  const knownDossiers = new Set(BERSA_TRAINING_DOSSIERS.map((item) => item.id));
  for (const dossier of policy.requiredDossiers) {
    if (!knownDossiers.has(dossier)) throw new Error(`Unknown required BERSA dossier: ${dossier}`);
  }

  const failures: string[] = [];
  const warnings: string[] = [];
  const splitCounts = { train: 0, validation: 0, test: 0 };
  const dossierCounts: Record<string, number> = {};
  const languageCounts: Record<string, number> = {};
  const ids = new Set<string>();
  const fingerprints = new Set<string>();
  let missingAttribution = 0;
  let missingSourceUrl = 0;

  for (const record of records) {
    if (!record.id.trim() || ids.has(record.id)) {
      failures.push(`Identifiant vide ou dupliqué : ${record.id || "(vide)"}.`);
    } else ids.add(record.id);
    if (!record.text.trim() || record.characterCount !== record.text.length
      || record.characterCount > policy.maximumCharactersPerRecord) {
      failures.push(`Texte vide ou longueur incohérente/hors limite : ${record.id}.`);
    }
    if (fingerprints.has(record.contentFingerprint)) {
      failures.push(`Empreinte de contenu dupliquée : ${record.id}.`);
    } else fingerprints.add(record.contentFingerprint);
    if (!["train", "validation", "test"].includes(record.split)) {
      failures.push(`Partition inconnue : ${record.id}.`);
    } else splitCounts[record.split] += 1;
    if (!record.language.trim()) failures.push(`Langue absente : ${record.id}.`);
    else languageCounts[record.language] = (languageCounts[record.language] ?? 0) + 1;
    if (!record.dossierId || !knownDossiers.has(record.dossierId)) {
      failures.push(`Dossier absent ou inconnu : ${record.id}.`);
    } else dossierCounts[record.dossierId] = (dossierCounts[record.dossierId] ?? 0) + 1;
    if (!record.attribution?.trim()) missingAttribution += 1;
    if (!record.sourceUrl?.trim()) missingSourceUrl += 1;
    if (record.authorization === "unknown" || record.authorization === "restricted") {
      failures.push(`Droits non admissibles : ${record.id}.`);
    }
  }

  if (records.length < policy.minimumRecords) failures.push("Nombre total de documents inférieur au minimum.");
  if (splitCounts.train < policy.minimumTrainingRecords) failures.push("Partition d'entraînement insuffisante.");
  if (splitCounts.validation < policy.minimumValidationRecords) failures.push("Partition de validation insuffisante.");
  if (splitCounts.test < policy.minimumTestRecords) failures.push("Partition de test insuffisante.");
  for (const dossier of policy.requiredDossiers) {
    if ((dossierCounts[dossier] ?? 0) === 0) failures.push(`Dossier obligatoire absent : ${dossier}.`);
  }
  for (const language of policy.requiredLanguages) {
    if ((languageCounts[language] ?? 0) === 0) failures.push(`Langue obligatoire absente : ${language}.`);
  }
  if (policy.requireAttribution && missingAttribution > 0) {
    failures.push(`${missingAttribution} document(s) sans attribution.`);
  } else if (missingAttribution > 0) warnings.push(`${missingAttribution} document(s) sans attribution détaillée.`);
  if (policy.requireSourceUrl && missingSourceUrl > 0) {
    failures.push(`${missingSourceUrl} document(s) sans URL de source.`);
  } else if (missingSourceUrl > 0) warnings.push(`${missingSourceUrl} document(s) sans URL de source.`);

  return {
    passed: failures.length === 0,
    recordCount: records.length,
    splitCounts,
    dossierCounts,
    languageCounts,
    missingAttribution,
    missingSourceUrl,
    failures: [...new Set(failures)],
    warnings,
  };
}

/** Throw before expensive tokenization/training when admission criteria fail. */
export function assertBersaCorpusAdmitted(
  records: readonly PreparedCorpusRecord[],
  policy: BersaCorpusAdmissionPolicy,
): BersaCorpusAdmissionReport {
  const report = assessBersaCorpusAdmission(records, policy);
  if (!report.passed) {
    throw new Error(`BERSA corpus admission rejected: ${report.failures.join(" ")}`);
  }
  return report;
}
