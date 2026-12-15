/**
 * Final, fail-closed training entrypoint for the persisted BERSA corpus.
 * The durable corpus audit must pass before any tokenizer/dataset/model allocation.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  readBersaCorpusStoreManifest,
  readBersaPreparedCorpusBatch,
  type BersaCorpusStoreOptions,
} from "./corpus-batch-store";
import {
  assertBersaStoredCorpusAdmitted,
  type BersaStoredCorpusAdmissionOptions,
} from "./stored-corpus-admission";
import {
  trainBersaFromAuthorizedCorpus,
  type BersaFromCorpusOptions,
  type BersaFromCorpusResult,
} from "./train-from-corpus";
import type { BersaModelConfig } from "./architecture";
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";

export interface BersaStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly training: BersaFromCorpusOptions;
}

/**
 * Trains only from persisted, fully audited dossier batches.
 * This current trainer materializes authorized text in memory; it is not the
 * bounded-memory streaming trainer. Refuse ambiguous consent provenance.
 */
export async function trainBersaFromStoredCorpus(
  options: BersaStoredCorpusTrainingOptions,
): Promise<BersaFromCorpusResult> {
  // Mandatory global gate occurs before loading text, building a tokenizer,
  // allocating model weights, or starting gradient updates.
  await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  const manifest = await readBersaCorpusStoreManifest(options.store, options.storage);
  if (!manifest) throw new Error("BERSA training blocked: persisted corpus manifest is missing.");

  const inputs: CorpusInputRecord[] = [];
  for (const batch of manifest.batches) {
    const records = await readBersaPreparedCorpusBatch(options.store, batch.contentKey);
    for (const record of records) {
      if (record.authorization === "user-authorized") {
        throw new Error("BERSA training blocked: user-consent evidence is not retained in the prepared corpus record.");
      }
      if (!record.sourceUrl?.trim() || !record.attribution?.trim()) {
        throw new Error("BERSA training blocked: a persisted record has incomplete provenance.");
      }
      const authorization = record.authorization as CorpusAuthorization;
      inputs.push({
        id: record.id,
        title: record.title,
        text: record.text,
        language: record.language,
        authorization,
        sourceUrl: record.sourceUrl,
        attribution: record.attribution,
        ...(record.dossierId ? { dossierId: record.dossierId } : {}),
        includeInTraining: true,
      });
    }
  }
  if (inputs.length !== manifest.acceptedRecords) {
    throw new Error("BERSA training blocked: persisted record count changed after admission audit.");
  }
  return trainBersaFromAuthorizedCorpus(inputs, options.config, options.training);
}
