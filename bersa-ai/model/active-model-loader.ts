/**
 * Loads the explicitly active, validated BERSA model and its matching tokenizer.
 * The loader fails closed: no active pointer, validation report, artifact manifest,
 * tokenizer or architecture match means no runtime is returned.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaArtifactStore } from "./artifact-store";
import { readBersaArtifactManifest } from "./artifact-store";
import { decodeBersaTokenizer } from "./tokenizer-checkpoint";
import { getActiveBersaModelVersion } from "./model-version-registry";
import {
  loadBersaRuntimeFromArtifacts,
  type BersaRuntimeArtifactOptions,
} from "./runtime-factory";
import type { BersaRuntimeOptions, BersaModelRuntime } from "./runtime";

export interface BersaActiveRuntimeLoadOptions {
  readonly modelName: string;
  readonly config: BersaModelConfig;
  readonly maximumTokenizerBytes?: number;
  readonly artifacts: Omit<BersaRuntimeArtifactOptions, "prefix">;
  readonly runtime: BersaRuntimeOptions;
}

export interface BersaLoadedActiveModel {
  readonly versionId: string;
  readonly runtime: BersaModelRuntime;
  readonly tokenizer: ReturnType<typeof decodeBersaTokenizer>;
}

/** Loads only a registered active version with passing held-out validation. */
export async function loadActiveBersaModel(
  store: BersaArtifactStore,
  options: BersaActiveRuntimeLoadOptions,
): Promise<BersaLoadedActiveModel> {
  if (options.config.name !== options.modelName) {
    throw new Error("Requested BERSA model name does not match its architecture configuration.");
  }
  const active = await getActiveBersaModelVersion(store, options.modelName);
  if (!active) throw new Error("No active BERSA model version is registered.");
  const { version } = active;
  if (!version.validation?.passed || version.validation.validationExamples <= 0) {
    throw new Error("Active BERSA model version has no passing held-out validation report.");
  }
  const expectedManifestKey = `${version.artifactPrefix.replace(/\/+$/g, "")}/manifest.json`;
  if (version.artifactManifestKey !== expectedManifestKey) {
    throw new Error("Active BERSA model manifest key does not match its artifact prefix.");
  }

  const manifest = await readBersaArtifactManifest(store, version.artifactPrefix);
  if (manifest.modelName !== options.modelName) {
    throw new Error("Stored BERSA artifact model name does not match the active model.");
  }

  const maximumTokenizerBytes = options.maximumTokenizerBytes ?? 16 * 1024 * 1024;
  if (!Number.isSafeInteger(maximumTokenizerBytes) || maximumTokenizerBytes <= 0) {
    throw new Error("Maximum tokenizer artifact size must be a positive safe integer.");
  }
  const tokenizerBytes = await store.get(`${version.artifactPrefix}/tokenizer.json`);
  if (!tokenizerBytes) throw new Error("The active BERSA version is missing its tokenizer artifact.");
  if (tokenizerBytes.byteLength > maximumTokenizerBytes) {
    throw new Error("BERSA tokenizer artifact exceeds the configured loading limit.");
  }
  const tokenizer = decodeBersaTokenizer(tokenizerBytes);
  if (tokenizer.tokens.length !== options.config.vocabularySize) {
    throw new Error("Active BERSA tokenizer vocabulary does not match the model architecture.");
  }

  const runtime = await loadBersaRuntimeFromArtifacts(
    store,
    options.config,
    { ...options.artifacts, prefix: version.artifactPrefix },
    options.runtime,
  );
  return { versionId: version.versionId, runtime, tokenizer };
}
