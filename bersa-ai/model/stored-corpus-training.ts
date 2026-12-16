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
import { countBersaParameters, type BersaModelConfig } from "./architecture";
import { estimateBersaTrainingMemory } from "./initialize";
import { initializeBersaModelWeights } from "./initialize";
import { prepareBersaStoredCorpusDataset, type BersaStoredDatasetOptions } from "./stored-corpus-dataset";
import { trainBersaModelFromAsyncStreams, resumeBersaStreamingTrainingFromLatestCheckpoint, evaluateBersaAsyncExamples, type BersaStreamingTrainingOptions, type BersaStreamingTrainingResult } from "./streaming-durable-training";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { CorpusAuthorization, CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaApprovedRightsEvidenceProvider } from "./reviewed-corpus-preparation";
import { encodeBersaTokenizer } from "./tokenizer-checkpoint";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { assertBersaGeneratedAsyncExampleCoverage } from "./training-example-coverage";

export interface BersaStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  /** Current trusted PostgreSQL rights-ledger lookup; required for training. */
  readonly rightsEvidenceProvider?: BersaApprovedRightsEvidenceProvider;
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
  await assertStoredCorpusRightsCurrent(options.store, options.storage, options.rightsEvidenceProvider);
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
        ...(record.rightsReview ? { rightsReview: record.rightsReview } : {}),
        includeInTraining: true,
      });
    }
  }
  if (inputs.length !== manifest.acceptedRecords) {
    throw new Error("BERSA training blocked: persisted record count changed after admission audit.");
  }
  return trainBersaFromAuthorizedCorpus(inputs, options.config, {
    ...options.training,
    minimumGeneratedExamplesPerDossier: 1_000,
    requiredDossierIds: BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
  });
}



/** Recheck every persisted source against the current append-only rights ledger. */
export async function assertStoredCorpusRightsCurrent(
  store: BersaArtifactStore,
  storage: BersaCorpusStoreOptions,
  provider: BersaApprovedRightsEvidenceProvider | undefined,
): Promise<void> {
  if (!provider) {
    throw new Error("BERSA training blocked: trusted current rights-ledger provider is required.");
  }
  const manifest = await readBersaCorpusStoreManifest(store, storage);
  if (!manifest) throw new Error("BERSA training blocked: persisted corpus manifest is missing.");
  for (const batch of manifest.batches) {
    if (!batch.payloadSha256) throw new Error("BERSA training blocked: a persisted batch has no SHA-256 integrity fingerprint.");
    const records = await readBersaPreparedCorpusBatch(store, batch.contentKey, batch.payloadSha256);
    for (const record of records) {
      if (!record.sourceUrl || !record.dossierId || !record.rightsReview) {
        throw new Error(`BERSA training blocked: missing rights provenance for ${record.id}.`);
      }
      const source = new URL(record.sourceUrl);
      if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) {
        throw new Error(`BERSA training blocked: invalid source URL for ${record.id}.`);
      }
      source.hash = "";
      for (const key of [...source.searchParams.keys()]) {
        if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) source.searchParams.delete(key);
      }
      source.hostname = source.hostname.toLowerCase();
      if (source.pathname.length > 1) source.pathname = source.pathname.replace(/\/+$/, "");
      source.searchParams.sort();
      const bytes = new TextEncoder().encode(record.dossierId + "\n" + source.toString());
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const candidateId = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
      let current: Awaited<ReturnType<BersaApprovedRightsEvidenceProvider["getApprovedCorpusEvidence"]>>;
      try {
        current = await provider.getApprovedCorpusEvidence(record.dossierId, candidateId);
      } catch {
        throw new Error(`BERSA training blocked: current approval is absent or revoked for ${record.id}.`);
      }
      const saved = record.rightsReview;
      if (current.reviewId !== saved.reviewId
        || current.reviewerId !== saved.reviewerId
        || current.reviewedAt !== saved.reviewedAt
        || current.authorization !== saved.authorization
        || current.evidenceUrl !== saved.evidenceUrl
        || current.evidenceDescription !== saved.evidenceDescription
        || current.commercialUseConfirmed !== true
        || current.derivativeUseConfirmed !== true
        || (current.jurisdiction ?? "") !== (saved.jurisdiction ?? "")
        || current.authorization !== record.authorization) {
        throw new Error(`BERSA training blocked: persisted rights decision is stale or altered for ${record.id}.`);
      }
    }
  }
}

export interface BersaStreamingStoredCorpusTrainingOptions extends BersaStoredCorpusAdmissionOptions {
  /** Current, trusted PostgreSQL rights-ledger lookup. Required before any real training. */
  readonly rightsEvidenceProvider?: BersaApprovedRightsEvidenceProvider;
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly training: Omit<BersaStreamingTrainingOptions, "store" | "checkpointPrefix" | "beforeEpoch"> & {
    readonly checkpointPrefix: string;
  };
  readonly initializationSeed?: number;
  readonly maxEstimatedTrainingBytes?: number;
  /** Conservative upper bound checked against the actual serialized tokenizer before weights are allocated. */
  readonly maximumTokenizerArtifactBytes?: number;
  /** Optional live host sampler, called after tokenizer construction and before weight allocation. */
  readonly measureAvailableMemoryBytes?: () => Promise<number>;
  readonly runtimeMemoryReserveBytes?: number;
}

export interface BersaStreamingStoredCorpusTrainingResult extends BersaStreamingTrainingResult {
  readonly weights: DifferentiableBersaModelWeights;
  readonly testEvaluation: Awaited<ReturnType<typeof evaluateBersaAsyncExamples>>;
  readonly corpusFingerprint: string;
  readonly tokenizerVocabularySize: number;
  readonly tokenizerArtifactBytes: Uint8Array;
  readonly parameterCount: number;
  readonly estimatedTrainingBytes: number;
}

/**
 * Bounded-memory end-to-end path: admit persisted corpus, prepare tokenizer
 * and split streams, initialize native weights, train from train only,
 * validate on validation only, then report final test-only metrics.
 * The checkpoint namespace is tied to the admitted manifest fingerprint.
 */
export async function trainBersaStreamingFromStoredCorpus(
  options: BersaStreamingStoredCorpusTrainingOptions,
): Promise<BersaStreamingStoredCorpusTrainingResult> {
  await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  await assertStoredCorpusRightsCurrent(options.store, options.storage, options.rightsEvidenceProvider);
  const datasetOptions: BersaStoredDatasetOptions = {
    ...options,
    ...(options.dataset ?? {}),
    vocabularySize: options.dataset?.vocabularySize ?? options.config.vocabularySize,
    sequenceLength: options.dataset?.sequenceLength ?? options.config.maximumSequenceLength,
  };
  if (datasetOptions.vocabularySize !== options.config.vocabularySize) {
    throw new Error("BERSA tokenizer vocabulary size must match the model vocabulary size.");
  }
  if ((datasetOptions.sequenceLength ?? options.config.maximumSequenceLength) > options.config.maximumSequenceLength) {
    throw new Error("BERSA dataset sequence length exceeds the model context window.");
  }
  const dataset = await prepareBersaStoredCorpusDataset(
    options.store, options.storage, datasetOptions,
  );
  // The 10,000-example target applies to actual training examples only.
  // Validation and test examples remain held out and cannot satisfy this gate.
  await assertBersaGeneratedAsyncExampleCoverage([
    dataset.createTrainingExamples,
  ]);
  const tokenizerArtifactBytes = encodeBersaTokenizer(dataset.tokenizer);
  if (options.maximumTokenizerArtifactBytes !== undefined) {
    if (!Number.isSafeInteger(options.maximumTokenizerArtifactBytes)
      || options.maximumTokenizerArtifactBytes <= 0) {
      throw new Error("BERSA maximum tokenizer artifact size must be a positive safe integer.");
    }
    if (tokenizerArtifactBytes.byteLength > options.maximumTokenizerArtifactBytes) {
      throw new Error("BERSA training blocked: the trained tokenizer exceeds the preflight artifact-size bound.");
    }
  }
  let maxEstimatedTrainingBytes = options.maxEstimatedTrainingBytes;
  if (options.measureAvailableMemoryBytes) {
    const availableAfterTokenizer = await options.measureAvailableMemoryBytes();
    const runtimeMemoryReserveBytes = options.runtimeMemoryReserveBytes ?? 64 * 1024 * 1024;
    if (!Number.isSafeInteger(availableAfterTokenizer) || availableAfterTokenizer <= 0
      || !Number.isSafeInteger(runtimeMemoryReserveBytes) || runtimeMemoryReserveBytes <= 0) {
      throw new Error("BERSA training blocked: post-tokenizer host memory measurement or runtime reserve is invalid.");
    }
    const remainingForWeights = availableAfterTokenizer - runtimeMemoryReserveBytes;
    if (remainingForWeights <= 0) {
      throw new Error("BERSA training blocked: tokenizer construction left no safe memory budget for model weights.");
    }
    maxEstimatedTrainingBytes = Math.min(
      maxEstimatedTrainingBytes ?? remainingForWeights,
      remainingForWeights,
    );
  }
  const initialized = initializeBersaModelWeights(options.config, {
    ...(options.initializationSeed !== undefined ? { seed: options.initializationSeed } : {}),
    ...(maxEstimatedTrainingBytes !== undefined
      ? { maxEstimatedTrainingBytes } : {}),
  });
  const basePrefix = options.training.checkpointPrefix.replace(/^\/+|\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\")) {
    throw new Error("Invalid BERSA stored-corpus checkpoint prefix.");
  }
  const training = await trainBersaModelFromAsyncStreams(
    dataset.createTrainingExamples,
    dataset.createValidationExamples,
    options.config,
    initialized.weights,
    {
      ...options.training,
      store: options.store,
      checkpointPrefix: `${basePrefix}/${dataset.manifestFingerprint}`,
      beforeEpoch: async () => assertStoredCorpusRightsCurrent(
        options.store, options.storage, options.rightsEvidenceProvider,
      ),
    },
  );
  // Revalidate current permissions after the last epoch and before reading held-out test data.
  await assertStoredCorpusRightsCurrent(options.store, options.storage, options.rightsEvidenceProvider);
  const testEvaluation = await evaluateBersaAsyncExamples(
    dataset.createTestExamples(), options.config, training.weights,
  );
  return {
    ...training,
    testEvaluation,
    corpusFingerprint: dataset.manifestFingerprint,
    tokenizerVocabularySize: dataset.tokenizer.tokens.length,
    tokenizerArtifactBytes,
    parameterCount: initialized.parameterCount,
    estimatedTrainingBytes: initialized.estimatedTrainingBytes,
  };
}


export interface BersaStreamingStoredCorpusResumeOptions extends BersaStoredCorpusAdmissionOptions {
  /** Current, trusted PostgreSQL rights-ledger lookup. Required before any checkpoint resume. */
  readonly rightsEvidenceProvider?: BersaApprovedRightsEvidenceProvider;
  readonly store: BersaArtifactStore;
  readonly storage: BersaCorpusStoreOptions;
  readonly config: BersaModelConfig;
  readonly dataset?: BersaStoredDatasetOptions;
  readonly training: Omit<BersaStreamingTrainingOptions,
    "store" | "checkpointPrefix" | "optimizerState" | "startingEpoch" | "beforeEpoch"> & {
      readonly checkpointPrefix: string;
    };
}

/** Re-admits the exact stored snapshot before restoring and resuming its checkpoint. */
export async function resumeBersaStreamingFromStoredCorpus(
  options: BersaStreamingStoredCorpusResumeOptions,
): Promise<BersaStreamingStoredCorpusTrainingResult & { readonly resumedFromEpoch: number }> {
  const datasetOptions: BersaStoredDatasetOptions = {
    ...options,
    ...(options.dataset ?? {}),
    vocabularySize: options.dataset?.vocabularySize ?? options.config.vocabularySize,
    sequenceLength: options.dataset?.sequenceLength ?? options.config.maximumSequenceLength,
  };
  if (datasetOptions.vocabularySize !== options.config.vocabularySize
    || (datasetOptions.sequenceLength ?? options.config.maximumSequenceLength) > options.config.maximumSequenceLength) {
    throw new Error("BERSA resume dataset vocabulary or sequence length is incompatible with the model.");
  }
  await assertBersaStoredCorpusAdmitted(options.store, options.storage, options);
  await assertStoredCorpusRightsCurrent(options.store, options.storage, options.rightsEvidenceProvider);
  const dataset = await prepareBersaStoredCorpusDataset(options.store, options.storage, datasetOptions);
  // The 10,000-example target applies to actual training examples only.
  // Validation and test examples remain held out and cannot satisfy this gate.
  await assertBersaGeneratedAsyncExampleCoverage([
    dataset.createTrainingExamples,
  ]);
  const basePrefix = options.training.checkpointPrefix.replace(/^\/+|\/+$/g, "");
  if (!basePrefix || basePrefix.length > 150 || basePrefix.includes("..") || basePrefix.includes("\\")) {
    throw new Error("Invalid BERSA stored-corpus checkpoint prefix.");
  }
  const resumed = await resumeBersaStreamingTrainingFromLatestCheckpoint(
    dataset.createTrainingExamples,
    dataset.createValidationExamples,
    options.config,
    {
      ...options.training,
      store: options.store,
      checkpointPrefix: `${basePrefix}/${dataset.manifestFingerprint}`,
      beforeEpoch: async () => assertStoredCorpusRightsCurrent(
        options.store, options.storage, options.rightsEvidenceProvider,
      ),
    },
  );
  // A rights decision may be revoked while a resumed run is completing.
  // Revalidate again immediately before opening the held-out test partition.
  await assertStoredCorpusRightsCurrent(
    options.store, options.storage, options.rightsEvidenceProvider,
  );
  const testEvaluation = await evaluateBersaAsyncExamples(
    dataset.createTestExamples(), options.config, resumed.weights,
  );
  return {
    ...resumed,
    testEvaluation,
    corpusFingerprint: dataset.manifestFingerprint,
    tokenizerVocabularySize: dataset.tokenizer.tokens.length,
    tokenizerArtifactBytes: encodeBersaTokenizer(dataset.tokenizer),
    parameterCount: countBersaParameters(options.config).total,
    estimatedTrainingBytes: estimateBersaTrainingMemory(options.config).totalBytes,
  };
}
