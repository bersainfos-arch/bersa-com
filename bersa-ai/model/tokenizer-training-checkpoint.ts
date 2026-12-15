/**
 * Durable, versioned BERSA tokenizer-training checkpoint adapter.
 * The checkpoint is scoped to a caller-provided artifact prefix and is
 * rejected when the training corpus fingerprint or vocabulary target changes.
 */
import type { BersaArtifactStore } from "./artifact-store";
import type {
  BersaTokenizerCheckpointAdapter,
  BersaTokenizerTrainingCheckpoint,
} from "./tokenizer";

function validateCheckpoint(value: unknown): BersaTokenizerTrainingCheckpoint {
  if (!value || typeof value !== "object") throw new Error("Invalid BERSA tokenizer training checkpoint.");
  const checkpoint = value as BersaTokenizerTrainingCheckpoint;
  if (checkpoint.formatVersion !== 1
    || typeof checkpoint.corpusFingerprint !== "string"
    || !/^[0-9a-f]{16}$/.test(checkpoint.corpusFingerprint)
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
  return {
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
      });
    },
  };
}
