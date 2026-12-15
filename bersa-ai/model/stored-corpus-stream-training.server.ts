/**
 * Trusted server-only composition for the legacy streaming trainer.
 * Callers cannot choose a storage backend or inject rights-review evidence.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import {
  trainBersaFromStoredCorpusStreams,
  type BersaStoredCorpusStreamTrainingOptions,
} from "./stored-corpus-stream-training";
import type { BersaStoredCorpusStreamOptions } from "./stored-corpus-record-stream";
import type { BersaModelConfig } from "./architecture";

export type BersaServerStoredCorpusStreamTrainingOptions = Omit<
  BersaStoredCorpusStreamTrainingOptions,
  "store" | "corpus" | "rightsEvidenceProvider"
> & {
  readonly corpus: Omit<BersaStoredCorpusStreamOptions, "store">;
};

export function trainBersaFromDedicatedServerCorpusStreams(
  config: BersaModelConfig,
  options: BersaServerStoredCorpusStreamTrainingOptions,
) {
  const store = getBersaServerSupabaseArtifactStore();
  return trainBersaFromStoredCorpusStreams(config, {
    ...options,
    store,
    corpus: { ...options.corpus, store },
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}
