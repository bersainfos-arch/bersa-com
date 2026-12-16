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
