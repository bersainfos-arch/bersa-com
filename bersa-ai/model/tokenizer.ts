/**
 * Dependency-free deterministic BPE tokenizer for BERSA-LM.
 * The source-based trainer makes repeated passes over a re-readable corpus,
 * retaining vocabulary statistics rather than every corpus token in memory.
 */
export const BERSA_SPECIAL_TOKENS = ["<pad>", "<unk>", "<bos>", "<eos>"] as const;

export interface BersaBpeMerge {
  readonly left: string;
  readonly right: string;
  readonly result: string;
}

export interface BersaTokenizer {
  readonly tokens: readonly string[];
  readonly merges: readonly BersaBpeMerge[];
  readonly unknownTokenId: number;
  encode(text: string, addBoundaryTokens?: boolean): number[];
  decode(tokenIds: readonly number[], skipBoundaryTokens?: boolean): string;
}

function splitSegments(text: string): string[] {
  return text.normalize("NFC").match(/\s+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function pairKey(left: string, right: string): string {
  return JSON.stringify([left, right]);
}

function applyMerges(segment: string, merges: readonly BersaBpeMerge[]): string[] {
  const symbols = Array.from(segment);
  for (const merge of merges) {
    for (let index = 0; index + 1 < symbols.length;) {
      if (symbols[index] === merge.left && symbols[index + 1] === merge.right) {
        symbols.splice(index, 2, merge.result);
      } else index += 1;
    }
  }
  return symbols;
}

function createTokenizer(tokens: string[], merges: BersaBpeMerge[]): BersaTokenizer {
  const tokenToId = new Map(tokens.map((token, index) => [token, index]));
  const unknownTokenId = tokenToId.get("<unk>")!;
  const encode = (text: string, addBoundaryTokens = false): number[] => {
    const output: number[] = [];
    for (const segment of splitSegments(text)) {
      for (const symbol of applyMerges(segment, merges)) {
        output.push(tokenToId.get(symbol) ?? unknownTokenId);
      }
    }
    return addBoundaryTokens
      ? [tokenToId.get("<bos>")!, ...output, tokenToId.get("<eos>")!]
      : output;
  };
  const decode = (tokenIds: readonly number[], skipBoundaryTokens = true): string => {
    let result = "";
    for (const id of tokenIds) {
      if (!Number.isSafeInteger(id) || id < 0 || id >= tokens.length) {
        throw new Error("Token ID is outside the BERSA tokenizer vocabulary.");
      }
      const token = tokens[id]!;
      if (skipBoundaryTokens && (token === "<pad>" || token === "<bos>" || token === "<eos>")) continue;
      result += token === "<unk>" ? "�" : token;
    }
    return result;
  };
  return { tokens, merges, unknownTokenId, encode, decode };
}

/**
 * Train BPE from a re-readable source. readTexts() is called once to collect
 * base symbols and once per merge to count pairs. The corpus itself is never
 * accumulated in memory. The source must return the same training split each
 * time; validation and test data must not be included.
 */
export function trainBersaTokenizerFromSource(
  readTexts: () => Iterable<string>,
  vocabularyLimit = 32_000,
  maximumPairCandidates = 250_000,
): BersaTokenizer {
  if (!Number.isSafeInteger(vocabularyLimit)
    || vocabularyLimit < BERSA_SPECIAL_TOKENS.length + 1
    || vocabularyLimit > 100_000) {
    throw new Error("Tokenizer vocabulary limit is outside the supported range.");
  }
  if (!Number.isSafeInteger(maximumPairCandidates) || maximumPairCandidates < 1) {
    throw new Error("Tokenizer pair-candidate memory limit must be a positive integer.");
  }

  const baseSymbols = new Set<string>();
  let hasText = false;
  for (const text of readTexts()) {
    if (typeof text !== "string") throw new Error("Tokenizer source must yield text strings.");
    hasText ||= text.length > 0;
    for (const segment of splitSegments(text)) {
      for (const symbol of Array.from(segment)) baseSymbols.add(symbol);
    }
  }
  if (!hasText || baseSymbols.size === 0) {
    throw new Error("Tokenizer training requires at least one text symbol.");
  }
  if (baseSymbols.size + BERSA_SPECIAL_TOKENS.length > vocabularyLimit) {
    throw new Error("Training corpus contains more distinct base symbols than the tokenizer vocabulary allows.");
  }

  const tokens = [...BERSA_SPECIAL_TOKENS, ...Array.from(baseSymbols).sort()];
  const tokenSet = new Set(tokens);
  const merges: BersaBpeMerge[] = [];

  while (tokens.length < vocabularyLimit) {
    const counts = new Map<string, { left: string; right: string; count: number }>();
    for (const text of readTexts()) {
      for (const segment of splitSegments(text)) {
        const symbols = applyMerges(segment, merges);
        for (let index = 0; index + 1 < symbols.length; index += 1) {
          const left = symbols[index]!;
          const right = symbols[index + 1]!;
          const key = pairKey(left, right);
          const current = counts.get(key);
          if (current) current.count += 1;
          else {
            if (counts.size >= maximumPairCandidates) {
              throw new Error("Tokenizer pair statistics exceeded the configured memory limit; increase the limit or reduce the training corpus.");
            }
            counts.set(key, { left, right, count: 1 });
          }
        }
      }
    }

    let best: { left: string; right: string; count: number } | undefined;
    for (const candidate of counts.values()) {
      if (candidate.count < 2) continue;
      if (!best || candidate.count > best.count
        || (candidate.count === best.count
          && pairKey(candidate.left, candidate.right) < pairKey(best.left, best.right))) {
        best = candidate;
      }
    }
    if (!best) break;
    const result = best.left + best.right;
    if (tokenSet.has(result)) break;
    merges.push({ left: best.left, right: best.right, result });
    tokens.push(result);
    tokenSet.add(result);
  }

  let unusedIndex = 0;
  while (tokens.length < vocabularyLimit) {
    const unusedToken = `<unused_${unusedIndex}>`;
    unusedIndex += 1;
    if (!tokenSet.has(unusedToken)) {
      tokens.push(unusedToken);
      tokenSet.add(unusedToken);
    }
  }
  return createTokenizer(tokens, merges);
}

/** Convenience wrapper for callers that already hold a small corpus in memory. */
export function trainBersaTokenizer(
  texts: readonly string[],
  vocabularyLimit = 32_000,
): BersaTokenizer {
  return trainBersaTokenizerFromSource(() => texts, vocabularyLimit);
}

/**
 * Async counterpart for durable stores. Reopens the source for every BPE
 * pass and retains only base symbols, the vocabulary and bounded pair counts.
 * Validation/test splits must never be yielded by readTrainingTexts().
 */
export interface BersaTokenizerTrainingCheckpoint {
  readonly formatVersion: 1;
  readonly corpusFingerprint: string;
  readonly vocabularyLimit: number;
  readonly merges: readonly BersaBpeMerge[];
}
export interface BersaTokenizerSegmentFrequency {
  readonly segment: string;
  readonly frequency: number;
}
export interface BersaTokenizerCheckpointAdapter {
  load(): Promise<BersaTokenizerTrainingCheckpoint | null>;
  save(checkpoint: BersaTokenizerTrainingCheckpoint): Promise<void>;
  loadStatistics?(corpusFingerprint: string, maximumUniqueSegments: number): Promise<readonly BersaTokenizerSegmentFrequency[] | null>;
  saveStatistics?(corpusFingerprint: string, entries: readonly BersaTokenizerSegmentFrequency[]): Promise<void>;
}

export interface BersaAsyncTokenizerOptions {
  readonly vocabularyLimit?: number;
  readonly maximumPairCandidates?: number;
  readonly maximumUniqueSegments?: number;
}

/**
 * Frequency-compressed async BPE. The approved corpus is read once to build a
 * bounded map of distinct pre-tokenized segments. Subsequent merge rounds
 * count weighted pairs over that map instead of reopening every document.
 * This trades bounded segment-frequency memory for dramatically less corpus
 * I/O. It fails closed if either configured memory ceiling is reached.
 */
export async function trainBersaTokenizerFromAsyncSource(
  readTrainingTexts: () => AsyncIterable<string>,
  vocabularyLimit = 32_000,
  maximumPairCandidates = 250_000,
  maximumUniqueSegments = 500_000,
  checkpoint?: BersaTokenizerCheckpointAdapter,
  sourceFingerprint?: string,
): Promise<BersaTokenizer> {
  if (!Number.isSafeInteger(vocabularyLimit)
    || vocabularyLimit < BERSA_SPECIAL_TOKENS.length + 1
    || vocabularyLimit > 100_000) {
    throw new Error("Tokenizer vocabulary limit is outside the supported range.");
  }
  if (!Number.isSafeInteger(maximumPairCandidates) || maximumPairCandidates < 1
    || !Number.isSafeInteger(maximumUniqueSegments) || maximumUniqueSegments < 1) {
    throw new Error("Tokenizer memory limits must be positive integers.");
  }

  const segmentFrequencies = new Map<string, number>();
  const baseSymbols = new Set<string>();
  let hasText = false;
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  const cachedStatistics = sourceFingerprint
    ? await checkpoint?.loadStatistics?.(sourceFingerprint, maximumUniqueSegments)
    : null;
  if (cachedStatistics) {
    if (cachedStatistics.length > maximumUniqueSegments) {
      throw new Error("Persisted tokenizer statistics exceed the configured segment limit.");
    }
    for (const entry of cachedStatistics) {
      if (!entry || typeof entry.segment !== "string" || !entry.segment
        || !Number.isSafeInteger(entry.frequency) || entry.frequency < 1
        || segmentFrequencies.has(entry.segment)) {
        throw new Error("Persisted tokenizer segment statistics are invalid.");
      }
      segmentFrequencies.set(entry.segment, entry.frequency);
      for (const symbol of Array.from(entry.segment)) baseSymbols.add(symbol);
    }
    hasText = segmentFrequencies.size > 0;
  } else {
    for await (const text of readTrainingTexts()) {
      if (typeof text !== "string") throw new Error("Tokenizer source must yield text strings.");
      hasText ||= text.length > 0;
      const framedText = String(text.length) + ':' + text + String.fromCharCode(0);
      for (let index = 0; index < framedText.length; index += 1) {
        const code = framedText.charCodeAt(index);
        hashA = Math.imul(hashA ^ code, 0x01000193) >>> 0;
        hashB = Math.imul(hashB ^ (code + index), 0x85ebca6b) >>> 0;
      }
      for (const segment of splitSegments(text)) {
        const frequency = segmentFrequencies.get(segment);
        if (frequency !== undefined) {
          if (frequency >= Number.MAX_SAFE_INTEGER) throw new Error("Tokenizer segment frequency overflow.");
          segmentFrequencies.set(segment, frequency + 1);
        } else {
          if (segmentFrequencies.size >= maximumUniqueSegments) {
            throw new Error("Tokenizer unique-segment statistics exceeded the configured memory limit.");
          }
          segmentFrequencies.set(segment, 1);
        }
        for (const symbol of Array.from(segment)) baseSymbols.add(symbol);
      }
    }
  }
  if (!hasText || baseSymbols.size === 0) {
    throw new Error("Tokenizer training requires at least one text symbol.");
  }
  if (baseSymbols.size + BERSA_SPECIAL_TOKENS.length > vocabularyLimit) {
    throw new Error("Training corpus contains more distinct base symbols than the tokenizer vocabulary allows.");
  }

  const tokens = [...BERSA_SPECIAL_TOKENS, ...Array.from(baseSymbols).sort()];
  const tokenSet = new Set(tokens);
  const corpusFingerprint = sourceFingerprint ?? (hashA.toString(16).padStart(8, '0') + hashB.toString(16).padStart(8, '0'));
  if (!cachedStatistics && checkpoint?.saveStatistics) {
    await checkpoint.saveStatistics(corpusFingerprint, [...segmentFrequencies].map(([segment, frequency]) => ({ segment, frequency })));
  }
  const saved = await checkpoint?.load();
  if (saved && (saved.formatVersion !== 1 || saved.corpusFingerprint !== corpusFingerprint
    || saved.vocabularyLimit !== vocabularyLimit || !Array.isArray(saved.merges))) {
    throw new Error('Tokenizer checkpoint does not match the current approved training corpus.');
  }
  const merges: BersaBpeMerge[] = [];
  for (const merge of saved?.merges ?? []) {
    if (!merge || typeof merge.left !== 'string' || typeof merge.right !== 'string'
      || merge.result !== merge.left + merge.right || !tokenSet.has(merge.left)
      || !tokenSet.has(merge.right) || tokenSet.has(merge.result)) {
      throw new Error('Tokenizer checkpoint contains an invalid BPE merge.');
    }
    merges.push({ left: merge.left, right: merge.right, result: merge.result });
    tokens.push(merge.result);
    tokenSet.add(merge.result);
  }
  if (tokens.length > vocabularyLimit) throw new Error('Tokenizer checkpoint exceeds the vocabulary limit.');

  // Apply restored merges once, then update each segment only with the newly
  // selected merge. Replaying the entire merge history on every BPE round was
  // quadratic in merge count and made real-corpus tokenizer preparation slow.
  const segmentStates: Array<{ symbols: string[]; frequency: number }> = [];
  for (const [segment, frequency] of segmentFrequencies) {
    segmentStates.push({ symbols: applyMerges(segment, merges), frequency });
  }
  // The mutable symbol arrays now replace the full segment-string map.
  segmentFrequencies.clear();
  while (tokens.length < vocabularyLimit) {
    const counts = new Map<string, { left: string; right: string; count: number }>();
    for (const state of segmentStates) {
      const symbols = state.symbols;
      for (let index = 0; index + 1 < symbols.length; index += 1) {
        const left = symbols[index]!;
        const right = symbols[index + 1]!;
        const key = pairKey(left, right);
        const current = counts.get(key);
        if (current) current.count += state.frequency;
        else {
          if (counts.size >= maximumPairCandidates) {
            throw new Error("Tokenizer pair statistics exceeded the configured memory limit.");
          }
          counts.set(key, { left, right, count: state.frequency });
        }
      }
    }
    let best: { left: string; right: string; count: number } | undefined;
    for (const candidate of counts.values()) {
      if (candidate.count < 2) continue;
      if (!best || candidate.count > best.count
        || (candidate.count === best.count
          && pairKey(candidate.left, candidate.right) < pairKey(best.left, best.right))) {
        best = candidate;
      }
    }
    if (!best) break;
    const result = best.left + best.right;
    if (tokenSet.has(result)) break;
    merges.push({ left: best.left, right: best.right, result });
    tokens.push(result);
    tokenSet.add(result);

    // One left-to-right pass per unique segment applies only this merge.
    for (const state of segmentStates) {
      const symbols = state.symbols;
      let read = 0;
      let write = 0;
      while (read < symbols.length) {
        if (read + 1 < symbols.length
          && symbols[read] === best.left && symbols[read + 1] === best.right) {
          symbols[write++] = result;
          read += 2;
        } else {
          symbols[write++] = symbols[read]!;
          read += 1;
        }
      }
      symbols.length = write;
    }
    if (checkpoint && merges.length % 25 === 0) {
      await checkpoint.save({ formatVersion: 1, corpusFingerprint, vocabularyLimit, merges: [...merges] });
    }
  }
  await checkpoint?.save({ formatVersion: 1, corpusFingerprint, vocabularyLimit, merges: [...merges] });
  let unusedIndex = 0;
  while (tokens.length < vocabularyLimit) {
    const unusedToken = `<unused_${unusedIndex}>`;
    unusedIndex += 1;
    if (!tokenSet.has(unusedToken)) {
      tokens.push(unusedToken);
      tokenSet.add(unusedToken);
    }
  }
  return createTokenizer(tokens, merges);
}
