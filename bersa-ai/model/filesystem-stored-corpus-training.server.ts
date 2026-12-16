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
