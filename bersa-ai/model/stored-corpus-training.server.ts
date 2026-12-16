/**
 * Trusted server-only entrypoints for BERSA-LM training and checkpoint resume.
 * Public callers cannot inject a rights provider or select another storage backend.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import { getServerBersaModelRegistry } from "./supabase-model-registry.server";
import { encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { exportBersaCandidateArtifacts } from "./candidate-export";
import { registerBersaModelVersion } from "./model-version-registry";
import { createBersaCandidateTrainingReport } from "./candidate-training-report";
import {
  trainBersaStreamingFromStoredCorpus,
  resumeBersaStreamingFromStoredCorpus,
  type BersaStreamingStoredCorpusTrainingOptions,
  type BersaStreamingStoredCorpusResumeOptions,
} from "./stored-corpus-training";

export type BersaServerStreamingTrainingOptions = Omit<
  BersaStreamingStoredCorpusTrainingOptions,
  "store" | "rightsEvidenceProvider"
>;
export type BersaServerStreamingResumeOptions = Omit<
  BersaStreamingStoredCorpusResumeOptions,
  "store" | "rightsEvidenceProvider"
>;

export function trainBersaFromDedicatedServerCorpus(
  options: BersaServerStreamingTrainingOptions,
) {
  return trainBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaServerSupabaseArtifactStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}

export function resumeBersaFromDedicatedServerCorpus(
  options: BersaServerStreamingResumeOptions,
) {
  return resumeBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaServerSupabaseArtifactStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}


export interface BersaDedicatedStoreCandidatePublication {
  readonly versionId: string;
  readonly artifactPrefix: string;
  readonly parentVersionId?: string | null;
  readonly shardBytes?: number;
}

/**
 * Complete Supabase-backed candidate pipeline. Corpus batches, epoch
 * checkpoints, tokenizer, weight shards, manifest, aggregate report and
 * candidate version are all persisted through the dedicated private bucket.
 * This function never activates the candidate.
 */
export async function trainAndRegisterBersaCandidateOnDedicatedStore(
  options: BersaServerStreamingTrainingOptions & {
    readonly candidate: BersaDedicatedStoreCandidatePublication;
  },
) {
  const { candidate, ...trainingOptions } = options;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(candidate.versionId)) {
    throw new Error("BERSA candidate version ID must contain 3 to 80 safe characters.");
  }
  if (!candidate.artifactPrefix || candidate.artifactPrefix.startsWith("/")
    || candidate.artifactPrefix.endsWith("/") || candidate.artifactPrefix.includes("..")
    || candidate.artifactPrefix.includes("\\\\")
    || candidate.artifactPrefix.split("/").some((part) => !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new Error("BERSA candidate artifact prefix is invalid.");
  }
  if (candidate.parentVersionId != null
    && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(candidate.parentVersionId)) {
    throw new Error("BERSA parent version ID must contain 3 to 80 safe characters.");
  }
  if (candidate.shardBytes !== undefined
    && (!Number.isSafeInteger(candidate.shardBytes) || candidate.shardBytes <= 0)) {
    throw new Error("BERSA candidate shard size must be a positive safe integer.");
  }

  if (typeof trainingOptions.measureAvailableMemoryBytes !== "function") {
    throw new Error("BERSA training requires a live host-memory sampler before weight allocation.");
  }
  if (!Number.isSafeInteger(trainingOptions.maximumTokenizerArtifactBytes)
    || (trainingOptions.maximumTokenizerArtifactBytes ?? 0) <= 0) {
    throw new Error("BERSA training requires a positive tokenizer artifact-size bound.");
  }

  const store = getBersaServerSupabaseArtifactStore();
  if (await store.get(`model-versions/${candidate.versionId}/version.json`)
    || await store.get(`${candidate.artifactPrefix}/manifest.json`)
    || await store.get(`${candidate.artifactPrefix}/tokenizer.json`)
    || await store.get(`${candidate.artifactPrefix}/training-report.json`)) {
    throw new Error("BERSA candidate version or artifact prefix already exists; use a new immutable version and prefix.");
  }

  const trained = await trainBersaStreamingFromStoredCorpus({
    ...trainingOptions,
    store,
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
  const checkpointBytes = encodeDifferentiableBersaModelCheckpoint(
    trainingOptions.config,
    trained.weights,
  );
  const trainingReport = createBersaCandidateTrainingReport(
    trained,
    trainingOptions.config.name,
  );
  const trainingReportKey = `${candidate.artifactPrefix}/training-report.json`;
  await store.put(trainingReportKey, new TextEncoder().encode(JSON.stringify(trainingReport)), {
    "content-type": "application/json",
    "bersa-format": "candidate-training-report-v1",
  });
  const exported = await exportBersaCandidateArtifacts({
    store,
    config: trainingOptions.config,
    checkpointBytes,
    tokenizerBytes: trained.tokenizerArtifactBytes,
    prefix: candidate.artifactPrefix,
    ...(candidate.shardBytes !== undefined ? { shardBytes: candidate.shardBytes } : {}),
  });
  const version = await registerBersaModelVersion(store, {
    versionId: candidate.versionId,
    modelName: trainingOptions.config.name,
    artifactPrefix: candidate.artifactPrefix,
    artifactManifestKey: exported.manifestKey,
    trainingReportKey,
    ...(candidate.parentVersionId !== undefined
      ? { parentVersionId: candidate.parentVersionId } : {}),
  }, getServerBersaModelRegistry());

  return {
    training: trained,
    exported,
    trainingReport,
    version,
    activationRequired: true as const,
  };
}
