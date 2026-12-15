/**
 * Trusted server-only entrypoints for BERSA-LM training and checkpoint resume.
 * Public callers cannot inject a rights provider or select another storage backend.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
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
