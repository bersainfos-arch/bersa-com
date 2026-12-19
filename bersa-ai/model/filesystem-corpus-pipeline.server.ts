/**
 * BERSA-owned filesystem composition for corpus admission and native training.
 *
 * These entrypoints run only on the private Node/Bun compute host. They use
 * the same private artifact root for admitted corpus batches, checkpoints and
 * model artifacts; admission relies on provenance and technical integrity.
 */
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store.server";
import {
  ingestBersaDossierJsonlToStore,
  type BersaJsonlStoreIngestionOptions,
} from "./dossier-jsonl-ingestion";
import {
  trainBersaStreamingFromStoredCorpus,
  resumeBersaStreamingFromStoredCorpus,
  type BersaStreamingStoredCorpusTrainingOptions,
  type BersaStreamingStoredCorpusResumeOptions,
} from "./stored-corpus-training";

function getBersaPrivateFilesystemStore() {
  const rootDirectory = process.env["BERSA_MODEL_ARTIFACTS_DIR"];
  if (!rootDirectory?.trim()) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR must point to BERSA-owned private persistent storage.");
  }
  return createBersaFilesystemArtifactStore({ rootDirectory });
}

export type BersaFilesystemJsonlIngestionOptions = Omit<
  BersaJsonlStoreIngestionOptions,
  "store"
>;

export function ingestBersaDossierJsonlToPrivateFilesystem(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaFilesystemJsonlIngestionOptions,
) {
  return ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store: getBersaPrivateFilesystemStore(),
      });
}

export type BersaFilesystemStreamingTrainingOptions = Omit<
  BersaStreamingStoredCorpusTrainingOptions,
  "store"
>;

export function trainBersaFromPrivateFilesystemCorpus(
  options: BersaFilesystemStreamingTrainingOptions,
) {
  return trainBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaPrivateFilesystemStore(),
      });
}

export type BersaFilesystemStreamingResumeOptions = Omit<
  BersaStreamingStoredCorpusResumeOptions,
  "store"
>;

export function resumeBersaFromPrivateFilesystemCorpus(
  options: BersaFilesystemStreamingResumeOptions,
) {
  return resumeBersaStreamingFromStoredCorpus({
    ...options,
    store: getBersaPrivateFilesystemStore(),
      });
}
