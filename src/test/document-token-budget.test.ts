import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_GENERATION_CHUNK_WORDS,
  ESTIMATED_TOKENS_PER_WORD,
  MAX_DOCUMENT_OUTPUT_TOKENS,
  MAX_DOCUMENT_OUTPUT_WORDS,
  estimateDocumentTokensFromWords,
} from '@/lib/redaction-center/academic-prompts';

describe('long document token budget', () => {
  it('sets a 262144-token estimated ceiling for a complete document', () => {
    expect(MAX_DOCUMENT_OUTPUT_TOKENS).toBe(262_144);
    expect(estimateDocumentTokensFromWords(MAX_DOCUMENT_OUTPUT_WORDS)).toBeLessThanOrEqual(MAX_DOCUMENT_OUTPUT_TOKENS);
    expect(estimateDocumentTokensFromWords(MAX_DOCUMENT_OUTPUT_WORDS + 1)).toBeGreaterThan(MAX_DOCUMENT_OUTPUT_TOKENS);
  });

  it('keeps long documents chunked instead of requesting the whole thesis in one response', () => {
    expect(DOCUMENT_GENERATION_CHUNK_WORDS).toBe(1_600);
    expect(estimateDocumentTokensFromWords(50_000)).toBe(Math.ceil(50_000 * ESTIMATED_TOKENS_PER_WORD));
  });

  it('rejects invalid word counts', () => {
    expect(() => estimateDocumentTokensFromWords(-1)).toThrow();
    expect(() => estimateDocumentTokensFromWords(Number.NaN)).toThrow();
  });
});
