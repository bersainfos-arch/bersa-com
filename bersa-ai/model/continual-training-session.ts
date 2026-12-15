/**
 * Continual-training entry point: merges current authorized training examples
 * with a persisted replay snapshot before starting a normal durable session.
 *
 * Validation examples remain a separate argument and are never copied into replay.
 */
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import type { AdamWState } from "./training";
import {
  composeBersaContinualTrainingSet,
  type BersaReplayBuffer,
} from "./continual-learning";
import {
  runBersaTrainingSession,
  type BersaTrainingSessionRunOptions,
  type BersaTrainingSessionRunResult,
} from "./training-session-runner";

export interface BersaContinualSessionOptions extends BersaTrainingSessionRunOptions {
  /** Explicitly identified prior TRAIN-split replay snapshot. */
  readonly replayBuffer: BersaReplayBuffer;
}

/**
 * Runs a durable training session on new data plus authorized replay examples.
 * The caller must construct replayBuffer from prior TRAIN splits only.
 */
export async function runBersaContinualTrainingSession(
  store: BersaArtifactStore,
  newTrainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaContinualSessionOptions,
  initialOptimizerState?: AdamWState,
  startingEpoch = 0,
): Promise<BersaTrainingSessionRunResult> {
  if (newTrainingExamples.length === 0) {
    throw new Error("At least one new authorized BERSA training example is required.");
  }
  const combinedTrainingExamples = composeBersaContinualTrainingSet(
    newTrainingExamples,
    options.replayBuffer,
  );
  const { replayBuffer: _replayBuffer, ...sessionOptions } = options;
  return runBersaTrainingSession(
    store,
    combinedTrainingExamples,
    validationExamples,
    config,
    weights,
    sessionOptions,
    initialOptimizerState,
    startingEpoch,
  );
}
