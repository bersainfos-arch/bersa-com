/**
 * Server-only streaming training composition for a BERSA-controlled filesystem host.
 * The caller cannot replace the artifact store or trusted rights-ledger provider.
 */
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import {
  trainBersaStreamingFromStoredCorpus,
  resumeBersaStreamingFromStoredCorpus,
  type BersaStreamingStoredCorpusTrainingOptions,
  type BersaStreamingStoredCorpusResumeOptions,
} from "./stored-corpus-training";
import { planBersaModelCapacity } from "./capacity-planner";
import type { BersaComputeHostMeasurements } from "./compute-host-preflight";
import { measureBersaPrivateHostCapacity } from "./private-host-capacity-measurement.server";
import { measureBersaNodeAvailableMemoryBytes } from "../src/node-memory-budget.server";
import { encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { exportBersaCandidateArtifacts } from "./candidate-export";
import { registerBersaModelVersion } from "./model-version-registry";
import { getServerBersaModelRegistry } from "./supabase-model-registry.server";
import { createBersaCandidateTrainingReport } from "./candidate-training-report";

function getBersaFilesystemStore() {
  const rootDirectory = process.env["BERSA_MODEL_ARTIFACTS_DIR"]?.trim();
  if (!rootDirectory) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR is required on the private BERSA host.");
  }
  return createBersaFilesystemArtifactStore({ rootDirectory });
}

export type BersaFilesystemStreamingTrainingOptions = Omit<
  BersaStreamingStoredCorpusTrainingOptions,
  "store" | "rightsEvidenceProvider"
>;
export type BersaFilesystemStreamingResumeOptions = Omit<
  BersaStreamingStoredCorpusResumeOptions,
  "store" | "rightsEvidenceProvider"
>;

export interface BersaAdaptiveTrainingCapacity {
  /** Must be measured on the private host immediately before training. */
  readonly measurements: BersaComputeHostMeasurements;
  /** Free disk reserve required for corpus, checkpoints and model artifacts. */
  readonly requiredDiskBytes: number;
  /** Conservative upper bound for the tokenizer artifact; it must not be an optimistic guess. */
  readonly maximumTokenizerBytes: number;
  readonly runtimeReserveBytes?: number;
}

export type BersaAdaptiveFilesystemTrainingOptions = Omit<
  BersaFilesystemStreamingTrainingOptions,
  "config" | "maxEstimatedTrainingBytes" | "maximumTokenizerArtifactBytes" | "measureAvailableMemoryBytes" | "runtimeMemoryReserveBytes"
> & {
  readonly capacity: BersaAdaptiveTrainingCapacity;
  /** Optional stricter ceiling; it can never exceed measured available memory. */
  readonly maxEstimatedTrainingBytes?: number;
};

/** Runs the full admission, rights recheck, train/validation/test and checkpoint pipeline. */
export function trainBersaFromPrivateFilesystemCorpus(
  options: BersaFilesystemStreamingTrainingOptions,
) {
  return trainBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaFilesystemStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}

/**
 * Chooses the largest profile fitting measured host resources, then starts
 * the existing audited training pipeline with that exact config. No model
 * weights are initialized if no profile passes the preflight.
 */
export async function trainBersaAdaptivelyFromPrivateFilesystemCorpus(
  options: BersaAdaptiveFilesystemTrainingOptions,
) {
  const { capacity, maxEstimatedTrainingBytes, ...trainingOptions } = options;
  const capacityPlan = planBersaModelCapacity({
    measurements: capacity.measurements,
    requiredDiskBytes: capacity.requiredDiskBytes,
    maximumTokenizerBytes: capacity.maximumTokenizerBytes,
    ...(capacity.runtimeReserveBytes !== undefined
      ? { runtimeReserveBytes: capacity.runtimeReserveBytes } : {}),
  });
  if (!capacityPlan.selected || !capacityPlan.assessment) {
    throw new Error(`BERSA adaptive training blocked: ${capacityPlan.reason}`);
  }

  const nonModelMemoryReserve = capacity.maximumTokenizerBytes
    + (capacity.runtimeReserveBytes ?? 64 * 1024 * 1024);
  const modelTrainingMemoryCeiling = capacity.measurements.availableMemoryBytes - nonModelMemoryReserve;
  if (!Number.isSafeInteger(modelTrainingMemoryCeiling) || modelTrainingMemoryCeiling <= 0) {
    throw new Error("BERSA adaptive training blocked: tokenizer and runtime reserves consume the available memory budget.");
  }
  const memoryCeiling = Math.min(
    maxEstimatedTrainingBytes ?? modelTrainingMemoryCeiling,
    modelTrainingMemoryCeiling,
  );
  const result = await trainBersaStreamingFromStoredCorpus({
    ...trainingOptions,
    config: capacityPlan.selected.config,
    maxEstimatedTrainingBytes: memoryCeiling,
    maximumTokenizerArtifactBytes: capacity.maximumTokenizerBytes,
    measureAvailableMemoryBytes: measureBersaNodeAvailableMemoryBytes,
    runtimeMemoryReserveBytes: capacity.runtimeReserveBytes ?? 64 * 1024 * 1024,
    store: getBersaFilesystemStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
  return { ...result, capacityPlan };
}

/**
 * Measures the configured private host immediately before selecting a profile
 * and starting the audited training pipeline. No caller-supplied RAM/disk
 * figures are trusted by this entry point.
 */
export async function trainBersaAdaptivelyOnMeasuredPrivateHost(
  options: Omit<BersaAdaptiveFilesystemTrainingOptions, "capacity" | "runtimeMemoryReserveBytes" | "measureAvailableMemoryBytes"> & {
    readonly requiredDiskBytes: number;
    readonly maximumTokenizerBytes: number;
    readonly runtimeReserveBytes?: number;
  },
) {
  const { requiredDiskBytes, maximumTokenizerBytes, runtimeReserveBytes, ...trainingOptions } = options;
  const host = await measureBersaPrivateHostCapacity({ requiredDiskBytes });
  const result = await trainBersaAdaptivelyFromPrivateFilesystemCorpus({
    ...trainingOptions,
    capacity: {
      measurements: host.measurements,
      requiredDiskBytes,
      maximumTokenizerBytes,
      ...(runtimeReserveBytes !== undefined ? { runtimeReserveBytes } : {}),
    },
  });
  return { ...result, hostMeasurement: host };
}

export interface BersaAdaptiveCandidatePublication {
  readonly versionId: string;
  readonly artifactPrefix: string;
  readonly parentVersionId?: string | null;
  readonly shardBytes?: number;
}

/**
 * Private-host pipeline: measure, train, serialize, export and register an
 * immutable CANDIDATE. It never validates or activates a model version.
 * Keep this function server-only; never expose it as a public route.
 */
export async function trainAndRegisterBersaCandidateOnMeasuredPrivateHost(
  options: Omit<BersaAdaptiveFilesystemTrainingOptions,
    "capacity" | "runtimeMemoryReserveBytes" | "measureAvailableMemoryBytes"> & {
      readonly requiredDiskBytes: number;
      readonly maximumTokenizerBytes: number;
      readonly runtimeReserveBytes?: number;
      readonly candidate: BersaAdaptiveCandidatePublication;
    },
) {
  const { candidate, ...trainingOptions } = options;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(candidate.versionId)) {
    throw new Error("BERSA candidate version ID must contain 3 to 80 safe characters.");
  }
  if (!candidate.artifactPrefix || candidate.artifactPrefix.startsWith("/")
    || candidate.artifactPrefix.endsWith("/") || candidate.artifactPrefix.includes("..")
    || candidate.artifactPrefix.includes("\\")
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
  // Verify that the configured artifact volume already exists before the
  // filesystem store is allowed to create or touch anything.
  await measureBersaPrivateHostCapacity({ requiredDiskBytes: options.requiredDiskBytes });
  const store = getBersaFilesystemStore();
  if (await store.get(`model-versions/${candidate.versionId}/version.json`)
    || await store.get(`${candidate.artifactPrefix}/manifest.json`)
    || await store.get(`${candidate.artifactPrefix}/tokenizer.json`)
    || await store.get(`${candidate.artifactPrefix}/training-report.json`)) {
    throw new Error("BERSA candidate version or artifact prefix already exists; use a new immutable version and prefix.");
  }

  const trained = await trainBersaAdaptivelyOnMeasuredPrivateHost(trainingOptions);
  const config = trained.capacityPlan.selected?.config;
  if (!config) throw new Error("BERSA candidate export blocked: adaptive training did not select a model profile.");
  const checkpointBytes = encodeDifferentiableBersaModelCheckpoint(config, trained.weights);
  const trainingReport = createBersaCandidateTrainingReport(trained, config.name);
  const trainingReportKey = `${candidate.artifactPrefix}/training-report.json`;
  await store.put(trainingReportKey, new TextEncoder().encode(JSON.stringify(trainingReport)), {
    "content-type": "application/json",
    "bersa-format": "candidate-training-report-v1",
  });
  const exported = await exportBersaCandidateArtifacts({
    store,
    config,
    checkpointBytes,
    tokenizerBytes: trained.tokenizerArtifactBytes,
    prefix: candidate.artifactPrefix,
    ...(candidate.shardBytes !== undefined ? { shardBytes: candidate.shardBytes } : {}),
  });
  const version = await registerBersaModelVersion(store, {
    versionId: candidate.versionId,
    modelName: config.name,
    artifactPrefix: candidate.artifactPrefix,
    artifactManifestKey: exported.manifestKey,
    trainingReportKey,
    ...(candidate.parentVersionId !== undefined ? { parentVersionId: candidate.parentVersionId } : {}),
  }, getServerBersaModelRegistry());

  return { training: trained, exported, trainingReport, version, activationRequired: true as const };
}

/** Revalidates rights and corpus admission before restoring a private checkpoint. */
export function resumeBersaFromPrivateFilesystemCorpus(
  options: BersaFilesystemStreamingResumeOptions,
) {
  return resumeBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaFilesystemStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}
