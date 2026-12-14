/**
 * Counts lexical words consistently across drafts and final exports.
 * Apostrophized and hyphenated compounds count as one word (e.g. "l'État",
 * "rendez-vous"). Punctuation and isolated symbols do not count.
 */
const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+(?:[’'\-‐‑‒–][\p{L}\p{M}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return [...text.matchAll(WORD_PATTERN)].length;
}

export interface WordTarget {
  requested: number;
  actual: number;
  remaining: number;
  completion: number;
  withinTolerance: boolean;
}

export function assessWordTarget(
  text: string,
  requested: number,
  toleranceRatio = 0.02,
): WordTarget {
  const actual = countWords(text);
  const safeTarget = Math.max(0, Math.floor(requested));
  const tolerance = Math.ceil(safeTarget * Math.max(0, toleranceRatio));
  return {
    requested: safeTarget,
    actual,
    remaining: Math.max(0, safeTarget - actual),
    completion: safeTarget === 0 ? 100 : Math.min(100, Math.round((actual / safeTarget) * 100)),
    withinTolerance: safeTarget === 0 || Math.abs(actual - safeTarget) <= tolerance,
  };
}
