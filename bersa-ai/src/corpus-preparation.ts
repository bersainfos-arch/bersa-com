import { BERSA_MAX_DOCUMENT_CHARACTERS } from "../model/document-limits";
/**
 * BERSA IA — explicit, provenance-preserving corpus preparation.
 *
 * This module prepares traceable, technically valid text records for training.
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

export interface BersaCorpusSourceMetadata {
  originalTitle?: string;
  language?: string;
  authors?: string[];
  publicationDate?: string;
  doi?: string;
  abstract?: string;
  metadataText?: string;
  provider?: string;
  sourceExcerpt?: string;
  publisher?: string;
  finalUrl?: string;
  mediaType?: string;
  format?: string;
  pageCount?: number;
  wordCount?: number;
  paragraphCount?: number;
  extractedCharacters?: number;
  extractionMethod?: string;
  extractionPending?: boolean;
  ocrPagesScanned?: number;
  ocrPartial?: boolean;
  extractionWarnings?: string[];
  sourceByteLength?: number;
  sha256?: string;
  originalSha256?: string;
  acquisitionMethod?: string;
  capturedAt?: string;
  requestedUrl?: string;
  originalFileName?: string;
  documentId?: string;
  candidateId?: string;
  quarantineDocumentId?: string;
}

export interface CorpusInputRecord {
  id: string;
  title: string;
  text: string;
  language: string;
  authorization: CorpusAuthorization;
  sourceUrl?: string;
  attribution?: string;
  /** Full extraction and provenance metadata retained with the training record. */
  sourceMetadata?: BersaCorpusSourceMetadata;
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
  authorization: CorpusAuthorization;
  sourceUrl?: string;
  attribution?: string;
  sourceMetadata?: BersaCorpusSourceMetadata;
  dossierId?: string;
  /** Optional legacy metadata; never required for corpus admission. */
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

const BERSA_FRENCH_STOPWORDS = new Set([
  "le", "la", "les", "de", "des", "du", "un", "une", "et", "est", "sont", "dans", "pour",
  "avec", "sur", "par", "au", "aux", "qui", "que", "ce", "cette", "ces", "mais", "donc",
  "ainsi", "nous", "vous", "leur", "leurs", "il", "elle", "ils", "elles", "ont", "était",
  "être", "avoir", "sans", "entre", "lorsque", "selon", "peut", "doit", "notamment",
  "plus", "moins", "où", "dont", "notre", "votre", "son", "sa", "ses", "tout", "tous",
  "toute", "toutes", "chaque", "aucun", "alors", "après", "avant", "comme", "cela", "fait",
  "faire", "été", "étude", "recherche", "données", "scientifique", "cadre", "article",
  // Frequent French function words and inflections found in legal and academic prose.
  "en", "y", "on", "se", "ne", "pas", "ni", "or", "car", "ou", "où", "quoi", "ceci", "ça",
  "me", "te", "moi", "toi", "soi", "lui", "eux", "celle", "celui", "celles", "ceux",
  "mon", "ma", "mes", "ton", "ta", "tes", "nos", "vos", "notre", "votre",
  "lequel", "laquelle", "lesquels", "lesquelles", "auquel", "auxquels", "auxquelles",
  "duquel", "desquels", "desquelles", "quand", "comment", "pourquoi", "combien",
  "parce", "puisque", "quoique", "tandis", "pendant", "depuis", "durant", "jusque",
  "jusqu", "dès", "vers", "chez", "parmi", "contre", "auprès", "sous", "devant", "derrière",
  "cependant", "toutefois", "néanmoins", "également", "aussi", "même", "mêmes",
  "plusieurs", "certains", "certaines", "certaine", "certains", "aucune", "aucunes",
  "tel", "telle", "tels", "telles", "autre", "autres", "chaque", "chacun", "chacune",
  "peu", "beaucoup", "assez", "très", "trop", "encore", "déjà", "toujours", "jamais",
  "souvent", "parfois", "presque", "seulement", "notamment", "notamment", "effectivement",
  "sera", "seront", "serait", "seraient", "serais", "serions", "soit", "soient",
  "avait", "avaient", "aurait", "aura", "auront", "avons", "avez", "ai", "as", "a",
  "étant", "étaient", "étais", "étions", "êtes", "sommes", "serons", "fut", "furent",
  "peuvent", "pouvez", "pouvons", "devrait", "devraient", "devront", "doivent", "devons",
  "faites", "fais", "faisait", "faisaient", "faisons", "faisant",
]);
const BERSA_ENGLISH_STOPWORDS = new Set([
  "the", "of", "and", "is", "are", "for", "with", "that", "this", "by", "from", "on", "as",
  "to", "in", "be", "have", "has", "not", "but", "which", "these", "those", "their", "they",
  "was", "were", "an", "or", "at", "it", "its", "can", "will", "would", "should", "more",
  "than", "such", "between", "within", "without", "there", "therefore", "because", "may",
  "must", "also", "research", "study", "scientific", "data", "into", "through", "after",
  "before", "while", "where", "when", "who", "whose", "been", "being", "had", "does", "did",
  "using", "used", "other", "some", "any", "each", "all", "one", "both", "most", "many",
]);

/** Conservative local language tagging for extracted documents; uncertain text stays "und". */
export function detectBersaDocumentLanguage(value: string): "fr" | "en" | "und" {
  if (typeof value !== "string" || !value.trim()) return "und";
  const sample = value.normalize("NFC").slice(0, 120_000).toLocaleLowerCase();
  const words = sample.match(/[\p{L}]+/gu) ?? [];
  if (words.length < 30) return "und";
  let french = 0;
  let english = 0;
  for (const word of words) {
    if (BERSA_FRENCH_STOPWORDS.has(word)) french += 1;
    if (BERSA_ENGLISH_STOPWORDS.has(word)) english += 1;
  }
  const ranked = french >= english
    ? { language: "fr" as const, best: french, other: english }
    : { language: "en" as const, best: english, other: french };
  if (ranked.best < 6 || ranked.best / words.length < 0.04 || ranked.best < ranked.other * 1.25 + 2) {
    return "und";
  }
  return ranked.language;
}
export function normalizeCorpusText(value: string): string {
  return value.normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    // PDF extractors commonly use form-feed as a legitimate page separator.
    .replace(/\f/g, "\n")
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
  if (/[\u0001-\u0008\u000B\u000E-\u001F\u007F]/.test(value)) return true;
  if (/(.)\1{23,}/su.test(value)) return true;
  // Repeated headers, footers and section labels are common in long legal
  // and academic documents. They are not corruption by themselves: rejecting
  // them discarded otherwise complete source files and their training text.
  return false;
}

function validLanguage(value: string): boolean {
  // "und" is the valid BCP 47 language subtag for undetermined language.
  // Source ingestion must preserve such documents rather than rejecting them
  // merely because upstream metadata did not identify a language.
  return /^(?:und|[a-z]{2,3}(?:-[A-Z]{2})?)$/.test(value.trim());
}

/**
 * Prepares complete, traceable documents for BERSA-LM. Rights-review evidence
 * is retained when supplied, but is not an admission or training prerequisite.
 */
export function prepareTrainingCorpus(
  inputs: readonly CorpusInputRecord[],
  maxCharactersPerRecord = BERSA_MAX_DOCUMENT_CHARACTERS,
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
    // Preserve extracted wording, accents and page boundaries. A form-feed is a
    // PDF page separator rather than damaged content, so represent it as a newline.
    const text = typeof input.text === "string" ? input.text.replace(/\f/g, "\n") : "";
    const language = input.language.trim();

    if (!id) { rejected.push({ id: "(sans identifiant)", reason: "Identifiant absent." }); continue; }
    if (!input.includeInTraining) { rejected.push({ id, reason: "Inclusion dans l'entraînement non autorisée explicitement." }); continue; }
    if (!title || text.trim().length < 40) { rejected.push({ id, reason: "Titre absent ou texte trop court (minimum 40 caractères)." }); continue; }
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
      ...(input.sourceMetadata ? {
        sourceMetadata: {
          ...input.sourceMetadata,
          ...(Array.isArray(input.sourceMetadata.authors) ? { authors: [...input.sourceMetadata.authors] } : {}),
          ...(Array.isArray(input.sourceMetadata.extractionWarnings) ? { extractionWarnings: [...input.sourceMetadata.extractionWarnings] } : {}),
        },
      } : {}),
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
