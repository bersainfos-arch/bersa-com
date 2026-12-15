/**
 * BERSA IA — explicit, provenance-preserving corpus preparation.
 *
 * This module prepares authorized text records for a future training pipeline.
 * It does not train a model, infer licensing rights, or collect user documents.
 */

export type CorpusAuthorization =
  | "public-domain"
  | "cc0"
  | "cc-by"
  | "cc-by-sa"
  | "user-authorized"
  | "explicit-permission"
  | "unknown"
  | "restricted";

export type CorpusSplit = "train" | "validation" | "test";

export interface CorpusInputRecord {
  id: string;
  title: string;
  text: string;
  language: string;
  authorization: CorpusAuthorization;
  sourceUrl?: string;
  attribution?: string;
  /** Logical training dossier; defaults to the shared general corpus. */
  dossierId?: string;
  /** Must be explicitly true for user-provided material. */
  userConsent?: boolean;
  /** Structured evidence of the human rights decision; present for reviewed sources. */
  rightsReview?: {
    reviewId: string;
    reviewerId: string;
    reviewedAt: string;
    authorization: string;
    evidenceUrl: string;
    evidenceDescription: string;
    jurisdiction?: string;
    commercialUseConfirmed: true;
    derivativeUseConfirmed: true;
  };
  /** Must be explicitly true before any record can enter the corpus. */
  includeInTraining: boolean;
}

export interface PreparedCorpusRecord {
  id: string;
  title: string;
  text: string;
  language: string;
  authorization: Exclude<CorpusAuthorization, "unknown" | "restricted">;
  sourceUrl?: string;
  attribution?: string;
  dossierId?: string;
  /** Immutable review provenance carried into the persisted training corpus. */
  rightsReview?: CorpusInputRecord["rightsReview"];
  contentFingerprint: string;
  split: CorpusSplit;
  characterCount: number;
}

export interface CorpusPreparationReport {
  records: PreparedCorpusRecord[];
  rejected: Array<{ id: string; reason: string }>;
  duplicatesRemoved: number;
  counts: { train: number; validation: number; test: number };
  languages: Record<string, number>;
}

/**
 * Stable 64-bit non-cryptographic fingerprint for deduplication and reproducible
 * splits. Two independently seeded 32-bit lanes reduce accidental collisions in
 * large corpora; this is an index, never a security or provenance proof.
 */
export function corpusFingerprint(value: string): string {
  const normalized = normalizeCorpusText(value).toLocaleLowerCase("und");
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 0x01000193);
    hashB = Math.imul(hashB ^ code, 0x85ebca6b);
    hashB ^= hashB >>> 13;
  }
  return (hashA >>> 0).toString(16).padStart(8, "0")
    + (hashB >>> 0).toString(16).padStart(8, "0");
}

export function normalizeCorpusText(value: string): string {
  return value.normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function selectSplit(fingerprint: string): CorpusSplit {
  const bucket = Number.parseInt(fingerprint.slice(0, 2), 16) % 100;
  if (bucket < 80) return "train";
  if (bucket < 90) return "validation";
  return "test";
}

/** Group records from the same canonical source URL into one dataset split. */
export function corpusSourceGroupFingerprint(sourceUrl: string): string {
  const source = new URL(sourceUrl);
  source.hash = "";
  source.hostname = source.hostname.toLowerCase();
  while (source.pathname.length > 1 && source.pathname.endsWith("/")) source.pathname = source.pathname.slice(0, -1);
  for (const key of [...source.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) source.searchParams.delete(key);
  }
  source.searchParams.sort();
  return corpusFingerprint(source.toString());
}

export function hasObviousTextCorruption(value: string): boolean {
  if (value.includes("\u0000") || value.includes("\uFFFD")) return true;
  if (/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) return true;
  if (/(.)\1{23,}/su.test(value)) return true;
  const lines = value.split("\n").map((line) => line.trim()).filter(Boolean);
  const lineCounts = new Map<string, number>();
  for (const line of lines) {
    const count = (lineCounts.get(line) ?? 0) + 1;
    if (count >= 4 && line.length >= 12) return true;
    lineCounts.set(line, count);
  }
  return false;
}

function validLanguage(value: string): boolean {
  return /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(value.trim());
}

function hasAllowedAuthorization(record: CorpusInputRecord): boolean {
  if (record.authorization === "user-authorized") return record.userConsent === true;
  return ["public-domain", "explicit-permission", "cc0", "cc-by", "cc-by-sa"].includes(record.authorization);
}

function hasVerifiableRightsReview(record: CorpusInputRecord): boolean {
  const review = record.rightsReview;
  if (!review || !review.reviewId.trim() || !review.reviewerId.trim()
    || !review.evidenceDescription.trim()
    || review.authorization !== record.authorization
    || review.commercialUseConfirmed !== true
    || review.derivativeUseConfirmed !== true) return false;
  const reviewedAt = Date.parse(review.reviewedAt);
  if (!Number.isFinite(reviewedAt) || new Date(reviewedAt).toISOString() !== review.reviewedAt
    || reviewedAt > Date.now()) return false;
  try {
    const evidence = new URL(review.evidenceUrl);
    return ["http:", "https:"].includes(evidence.protocol)
      && !evidence.username && !evidence.password;
  } catch {
    return false;
  }
}

/**
 * Only explicitly opted-in, attributable records with an allowed authorization
 * are accepted. Unknown/restricted rights and missing user consent are rejected.
 */
export function prepareTrainingCorpus(
  inputs: readonly CorpusInputRecord[],
  maxCharactersPerRecord = 100_000,
): CorpusPreparationReport {
  if (!Number.isSafeInteger(maxCharactersPerRecord) || maxCharactersPerRecord < 40) {
    throw new Error("Maximum corpus record length must be a safe integer of at least 40 characters.");
  }
  const records: PreparedCorpusRecord[] = [];
  const rejected: Array<{ id: string; reason: string }> = [];
  const seen = new Set<string>();
  const seenIds = new Set<string>();
  let duplicatesRemoved = 0;

  for (const input of inputs) {
    const id = input.id.trim();
    const title = input.title.trim().slice(0, 300);
    const text = normalizeCorpusText(input.text);
    const language = input.language.trim();

    if (!id) { rejected.push({ id: "(sans identifiant)", reason: "Identifiant absent." }); continue; }
    if (!input.includeInTraining) { rejected.push({ id, reason: "Inclusion dans l'entraînement non autorisée explicitement." }); continue; }
    if (!hasAllowedAuthorization(input)) { rejected.push({ id, reason: "Droits inconnus, restreints ou consentement explicite absent." }); continue; }
    if (!hasVerifiableRightsReview(input)) {
      rejected.push({ id, reason: "Preuve consultable et validation humaine des droits absentes ou incomplètes." });
      continue;
    }
    if (!title || text.length < 40) { rejected.push({ id, reason: "Titre absent ou texte trop court (minimum 40 caractères)." }); continue; }
    if (text.length > maxCharactersPerRecord) {
      rejected.push({ id, reason: `Texte trop long (${text.length} caractères ; maximum ${maxCharactersPerRecord}) : découpage documentaire requis.` });
      continue;
    }
    if (hasObviousTextCorruption(text)) {
      rejected.push({ id, reason: "Texte corrompu : caractères de remplacement, contrôles ou répétitions manifestement artificielles." });
      continue;
    }
    if (!validLanguage(language)) { rejected.push({ id, reason: "Code de langue invalide (ex. fr, en, sw)." }); continue; }
    const attribution = input.attribution?.trim();
    if (!attribution) {
      rejected.push({ id, reason: "Provenance/attribution absente : chaque document doit être traçable." });
      continue;
    }

    const sourceUrl = input.sourceUrl?.trim();
    if (!sourceUrl) {
      rejected.push({ id, reason: "URL de provenance absente : une source traçable est obligatoire." });
      continue;
    }
    try {
      const parsed = new URL(sourceUrl);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
        rejected.push({ id, reason: "URL de provenance non valide." });
        continue;
      }
    } catch {
      rejected.push({ id, reason: "URL de provenance non valide." });
      continue;
    }

    if (seenIds.has(id)) {
      rejected.push({ id, reason: "Identifiant déjà utilisé par un autre document accepté." });
      continue;
    }

    const fingerprint = corpusFingerprint(text);
    if (seen.has(fingerprint)) { duplicatesRemoved += 1; continue; }
    seen.add(fingerprint);
    seenIds.add(id);

    records.push({
      id,
      title,
      text,
      language,
      authorization: input.authorization as PreparedCorpusRecord["authorization"],
      sourceUrl,
      attribution: attribution.slice(0, 500),
      ...(input.dossierId?.trim() ? { dossierId: input.dossierId.trim() } : {}),
      ...(input.rightsReview ? { rightsReview: { ...input.rightsReview } } : {}),
      contentFingerprint: fingerprint,
      split: selectSplit(corpusSourceGroupFingerprint(sourceUrl)),
      characterCount: text.length,
    });
  }

  const counts = { train: 0, validation: 0, test: 0 };
  const languages: Record<string, number> = {};
  for (const record of records) {
    counts[record.split] += 1;
    languages[record.language] = (languages[record.language] ?? 0) + 1;
  }
  return { records, rejected, duplicatesRemoved, counts, languages };
}
