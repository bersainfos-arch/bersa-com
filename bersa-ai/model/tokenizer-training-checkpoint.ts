/**
 * Durable, versioned BERSA tokenizer-training checkpoint adapter.
 * The checkpoint is scoped to a caller-provided artifact prefix and is
 * rejected when the training corpus fingerprint or vocabulary target changes.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type {
  BersaTokenizerCheckpointAdapter,
  BersaTokenizerTrainingCheckpoint,
  BersaTokenizerSegmentFrequency,
} from "./tokenizer";

const TOKENIZER_CORPUS_FINGERPRINT = /^[0-9a-f]{16}(?::chat-format-v1)?$/;

function validateCheckpoint(value: unknown): BersaTokenizerTrainingCheckpoint {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA tokenizer training checkpoint.");
  const checkpoint = value as BersaTokenizerTrainingCheckpoint;
  if (checkpoint.formatVersion !== 1
    || typeof checkpoint.corpusFingerprint !== "string"
    || !TOKENIZER_CORPUS_FINGERPRINT.test(checkpoint.corpusFingerprint)
    || !Number.isSafeInteger(checkpoint.vocabularyLimit)
    || checkpoint.vocabularyLimit < 5
    || !Array.isArray(checkpoint.merges)) {
    throw new Error("Unsupported BERSA tokenizer training checkpoint.");
  }
  for (const merge of checkpoint.merges) {
    if (!merge || typeof merge.left !== "string" || typeof merge.right !== "string"
      || typeof merge.result !== "string" || merge.result !== merge.left + merge.right) {
      throw new Error("BERSA tokenizer checkpoint contains an invalid merge.");
    }
  }
  return checkpoint;
}

export function createBersaTokenizerCheckpointAdapter(
  store: BersaArtifactStore,
  prefixValue: string,
): BersaTokenizerCheckpointAdapter {
  const prefix = prefixValue.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.includes("..") || prefix.includes("\\")) {
    throw new Error("Invalid BERSA tokenizer checkpoint prefix.");
  }
  const key = prefix + "/training-checkpoint.json";
  const statisticsPrefix = prefix + "/statistics";
  return {
    async loadStatistics(corpusFingerprint, maximumUniqueSegments) {
      if (!TOKENIZER_CORPUS_FINGERPRINT.test(corpusFingerprint)) throw new Error("Invalid tokenizer statistics fingerprint.");
      const manifestKey = statisticsPrefix + "/" + corpusFingerprint + "/manifest.json";
      const manifestBytes = await store.get(manifestKey);
      if (!manifestBytes) return null;
      let manifest: unknown;
      try { manifest = JSON.parse(new TextDecoder().decode(manifestBytes)); }
      catch { throw new Error("Tokenizer statistics manifest is corrupted."); }
      if (!manifest || typeof manifest !== "object") throw new Error("Invalid tokenizer statistics manifest.");
      const descriptor = manifest as { formatVersion?: number; corpusFingerprint?: string; entryCount?: number; shards?: unknown };
      if (descriptor.formatVersion !== 1 || descriptor.corpusFingerprint !== corpusFingerprint
        || !Number.isSafeInteger(descriptor.entryCount) || (descriptor.entryCount ?? 0) < 1
        || !Array.isArray(descriptor.shards) || descriptor.shards.length < 1
        || (descriptor.entryCount ?? 0) > maximumUniqueSegments) {
        throw new Error("Tokenizer statistics manifest is incompatible with the current limits.");
      }
      const entries: BersaTokenizerSegmentFrequency[] = [];
      for (let index = 0; index < descriptor.shards.length; index += 1) {
        const shard = descriptor.shards[index] as { key?: unknown; count?: unknown };
        const expectedKey = statisticsPrefix + "/" + corpusFingerprint + "/shard-" + String(index).padStart(6, "0") + ".json";
        if (!shard || shard.key !== expectedKey || !Number.isSafeInteger(shard.count) || (shard.count as number) < 1) {
          throw new Error("Tokenizer statistics shard descriptor is invalid.");
        }
        const bytes = await store.get(expectedKey);
        if (!bytes) throw new Error("Tokenizer statistics shard is missing.");
        let parsed: unknown;
        try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
        catch { throw new Error("Tokenizer statistics shard is corrupted."); }
        if (!Array.isArray(parsed) || parsed.length !== shard.count) throw new Error("Tokenizer statistics shard count mismatch.");
        entries.push(...parsed as BersaTokenizerSegmentFrequency[]);
        if (entries.length > maximumUniqueSegments) throw new Error("Tokenizer statistics exceed the configured segment limit.");
      }
      if (entries.length !== descriptor.entryCount) throw new Error("Tokenizer statistics total count mismatch.");
      return entries;
    },
    async saveStatistics(corpusFingerprint, entries) {
      if (!TOKENIZER_CORPUS_FINGERPRINT.test(corpusFingerprint) || entries.length < 1) {
        throw new Error("Invalid tokenizer statistics snapshot.");
      }
      const shardSize = 5000;
      const shards: Array<{ key: string; count: number }> = [];
      for (let offset = 0, shardIndex = 0; offset < entries.length; offset += shardSize, shardIndex += 1) {
        const shardKey = statisticsPrefix + "/" + corpusFingerprint + "/shard-" + String(shardIndex).padStart(6, "0") + ".json";
        const part = entries.slice(offset, offset + shardSize);
        await store.put(shardKey, new TextEncoder().encode(JSON.stringify(part)), {
          "content-type": "application/json", "bersa-format": "tokenizer-statistics-shard-v1",
        });
        shards.push({ key: shardKey, count: part.length });
      }
      const manifest = { formatVersion: 1, corpusFingerprint, entryCount: entries.length, shards };
      await store.put(statisticsPrefix + "/" + corpusFingerprint + "/manifest.json",
        new TextEncoder().encode(JSON.stringify(manifest)), {
          "content-type": "application/json", "bersa-format": "tokenizer-statistics-manifest-v1",
        });
    },
    async load() {
      const bytes = await store.get(key);
      if (!bytes) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new Error("BERSA tokenizer checkpoint is not valid JSON.");
      }
      return validateCheckpoint(parsed);
    },
    async save(checkpoint) {
      const validated = validateCheckpoint(checkpoint);
      await store.put(key, new TextEncoder().encode(JSON.stringify(validated)), {
        "content-type": "application/json",
        "bersa-format": "tokenizer-training-checkpoint-v1",
        "bersa-mutable": "true",
      });
    },
  };
}
