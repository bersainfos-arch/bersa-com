/** Long-document sizing for BERSA AI. One A4 page is estimated at 500 words. */
export const WORDS_PER_ESTIMATED_PAGE = 500;
export const MIN_DOCUMENT_WORDS = 300;
export const MAX_DOCUMENT_WORDS = 150_000;
export const TARGET_WORDS_PER_SECTION = 1_400;
export const MAX_WORDS_PER_SECTION = 1_650;

export function clampDocumentWords(value: number): number {
  if (!Number.isFinite(value)) return MIN_DOCUMENT_WORDS;
  return Math.min(MAX_DOCUMENT_WORDS, Math.max(MIN_DOCUMENT_WORDS, Math.floor(value)));
}

export function estimateDocumentPages(words: number): number {
  return Math.max(1, Math.ceil(clampDocumentWords(words) / WORDS_PER_ESTIMATED_PAGE));
}

export function requiredDocumentSections(words: number): number {
  return Math.max(2, Math.ceil(clampDocumentWords(words) / TARGET_WORDS_PER_SECTION));
}

/** Keeps each model request below the practical output ceiling while scaling to hundreds of pages. */
export function targetWordsForNextSection(
  totalWords: number,
  wordsAlreadyWritten: number,
  remainingSections: number,
): number {
  const remainingWords = Math.max(0, clampDocumentWords(totalWords) - wordsAlreadyWritten);
  if (!remainingWords || remainingSections <= 0) return 0;
  return Math.min(remainingWords, Math.max(250, Math.min(MAX_WORDS_PER_SECTION, Math.ceil(remainingWords / remainingSections))));
}
