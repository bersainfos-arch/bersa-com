/**
 * Exports a trained checkpoint and its exact tokenizer as an immutable,
 * verified candidate artifact set. This does not register or activate a model.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaArtifactStore, BersaArtifactManifest } from "./artifact-store";
import { verifyBersaArtifactShards, writeBersaQuantizedArtifacts } from "./artifact-store";
import { decodeBersaModelCheckpoint, getBersaModelCheckpointTensors } from "./model-checkpoint";
import { decodeBersaTokenizer, writeBersaTokenizerArtifact } from "./tokenizer-checkpoint";

export interface BersaCandidateExportOptions {
  readonly store: BersaArtifactStore;
  readonly config: BersaModelConfig;
  readonly checkpointBytes: Uint8Array;
  readonly tokenizerBytes: Uint8Array;
  /** Unique immutable prefix, normally model/artifacts/<name>/<version>. */
  readonly prefix: string;
  readonly shardBytes?: number;
  readonly createdAt?: string;
}

export interface BersaCandidateExportResult {
  readonly prefix: string;
  readonly manifestKey: string;
  readonly tokenizerKey: string;
  readonly manifest: BersaArtifactManifest;
  readonly verified: true;
}

function validatePrefix(value: string): string {
  const prefix = value.replace(/^\\/+|\\/+$/g, "");
  if (!prefix || prefix.startsWith("/") || prefix.endsWith("/") || prefix.includes("..") || prefix.includes("\\\\")
    || prefix.split("/").some((part) => !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new Error("Candidate export requires a safe, immutable artifact prefix.");
  }
  return prefix;
}

/**
 * Preflights checkpoint architecture and tokenizer compatibility before any
 * write. Existing manifest/tokenizer keys are never overwritten. The caller
 * must use a new version prefix for every export attempt.
 */
export async function exportBersaCandidateArtifacts(
  options: BersaCandidateExportOptions,
): Promise<BersaCandidateExportResult> {
  const prefix = validatePrefix(options.prefix);
  if (!(options.checkpointBytes instanceof Uint8Array) || options.checkpointBytes.byteLength === 0) {
    throw new Error("A non-empty trained BERSA checkpoint is required.");
  }
  if (!(options.tokenizerBytes instanceof Uint8Array) || options.tokenizerBytes.byteLength === 0) {
    throw new Error("A non-empty BERSA tokenizer artifact is required.");
  }

  // Complete all structural checks before publishing any object.
  const weights = decodeBersaModelCheckpoint(options.checkpointBytes, options.config);
  const tokenizer = decodeBersaTokenizer(options.tokenizerBytes);
  if (tokenizer.tokens.length !== options.config.vocabularySize) {
    throw new Error("Candidate tokenizer vocabulary does not match the model configuration.");
  }
  if (await options.store.get(`${prefix}/manifest.json`)
    || await options.store.get(`${prefix}/tokenizer.json`)) {
    throw new Error("Candidate export prefix already contains a manifest or tokenizer; use a new version prefix.");
  }

  // Tokenizer is written first; the artifact writer publishes manifest last.
  await writeBersaTokenizerArtifact(options.store, prefix, tokenizer);
  const manifest = await writeBersaQuantizedArtifacts(
    options.store,
    getBersaModelCheckpointTensors(weights),
    {
      prefix,
      modelName: options.config.name,
      ...(options.shardBytes !== undefined ? { shardBytes: options.shardBytes } : {}),
      ...(options.createdAt !== undefined ? { createdAt: options.createdAt } : {}),
    },
  );
  await verifyBersaArtifactShards(options.store, prefix);
  return {
    prefix,
    manifestKey: `${prefix}/manifest.json`,
    tokenizerKey: `${prefix}/tokenizer.json`,
    manifest,
    verified: true,
  };
}
