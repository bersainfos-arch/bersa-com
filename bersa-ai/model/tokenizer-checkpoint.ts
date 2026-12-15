/**
 * Portable tokenizer artifact for BERSA-LM.
 * Preserves vocabulary IDs and merge order so inference reproduces training tokenization.
 */
import { BERSA_SPECIAL_TOKENS, type BersaBpeMerge, type BersaTokenizer } from "./tokenizer";
import { computeBersaSha256, type BersaArtifactStore } from "./artifact-store";

export interface BersaTokenizerSnapshot {
  readonly formatVersion: 1;
  readonly tokens: readonly string[];
  readonly merges: readonly BersaBpeMerge[];
}

export function encodeBersaTokenizer(tokenizer: BersaTokenizer): Uint8Array {
  const snapshot: BersaTokenizerSnapshot = {
    formatVersion: 1,
    tokens: tokenizer.tokens,
    merges: tokenizer.merges,
  };
  return new TextEncoder().encode(JSON.stringify(snapshot));
}

export function decodeBersaTokenizer(bytes: Uint8Array): BersaTokenizer {
  let snapshot: BersaTokenizerSnapshot;
  try {
    snapshot = JSON.parse(new TextDecoder().decode(bytes)) as BersaTokenizerSnapshot;
  } catch {
    throw new Error("BERSA tokenizer artifact is not valid JSON.");
  }
  if (!snapshot || typeof snapshot !== "object" || snapshot.formatVersion !== 1
    || !Array.isArray(snapshot.tokens) || !Array.isArray(snapshot.merges)) {
    throw new Error("Unsupported BERSA tokenizer artifact format.");
  }
  if (snapshot.tokens.length < BERSA_SPECIAL_TOKENS.length + 1
    || BERSA_SPECIAL_TOKENS.some((token, index) => snapshot.tokens[index] !== token)) {
    throw new Error("BERSA tokenizer artifact is missing its reserved tokens.");
  }
  if (snapshot.tokens.some((token) => typeof token !== "string" || token.length === 0)
    || new Set(snapshot.tokens).size !== snapshot.tokens.length) {
    throw new Error("BERSA tokenizer vocabulary contains invalid or duplicate tokens.");
  }

  const baseSymbols = snapshot.tokens.slice(BERSA_SPECIAL_TOKENS.length)
    .filter((token) => Array.from(token).length === 1);
  const mergeStart = BERSA_SPECIAL_TOKENS.length + baseSymbols.length;
  if (mergeStart + snapshot.merges.length > snapshot.tokens.length
    || snapshot.tokens.slice(mergeStart + snapshot.merges.length)
      .some((token, index) => token !== `<unused_${index}>`)) {
    throw new Error("BERSA tokenizer vocabulary layout is inconsistent.");
  }
  if (snapshot.tokens.slice(BERSA_SPECIAL_TOKENS.length, mergeStart).some((token) =>
    Array.from(token).length !== 1)) {
    throw new Error("BERSA tokenizer base vocabulary must contain single Unicode symbols.");
  }
  const known = new Set(baseSymbols);
  const mergePairs = new Set<string>();
  for (let index = 0; index < snapshot.merges.length; index += 1) {
    const merge = snapshot.merges[index] as BersaBpeMerge | null;
    if (!merge || typeof merge.left !== "string" || typeof merge.right !== "string"
      || typeof merge.result !== "string" || merge.result !== merge.left + merge.right
      || !known.has(merge.left) || !known.has(merge.right)
      || snapshot.tokens[mergeStart + index] !== merge.result) {
      throw new Error("BERSA tokenizer merge table is inconsistent.");
    }
    const pair = JSON.stringify([merge.left, merge.right]);
    if (mergePairs.has(pair)) throw new Error("BERSA tokenizer merge table contains duplicate pairs.");
    mergePairs.add(pair);
    known.add(merge.result);
  }

  const tokens = [...snapshot.tokens];
  const merges = snapshot.merges.map((merge) => ({ ...merge }));
  const tokenToId = new Map(tokens.map((token, index) => [token, index]));
  const unknownTokenId = tokenToId.get("<unk>")!;
  const encode = (text: string, addBoundaryTokens = false): number[] => {
    const segments = text.normalize("NFC").match(/\s+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]+/gu) ?? [];
    const output: number[] = [];
    for (const segment of segments) {
      const symbols = Array.from(segment);
      for (const merge of merges) {
        for (let index = 0; index + 1 < symbols.length;) {
          if (symbols[index] === merge.left && symbols[index + 1] === merge.right) {
            symbols.splice(index, 2, merge.result);
          } else index += 1;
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


/** Publishes the tokenizer beside a model artifact before version registration. */
export async function writeBersaTokenizerArtifact(
  store: BersaArtifactStore,
  prefixValue: string,
  tokenizer: BersaTokenizer,
): Promise<string> {
  const prefix = prefixValue.replace(/^\\/+|\\/+$/g, "");
  if (!prefix || prefix.includes("..") || prefix.includes("\\\\")) {
    throw new Error("Invalid BERSA tokenizer artifact prefix.");
  }
  const bytes = encodeBersaTokenizer(tokenizer);
  const key = `${prefix}/tokenizer.json`;
  await store.put(key, bytes, {
    "content-type": "application/json",
    "bersa-format": "tokenizer-v1",
  });

  const manifestKey = `${prefix}/manifest.json`;
  const manifestBytes = await store.get(manifestKey);
  if (!manifestBytes) throw new Error("Cannot seal a BERSA bundle without its model manifest.");
  let manifest: { modelName?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as typeof manifest;
  } catch {
    throw new Error("Cannot seal a BERSA bundle with an invalid model manifest.");
  }
  if (manifest.version !== 2 || typeof manifest.modelName !== "string" || !manifest.modelName.trim()) {
    throw new Error("Cannot seal a BERSA bundle without a valid SHA-256 protected model manifest.");
  }
  const integrity = {
    format: "BERSA-BUNDLE-INTEGRITY",
    version: 1,
    modelName: manifest.modelName,
    createdAt: new Date().toISOString(),
    manifestSha256: await computeBersaSha256(manifestBytes),
    tokenizerSha256: await computeBersaSha256(bytes),
  };
  await store.put(`${prefix}/bundle-integrity.json`, new TextEncoder().encode(JSON.stringify(integrity)), {
    "content-type": "application/json",
    "bersa-format": "bundle-integrity-v1",
  });
  return key;
}
