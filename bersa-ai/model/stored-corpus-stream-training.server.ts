/**
 * Trusted server-only composition for the legacy streaming trainer.
 * Callers cannot choose a storage backend or select another storage backend.
 */
import { getBersaServerSupabaseArtifactStore } from "./supabase-artifact-store.server";
import {
  trainBersaFromStoredCorpusStreams,
  type BersaStoredCorpusStreamTrainingOptions,
} from "./stored-corpus-stream-training";
import type { BersaStoredCorpusStreamOptions } from "./stored-corpus-record-stream";
import type { BersaModelConfig } from "./architecture";

export type BersaServerStoredCorpusStreamTrainingOptions = Omit<
  BersaStoredCorpusStreamTrainingOptions,
  "store" | "corpus"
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
      });
}
