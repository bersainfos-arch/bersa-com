/**
 * Loads the explicitly active, validated BERSA model and its matching tokenizer.
 * The loader fails closed: no active pointer, validation report, artifact manifest,
 * tokenizer or architecture match means no runtime is returned.
 */
import { countBersaParameters, type BersaModelConfig } from "./architecture";
import type { BersaArtifactStore } from "./artifact-store";
import { computeBersaSha256, readBersaArtifactManifest } from "./artifact-store";
import { decodeBersaTokenizer } from "./tokenizer-checkpoint";
import { verifyBersaModelBundleSignature, type BersaReleaseTrustPolicy } from "./bundle-signature";
import { getActiveBersaModelVersion } from "./model-version-registry";
import {
  loadBersaRuntimeFromArtifacts,
  type BersaRuntimeArtifactOptions,
} from "./runtime-factory";
import type { BersaRuntimeOptions, BersaModelRuntime } from "./runtime";
import { assertBersaModelLoadFitsMemoryBudget, estimateBersaModelLoadMemory } from "./load-memory-budget";

export interface BersaActiveRuntimeLoadOptions {
  readonly modelName: string;
  readonly config: BersaModelConfig;
  readonly maximumTokenizerBytes?: number;
  /** Public key pinned by trusted BERSA deployment configuration, never read from R2. */
  readonly releaseTrustPolicy: BersaReleaseTrustPolicy;
  /** Explicit measured host budget; required before loading any model weights. */
  readonly availableMemoryBytes: number;
  readonly runtimeReserveBytes?: number;
  readonly artifacts: Omit<BersaRuntimeArtifactOptions, "prefix">;
  readonly runtime: BersaRuntimeOptions;
}

export interface BersaLoadedActiveModel {
  readonly versionId: string;
  readonly runtime: BersaModelRuntime;
  readonly tokenizer: ReturnType<typeof decodeBersaTokenizer>;
}

function validateActiveValidationReport(report: unknown): void {
  if (!report || typeof report !== "object") {
    throw new Error("Active BERSA version is missing its validation report.");
  }
  const value = report as {
    passed?: unknown;
    evaluatedAt?: unknown;
    validationExamples?: unknown;
    validationLoss?: unknown;
    validationPerplexity?: unknown;
    languageCoverage?: unknown;
    dossierCoverage?: unknown;
  };
  if (value.passed !== true
    || typeof value.evaluatedAt !== "string"
    || !Number.isFinite(Date.parse(value.evaluatedAt))
    || !Number.isSafeInteger(value.validationExamples)
    || Number(value.validationExamples) <= 0
    || !Number.isFinite(value.validationLoss)
    || Number(value.validationLoss) < 0
    || !Number.isFinite(value.validationPerplexity)
    || Number(value.validationPerplexity) < 1) {
    throw new Error("Active BERSA version has an invalid held-out validation report.");
  }
  for (const [coverage, label] of [
    [value.languageCoverage, "language"],
    [value.dossierCoverage, "dossier"],
  ] as const) {
    if (!Array.isArray(coverage) || coverage.length === 0
      || coverage.some((entry) => typeof entry !== "string" || !entry.trim())
      || new Set(coverage).size !== coverage.length) {
      throw new Error(`Active BERSA validation report has invalid ${label} coverage.`);
    }
  }
}


/** Reject a structurally valid artifact whose tensor set belongs to another architecture. */
function validateManifestArchitecture(
  manifest: Awaited<ReturnType<typeof readBersaArtifactManifest>>,
  config: BersaModelConfig,
): void {
  const hidden = config.hiddenSize;
  const expected = new Map<string, readonly number[]>([
    ["token_embeddings", [config.vocabularySize, hidden]],
    ["position_embeddings", [config.maximumSequenceLength, hidden]],
    ["final_norm_scale", [hidden]],
    ["final_norm_bias", [hidden]],
  ]);
  for (let index = 0; index < config.layerCount; index += 1) {
    const prefix = `blocks.${index}.`;
    for (const name of [
      "attention_norm_scale", "attention_norm_bias", "query_bias", "key_bias",
      "value_bias", "attention_output_bias", "feed_forward_norm_scale",
      "feed_forward_norm_bias",
    ]) expected.set(prefix + name, [hidden]);
    for (const name of [
      "query_weights", "key_weights", "value_weights", "attention_output_weights",
    ]) expected.set(prefix + name, [hidden, hidden]);
    expected.set(prefix + "feed_forward_up_weights", [hidden, config.feedForwardSize]);
    expected.set(prefix + "feed_forward_up_bias", [config.feedForwardSize]);
    expected.set(prefix + "feed_forward_down_weights", [config.feedForwardSize, hidden]);
    expected.set(prefix + "feed_forward_down_bias", [hidden]);
  }

  if (manifest.totalParameterCount !== countBersaParameters(config).total
    || manifest.tensors.length !== expected.size) {
    throw new Error("Active BERSA artifact parameter count or tensor count does not match its architecture.");
  }
  const seen = new Set<string>();
  for (const tensor of manifest.tensors) {
    const shape = expected.get(tensor.name);
    if (!shape || seen.has(tensor.name) || tensor.shape.length !== shape.length
      || tensor.shape.some((dimension, index) => dimension !== shape[index])) {
      throw new Error(`Active BERSA artifact tensor does not match its architecture: ${tensor.name}.`);
    }
    seen.add(tensor.name);
  }
  if (seen.size !== expected.size) {
    throw new Error("Active BERSA artifact is missing architecture tensors.");
  }
}

/** Loads only a registered active version with passing held-out validation. */
export async function loadActiveBersaModel(
  store: BersaArtifactStore,
  options: BersaActiveRuntimeLoadOptions,
): Promise<BersaLoadedActiveModel> {
  if (!Number.isSafeInteger(options.availableMemoryBytes) || options.availableMemoryBytes <= 0) {
    throw new Error("Available memory budget must be a positive safe integer.");
  }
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
  if (manifest.version !== 2) {
    throw new Error("Active BERSA model artifacts must use SHA-256 protected manifest version 2.");
  }
  if (manifest.modelName !== options.modelName) {
    throw new Error("Stored BERSA artifact model name does not match the active model.");
  }
  validateManifestArchitecture(manifest, options.config);

  await verifyBersaModelBundleSignature(store, version.artifactPrefix, options.releaseTrustPolicy);

  const integrityBytes = await store.get(`${version.artifactPrefix}/bundle-integrity.json`);
  if (!integrityBytes) throw new Error("Active BERSA bundle is missing its integrity record.");
  let integrity: {
    format?: unknown; version?: unknown; modelName?: unknown;
    manifestSha256?: unknown; tokenizerSha256?: unknown;
  };
  try {
    integrity = JSON.parse(new TextDecoder().decode(integrityBytes)) as typeof integrity;
  } catch {
    throw new Error("Active BERSA bundle integrity record is not valid JSON.");
  }
  if (integrity.format !== "BERSA-BUNDLE-INTEGRITY" || integrity.version !== 1
    || integrity.modelName !== options.modelName
    || typeof integrity.manifestSha256 !== "string" || !/^[a-f0-9]{64}$/.test(integrity.manifestSha256)
    || typeof integrity.tokenizerSha256 !== "string" || !/^[a-f0-9]{64}$/.test(integrity.tokenizerSha256)) {
    throw new Error("Active BERSA bundle integrity record is invalid.");
  }
  const manifestBytes = await store.get(version.artifactManifestKey);
  if (!manifestBytes || await computeBersaSha256(manifestBytes) !== integrity.manifestSha256) {
    throw new Error("Active BERSA model manifest SHA-256 verification failed.");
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
  if (await computeBersaSha256(tokenizerBytes) !== integrity.tokenizerSha256) {
    throw new Error("Active BERSA tokenizer SHA-256 verification failed.");
  }
  const tokenizer = decodeBersaTokenizer(tokenizerBytes);
  const estimate = estimateBersaModelLoadMemory(options.config, {
    maximumTensorArtifactBytes: options.artifacts.maximumTensorArtifactBytes,
    tokenizerBytes: tokenizerBytes.byteLength,
    ...(options.runtimeReserveBytes !== undefined ? { runtimeReserveBytes: options.runtimeReserveBytes } : {}),
  });
  assertBersaModelLoadFitsMemoryBudget(estimate, options.availableMemoryBytes);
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
