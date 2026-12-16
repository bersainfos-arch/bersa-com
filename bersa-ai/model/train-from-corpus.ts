/**
 * Complete from-scratch BERSA training pipeline for explicitly authorized records.
 * No external AI provider or pretrained weights are called or loaded.
 */
import {
  prepareTrainingCorpus,
  type CorpusInputRecord,
  type CorpusPreparationReport,
} from "../src/corpus-preparation";
import type { BersaModelConfig } from "./architecture";
import { buildBersaDataset, type BersaDatasetBundle } from "./dataset";
import { assertBersaGeneratedExampleCoverage } from "./training-example-coverage";
import {
  initializeBersaModelWeights,
  type BersaInitializationOptions,
  type BersaInitializationResult,
} from "./initialize";
import {
  evaluateBersaExamples,
  trainBersaModel,
  type BersaTrainingOptions,
  type BersaTrainingResult,
} from "./trainer";

export interface BersaFromCorpusOptions extends BersaTrainingOptions {
  readonly initializationSeed?: number;
  readonly maxEstimatedTrainingBytes?: number;
  readonly sequenceStride?: number;
  /** Opt-in strict corpus gate; source documents are never used as example counts. */
  readonly minimumGeneratedExamplesPerDossier?: number;
  readonly requiredDossierIds?: readonly string[];
}

export interface BersaFromCorpusResult {
  readonly corpus: CorpusPreparationReport;
  readonly dataset: BersaDatasetBundle;
  readonly initialization: Omit<BersaInitializationResult, "weights">;
  readonly training: BersaTrainingResult;
  readonly testEvaluation: ReturnType<typeof evaluateBersaExamples>;
  readonly weights: BersaInitializationResult["weights"];
}

export function trainBersaFromAuthorizedCorpus(
  inputs: readonly CorpusInputRecord[],
  config: BersaModelConfig,
  options: BersaFromCorpusOptions,
): BersaFromCorpusResult {
  const corpus = prepareTrainingCorpus(inputs);
  if (corpus.records.length === 0) {
    throw new Error("No authorized corpus records were accepted for BERSA training.");
  }
  const dataset = buildBersaDataset(
    corpus.records,
    config.vocabularySize,
    config.maximumSequenceLength,
    options.sequenceStride ?? config.maximumSequenceLength,
  );
  if (dataset.splits.train.examples.length === 0) {
    throw new Error("The authorized training split did not produce any next-token examples.");
  }
  if (options.minimumGeneratedExamplesPerDossier !== undefined) {
    const minimum = options.minimumGeneratedExamplesPerDossier;
    const dossierIds = options.requiredDossierIds ?? [];
    if (!Number.isSafeInteger(minimum) || minimum < 1 || dossierIds.length === 0
      || new Set(dossierIds).size !== dossierIds.length) {
      throw new Error("Invalid BERSA generated-example coverage configuration.");
    }
    const counts: Record<string, number> = Object.fromEntries(dossierIds.map((id) => [id, 0]));
    let total = 0;
    for (const split of [dataset.splits.train, dataset.splits.validation, dataset.splits.test]) {
      for (const example of split.examples) {
        const dossierId = example.dossierId ?? "general";
        if (!Object.prototype.hasOwnProperty.call(counts, dossierId)) {
          throw new Error(`BERSA training blocked: generated example has unknown dossier ${dossierId}.`);
        }
        counts[dossierId] = (counts[dossierId] ?? 0) + 1;
        total += 1;
      }
    }
    const required = minimum * dossierIds.length;
    const shortages = dossierIds.filter((id) => (counts[id] ?? 0) < minimum)
      .map((id) => `${id}: ${minimum - (counts[id] ?? 0)} exemple(s) manquant(s)`);
    if (total < required || shortages.length) {
      throw new Error(`BERSA training blocked: ${total}/${required} generated next-token examples; ${shortages.join("; ")}`);
    }
  }
  assertBersaGeneratedExampleCoverage([
    dataset.splits.train.examples, dataset.splits.validation.examples, dataset.splits.test.examples,
  ]);

  const initializationOptions: BersaInitializationOptions = {
    ...(options.initializationSeed !== undefined ? { seed: options.initializationSeed } : {}),
    ...(options.maxEstimatedTrainingBytes !== undefined
      ? { maxEstimatedTrainingBytes: options.maxEstimatedTrainingBytes } : {}),
  };
  const initialized = initializeBersaModelWeights(config, initializationOptions);
  const trainingOptions: BersaTrainingOptions = {
    epochs: options.epochs,
    ...(options.shuffleSeed !== undefined ? { shuffleSeed: options.shuffleSeed } : {}),
    ...(options.maxTrainingExamplesPerEpoch !== undefined
      ? { maxTrainingExamplesPerEpoch: options.maxTrainingExamplesPerEpoch } : {}),
    ...(options.optimizerConfig ? { optimizerConfig: options.optimizerConfig } : {}),
  };
  const training = trainBersaModel(
    dataset.splits.train.examples,
    dataset.splits.validation.examples,
    config,
    initialized.weights,
    trainingOptions,
  );
  const testEvaluation = evaluateBersaExamples(
    dataset.splits.test.examples,
    config,
    initialized.weights,
  );

  return {
    corpus,
    dataset,
    initialization: {
      parameterCount: initialized.parameterCount,
      weightBytes: initialized.weightBytes,
      estimatedTrainingBytes: initialized.estimatedTrainingBytes,
      seed: initialized.seed,
    },
    training,
    testEvaluation,
    weights: initialized.weights,
  };
}
