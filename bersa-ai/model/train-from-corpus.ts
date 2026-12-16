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
