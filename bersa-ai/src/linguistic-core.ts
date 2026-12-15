/**
 * BERSA IA — deterministic linguistic primitives.
 *
 * This is preprocessing infrastructure for a future BERSA-owned model.
 * It is not a neural network, a trained model, or semantic understanding.
 */

export type LinguisticTokenKind = "word" | "number" | "punctuation";

export interface LinguisticToken {
  text: string;
  normalized: string;
  kind: LinguisticTokenKind;
  start: number;
  end: number;
}

export interface VocabularyEntry {
  id: number;
  token: string;
  frequency: number;
}

export interface Vocabulary {
  version: 1;
  entries: VocabularyEntry[];
  unknownTokenId: number;
}

const RESERVED = ["<pad>", "<unk>", "<bos>", "<eos>"] as const;
const TOKEN_PATTERN = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\p{N}+(?:[.,]\p{N}+)*|[^\s]/gu;

/** Normalize accents and case without changing the original display text. */
export function normalizeLinguisticToken(value: string): string {
  return value.toLocaleLowerCase("und").normalize("NFKC")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[’]/g, "'");
}

/** Tokenize text while retaining source offsets for later corpus annotation. */
export function tokenizeLinguisticText(input: string): LinguisticToken[] {
  const tokens: LinguisticToken[] = [];
  for (const match of input.matchAll(TOKEN_PATTERN)) {
    const text = match[0];
    const start = match.index ?? 0;
    const normalized = normalizeLinguisticToken(text);
    const kind: LinguisticTokenKind = /^[\p{L}\p{M}]/u.test(text)
      ? "word"
      : /^\p{N}/u.test(text) ? "number" : "punctuation";
    tokens.push({ text, normalized, kind, start, end: start + text.length });
  }
  return tokens;
}

/** Build a reproducible frequency vocabulary from explicitly supplied corpus texts. */
export function buildVocabulary(texts: readonly string[], maxEntries = 20_000): Vocabulary {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const token of tokenizeLinguisticText(text)) {
      if (token.kind === "punctuation" || !token.normalized) continue;
      counts.set(token.normalized, (counts.get(token.normalized) ?? 0) + 1);
    }
  }
  const capacity = Math.max(RESERVED.length, Math.min(100_000, Math.floor(maxEntries)));
  const learned = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "und"))
    .slice(0, capacity - RESERVED.length);
  const entries: VocabularyEntry[] = [
    ...RESERVED.map((token, id) => ({ id, token, frequency: 0 })),
    ...learned.map(([token, frequency], index) => ({ id: index + RESERVED.length, token, frequency })),
  ];
  return { version: 1, entries, unknownTokenId: 1 };
}

/** Encode text with a supplied vocabulary; unseen tokens map to <unk>. */
export function encodeLinguisticText(text: string, vocabulary: Vocabulary): number[] {
  const ids = new Map(vocabulary.entries.map((entry) => [entry.token, entry.id]));
  return tokenizeLinguisticText(text)
    .filter((token) => token.kind !== "punctuation")
    .map((token) => ids.get(token.normalized) ?? vocabulary.unknownTokenId);
}
