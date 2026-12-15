/**
 * Dependency-free deterministic BPE tokenizer for BERSA-LM.
 * Training is performed only from the text explicitly supplied by the caller.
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

export function trainBersaTokenizer(texts: readonly string[], vocabularyLimit = 32_000): BersaTokenizer {
  if (!Number.isSafeInteger(vocabularyLimit)
    || vocabularyLimit < BERSA_SPECIAL_TOKENS.length + 1
    || vocabularyLimit > 100_000) {
    throw new Error("Tokenizer vocabulary limit is outside the supported range.");
  }
  const sequences = texts.flatMap((text) => splitSegments(text).map((segment) => Array.from(segment)));
  const baseSymbols = new Set<string>();
  for (const sequence of sequences) for (const symbol of sequence) baseSymbols.add(symbol);
  if (baseSymbols.size === 0) throw new Error("Tokenizer training requires at least one text symbol.");

  if (baseSymbols.size + BERSA_SPECIAL_TOKENS.length > vocabularyLimit) {
    throw new Error("Training corpus contains more distinct base symbols than the tokenizer vocabulary allows.");
  }
  const tokens = [...BERSA_SPECIAL_TOKENS, ...Array.from(baseSymbols).sort()];
  const tokenSet = new Set(tokens);
  const merges: BersaBpeMerge[] = [];

  while (tokens.length < vocabularyLimit) {
    const counts = new Map<string, { left: string; right: string; count: number }>();
    for (const sequence of sequences) {
      for (let index = 0; index + 1 < sequence.length; index += 1) {
        const left = sequence[index]!;
        const right = sequence[index + 1]!;
        const key = pairKey(left, right);
        const current = counts.get(key);
        if (current) current.count += 1;
        else counts.set(key, { left, right, count: 1 });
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
    if (tokenSet.has(result)) {
      // A duplicate merge result cannot add vocabulary capacity; stop deterministically.
      break;
    }
    merges.push({ left: best.left, right: best.right, result });
    tokens.push(result);
    tokenSet.add(result);

    for (const sequence of sequences) {
      for (let index = 0; index + 1 < sequence.length;) {
        if (sequence[index] === best.left && sequence[index + 1] === best.right) {
          sequence.splice(index, 2, result);
        } else {
          index += 1;
        }
      }
    }
  }

  // Reserve stable unused IDs so the tokenizer can match the model's fixed vocabulary size.
  let unusedIndex = 0;
  while (tokens.length < vocabularyLimit) {
    const unusedToken = `<unused_${unusedIndex}>`;
    unusedIndex += 1;
    if (!tokenSet.has(unusedToken)) {
      tokens.push(unusedToken);
      tokenSet.add(unusedToken);
    }
  }

  const tokenToId = new Map(tokens.map((token, index) => [token, index]));
  const unknownTokenId = tokenToId.get("<unk>")!;
  const encode = (text: string, addBoundaryTokens = false): number[] => {
    const output: number[] = [];
    for (const segment of splitSegments(text)) {
      let symbols = Array.from(segment);
      for (const merge of merges) {
        for (let index = 0; index + 1 < symbols.length;) {
          if (symbols[index] === merge.left && symbols[index + 1] === merge.right) {
            symbols.splice(index, 2, merge.result);
          } else {
            index += 1;
          }
        }
      }
      for (const symbol of symbols) output.push(tokenToId.get(symbol) ?? unknownTokenId);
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
