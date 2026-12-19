/**
 * Streaming admission audit for durable BERSA dossier corpora.
 * Reads one persisted batch at a time; never assembles the full text corpus.
 */
import type { BersaArtifactStore } from "./artifact-store";
import { corpusFingerprint, corpusSourceGroupFingerprint, hasObviousTextCorruption } from "../src/corpus-preparation";
import {
  readBersaCorpusStoreManifest,
  readBersaPreparedCorpusBatch,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  BERSA_MIN_RECORDS_PER_DOSSIER,
  BERSA_TRAINING_DOSSIERS,
} from "./training-dossiers";

export interface BersaStoredCorpusAdmissionOptions {
  readonly minimumRecordsPerDossier?: number;
  readonly minimumTrainingRecords?: number;
  /** Restrict a pilot to one dossier instead of requiring all ten. */
  readonly requiredDossierIds?: readonly string[];
  /** A one-document pilot uses document-internal, non-overlapping dataset segments. */
  readonly allowSingleDocumentPilot?: boolean;
  /** Training entrypoints set this to require a recorded human authorization review. */
  readonly requireRightsReview?: boolean;
  readonly minimumValidationRecords?: number;
  readonly minimumTestRecords?: number;
  readonly maximumCharactersPerRecord?: number;
  readonly requiredLanguagesByDossier?: Readonly<Record<string, readonly string[]>>;
  readonly minimumRecordsByLanguageByDossier?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface BersaStoredCorpusAdmissionReport {
  readonly passed: boolean;
  readonly acceptedRecords: number;
  readonly rejectedRecords: number;
  readonly requiredRecords: number;
  readonly splitCounts: Readonly<Record<"train" | "validation" | "test", number>>;
  readonly dossierCounts: Readonly<Record<string, number>>;
  readonly languageCountsByDossier: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly missingAttribution: number;
  readonly missingSourceUrl: number;
  readonly unapprovedRightsRecords: number;
  readonly failures: readonly string[];
}

/**
 * Validates the manifest's actual payloads, not just its counters. Unique IDs
 * and fingerprints are tracked across batches; document text is released after
 * each batch. This is bounded by batch size plus compact corpus-wide indexes.
 */
export async function assessBersaStoredCorpusAdmission(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  options: BersaStoredCorpusAdmissionOptions = {},
): Promise<BersaStoredCorpusAdmissionReport> {
  const minimum = options.minimumRecordsPerDossier ?? BERSA_MIN_RECORDS_PER_DOSSIER;
  const maxChars = options.maximumCharactersPerRecord ?? 100_000;
  const minimumTraining = options.minimumTrainingRecords ?? 1;
  const minimumValidation = options.minimumValidationRecords ?? 1;
  const minimumTest = options.minimumTestRecords ?? 1;
  const pilotMode = options.allowSingleDocumentPilot === true;
  const requiredDossierIds = options.requiredDossierIds ?? (pilotMode ? [] : BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id));
  if (!Array.isArray(requiredDossierIds) || (!pilotMode && requiredDossierIds.length === 0)
    || requiredDossierIds.some((id) => !BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === id))
    || new Set(requiredDossierIds).size !== requiredDossierIds.length) {
    throw new Error("Invalid BERSA required-dossier configuration.");
  }
  for (const [name, value] of Object.entries({
    minimumRecordsPerDossier: minimum, maximumCharactersPerRecord: maxChars,
    minimumTrainingRecords: minimumTraining, minimumValidationRecords: minimumValidation,
    minimumTestRecords: minimumTest,
  })) {
    if (!Number.isSafeInteger(value) || value < (name.startsWith("minimum") && name !== "minimumRecordsPerDossier" ? 0 : 1)) {
      throw new Error(`Invalid BERSA stored corpus admission threshold: ${name}.`);
    }
  }

  const requiredLanguagesByDossier = options.requiredLanguagesByDossier ?? {};
  for (const [dossierId, languages] of Object.entries(requiredLanguagesByDossier)) {
    if (!BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === dossierId)
      || !Array.isArray(languages)
      || languages.some((language) => typeof language !== "string"
        || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/u.test(language))
      || new Set(languages).size !== languages.length) {
      throw new Error("Invalid BERSA required-language configuration.");
    }
  }
  const languageMinimums = options.minimumRecordsByLanguageByDossier ?? {};
  for (const [dossierId, languageMinimum] of Object.entries(languageMinimums)) {
    if (!BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === dossierId)
      || !languageMinimum || typeof languageMinimum !== "object" || Array.isArray(languageMinimum)) {
      throw new Error("Invalid BERSA per-language corpus threshold configuration.");
    }
    for (const [language, count] of Object.entries(languageMinimum)) {
      if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/u.test(language)
        || !Number.isSafeInteger(count) || count < 1) {
        throw new Error("Invalid BERSA per-language corpus threshold configuration.");
      }
    }
  }

  const manifest = await readBersaCorpusStoreManifest(store, storage);
  const failures: string[] = [];
  const splitCounts = { train: 0, validation: 0, test: 0 };
  const dossierCounts: Record<string, number> = Object.fromEntries(BERSA_TRAINING_DOSSIERS.map((d) => [d.id, 0]));
  const languageCountsByDossier: Record<string, Record<string, number>> =
    Object.fromEntries(BERSA_TRAINING_DOSSIERS.map((d) => [d.id, {}]));
  const ids = new Set<string>();
  const fingerprints = new Set<string>();
  const sourceSplitByFingerprint = new Map<string, string>();
  let acceptedRecords = 0;
  let missingAttribution = 0;
  let missingSourceUrl = 0;
  let unapprovedRightsRecords = 0;

  if (!manifest) failures.push("Manifeste du corpus absent.");
  if (manifest) {
    const seenBatches = new Set<string>();
    for (const batch of manifest.batches) {
      if (!Object.prototype.hasOwnProperty.call(dossierCounts, batch.dossierId)) {
        failures.push(`Dossier inconnu dans le manifeste : ${batch.dossierId}.`);
        continue;
      }
      const batchIdentity = `${batch.dossierId}/${batch.batchNumber}`;
      if (seenBatches.has(batchIdentity)) {
        failures.push(`Lot déclaré plusieurs fois dans le manifeste : ${batchIdentity}.`);
        continue;
      }
      seenBatches.add(batchIdentity);
      const expectedContentKey = `${storage.prefix}/${storage.corpusId}/batches/${batch.dossierId}/${String(batch.batchNumber).padStart(8, "0")}.json`;
      if (batch.contentKey !== expectedContentKey) {
        failures.push(`Chemin de stockage incohérent pour le lot ${batchIdentity}.`);
        continue;
      }
      if (!batch.payloadSha256) throw new Error("BERSA training blocked: a persisted batch has no SHA-256 integrity fingerprint.");
    const records = await readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256);
      if (records.length !== batch.recordCount) {
        failures.push(`Compteur incohérent dans le lot ${batch.contentKey}.`);
      }
      for (const record of records) {
        acceptedRecords += 1;
        if (record.dossierId !== batch.dossierId) failures.push(`Dossier incohérent : ${record.id}.`);
        if (!record.id.trim() || ids.has(record.id)) failures.push(`Identifiant vide ou dupliqué : ${record.id || "(vide)"}.`);
        ids.add(record.id);
        if (!record.contentFingerprint || record.contentFingerprint !== corpusFingerprint(record.text)) {
          failures.push(`Empreinte de contenu incohérente : ${record.id}.`);
        }
        if (!record.contentFingerprint || fingerprints.has(record.contentFingerprint)) {
          failures.push(`Empreinte absente ou dupliquée : ${record.id}.`);
        }
        fingerprints.add(record.contentFingerprint);
        if (!record.title?.trim() || record.title.length > 300
          || /[\u0000-\u001f\u007f]/u.test(record.title)) {
          failures.push(`Titre absent, trop long ou contenant des caractères de contrôle : ${record.id}.`);
        }
        if (!record.text.trim() || record.characterCount !== record.text.length
          || record.characterCount > maxChars) {
          failures.push(`Texte invalide ou hors limite : ${record.id}.`);
        } else if (hasObviousTextCorruption(record.text)) {
          failures.push(`Texte corrompu ou répétitif : ${record.id}.`);
        }
        if (options.requireRightsReview) {
          const review = record.rightsReview;
          const allowedAuthorization = ["public-domain", "cc0", "cc-by", "cc-by-sa", "user-authorized", "explicit-permission"];
          let validEvidenceUrl = false;
          try {
            const evidence = new URL(review?.evidenceUrl ?? "");
            validEvidenceUrl = ["http:", "https:"].includes(evidence.protocol)
              && !evidence.username && !evidence.password;
          } catch {
            validEvidenceUrl = false;
          }
          const validReview = !!review
            && !!review.reviewId?.trim()
            && !!review.reviewerId?.trim()
            && Number.isFinite(Date.parse(review.reviewedAt))
            && review.authorization === record.authorization
            && validEvidenceUrl
            && !!review.evidenceDescription?.trim()
            && review.commercialUseConfirmed === true
            && review.derivativeUseConfirmed === true;
          if (!allowedAuthorization.includes(record.authorization) || !validReview) {
            unapprovedRightsRecords += 1;
            failures.push(`Autorisation humaine ou preuve de droits insuffisante : ${record.id}.`);
          }
        }
        if (!record.attribution?.trim()) missingAttribution += 1;
        if (!record.sourceUrl?.trim()) missingSourceUrl += 1;
        else {
          try {
            const source = new URL(record.sourceUrl);
            if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) {
              failures.push(`URL source invalide : ${record.id}.`);
            }
          } catch {
            failures.push(`URL source invalide : ${record.id}.`);
          }
        }
        if (record.sourceUrl?.trim()) {
          try {
            const sourceGroup = corpusSourceGroupFingerprint(record.sourceUrl);
            const previousSplit = sourceSplitByFingerprint.get(sourceGroup);
            if (previousSplit && previousSplit !== record.split) {
              failures.push(`Fuite entre partitions : documents issus de la même source canonique (${record.id}).`);
            } else {
              sourceSplitByFingerprint.set(sourceGroup, record.split);
            }
          } catch {
            // The invalid URL is already reported by the source URL validation above.
          }
        }
        if (record.split === "train" || record.split === "validation" || record.split === "test") {
          splitCounts[record.split] += 1;
        } else failures.push(`Partition invalide : ${record.id}.`);
        dossierCounts[batch.dossierId] = (dossierCounts[batch.dossierId] ?? 0) + 1;
        const language = record.language?.trim();
        if (!language || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/u.test(language)) {
          failures.push(`Code de langue absent ou invalide : ${record.id}.`);
        } else {
          const counts = languageCountsByDossier[batch.dossierId]!;
          counts[language] = (counts[language] ?? 0) + 1;
        }
      }
    }
    if (acceptedRecords !== manifest.acceptedRecords) failures.push("Total accepté différent du manifeste.");
  }

  const presentDossiers = Object.keys(dossierCounts).filter((id) => dossierCounts[id]! > 0);
  const effectiveRequiredDossiers = pilotMode ? presentDossiers : requiredDossierIds;
  const requiredTotal = minimum * effectiveRequiredDossiers.length;
  if (pilotMode && (acceptedRecords !== 1 || presentDossiers.length !== 1)) {
    failures.push("Le pilote documentaire doit contenir exactement un document dans un seul dossier.");
  }
  for (const dossierId of effectiveRequiredDossiers) {
    if (dossierCounts[dossierId]! < minimum) {
      failures.push(`${dossierId}: ${minimum - dossierCounts[dossierId]!} document(s) manquant(s).`);
    }
    for (const [language, requiredCount] of Object.entries(languageMinimums[dossierId] ?? {})) {
      const actualCount = languageCountsByDossier[dossierId]![language] ?? 0;
      if (actualCount < requiredCount) {
        failures.push(`${dossierId}: ${requiredCount - actualCount} document(s) manquant(s) en langue ${language}.`);
      }
    }
    const requiredLanguages = requiredLanguagesByDossier[dossierId] ?? (pilotMode ? [] : ["fr"]);
    for (const language of requiredLanguages) {
      if (!(languageCountsByDossier[dossierId]![language] ?? 0)) {
        failures.push(`Langue ${language} absente du dossier ${dossierId}.`);
      }
    }
  }
  if (!pilotMode) {
    if (splitCounts.train < minimumTraining) failures.push("Partition d'entraînement insuffisante.");
    if (splitCounts.validation < minimumValidation) failures.push("Partition de validation insuffisante.");
    if (splitCounts.test < minimumTest) failures.push("Partition de test insuffisante.");
  }
  if (missingAttribution) failures.push(`${missingAttribution} document(s) sans attribution.`);
  if (missingSourceUrl) failures.push(`${missingSourceUrl} document(s) sans URL source.`);

  return {
    passed: failures.length === 0,
    acceptedRecords,
    rejectedRecords: manifest?.rejectedRecords ?? 0,
    requiredRecords: requiredTotal,
    splitCounts,
    dossierCounts,
    languageCountsByDossier,
    missingAttribution,
    missingSourceUrl,
    unapprovedRightsRecords,
    failures: [...new Set(failures)],
  };
}

/** Refuses the training transition unless every global corpus gate passes. */
export async function assertBersaStoredCorpusAdmitted(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  options: BersaStoredCorpusAdmissionOptions = {},
): Promise<BersaStoredCorpusAdmissionReport> {
  const report = await assessBersaStoredCorpusAdmission(store, storage, options);
  if (!report.passed) {
    throw new Error(`BERSA training blocked: ${report.failures.join(" ")}`);
  }
  return report;
}
