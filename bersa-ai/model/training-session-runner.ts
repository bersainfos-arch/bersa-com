/**
 * Sequential epoch runner that awaits persistent session storage after every
 * completed epoch. This is the safe bridge between the synchronous trainer
 * and asynchronous stores such as the BERSA-owned R2 adapter.
 */
import type { BersaModelConfig } from "./architecture";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { BersaTrainingExample } from "./dataset";
import type { BersaArtifactStore } from "./artifact-store";
import { decodeBersaTrainingCheckpoint } from "./training-checkpoint";
import type { AdamWState } from "./training";
import {
  trainBersaModel,
  type BersaEpochMetrics,
  type BersaEpochSnapshot,
  type BersaTrainingOptions,
} from "./trainer";
import {
  loadBersaTrainingSession,
  saveBersaTrainingSession,
  type BersaTrainingSessionManifest,
} from "./training-session-store";

export interface BersaTrainingSessionRunOptions extends Omit<BersaTrainingOptions, "onEpochEnd" | "startingEpoch"> {
  readonly sessionId: string;
  readonly modelName: string;
  readonly statusAfterRun?: "paused" | "completed";
}

export interface BersaTrainingSessionRunResult {
  readonly manifest: BersaTrainingSessionManifest;
  readonly history: readonly BersaEpochMetrics[];
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdamWState;
}

/** Runs one epoch at a time and waits for its durable checkpoint before continuing. */
export async function runBersaTrainingSession(
  store: BersaArtifactStore,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  weights: DifferentiableBersaModelWeights,
  options: BersaTrainingSessionRunOptions,
  initialOptimizerState?: AdamWState,
  startingEpoch = 0,
): Promise<BersaTrainingSessionRunResult> {
  if (!Number.isSafeInteger(options.epochs) || options.epochs <= 0) {
    throw new Error("Training epoch count must be a positive integer.");
  }
  if (!Number.isSafeInteger(startingEpoch) || startingEpoch < 0) {
    throw new Error("Starting epoch must be a non-negative safe integer.");
  }
  let optimizerState = initialOptimizerState;
  let completedEpoch = startingEpoch;
  let manifest: BersaTrainingSessionManifest | null = null;
  const history: BersaEpochMetrics[] = [];

  for (let index = 0; index < options.epochs; index += 1) {
    const snapshots: BersaEpochSnapshot[] = [];
    const result = trainBersaModel(
      trainingExamples,
      validationExamples,
      config,
      weights,
      {
        epochs: 1,
        ...(options.shuffleSeed !== undefined ? { shuffleSeed: options.shuffleSeed } : {}),
        ...(options.maxTrainingExamplesPerEpoch !== undefined
          ? { maxTrainingExamplesPerEpoch: options.maxTrainingExamplesPerEpoch }
          : {}),
        ...(options.optimizerConfig !== undefined ? { optimizerConfig: options.optimizerConfig } : {}),
        startingEpoch: completedEpoch,
        onEpochEnd: (value) => { snapshots.push(value); },
      },
      optimizerState,
    );
    const current = snapshots[0];
    if (!current) throw new Error("Training epoch did not produce a checkpoint snapshot.");
    optimizerState = result.optimizerState;
    manifest = await saveBersaTrainingSession(store, {
      sessionId: options.sessionId,
      modelName: options.modelName,
      status: index === options.epochs - 1 ? (options.statusAfterRun ?? "paused") : "running",
      checkpointBytes: current.checkpointBytes,
      metrics: current.metrics,
      languageMetrics: current.languageMetrics,
      dossierMetrics: current.dossierMetrics,
    });
    history.push(current.metrics);
    completedEpoch = current.metrics.epoch;
  }

  if (!manifest) throw new Error("Training session did not complete an epoch.");
  return { manifest, history, weights, optimizerState: optimizerState! };
}

/** Restore the latest published revision and continue the same training session. */
export async function resumeBersaTrainingSession(
  store: BersaArtifactStore,
  sessionId: string,
  trainingExamples: readonly BersaTrainingExample[],
  validationExamples: readonly BersaTrainingExample[],
  config: BersaModelConfig,
  options: Omit<BersaTrainingSessionRunOptions, "sessionId" | "modelName">,
): Promise<BersaTrainingSessionRunResult> {
  const saved = await loadBersaTrainingSession(store, sessionId);
  const restored = decodeBersaTrainingCheckpoint(saved.checkpointBytes, config, new GradientTape());
  if (restored.completedEpoch !== saved.manifest.completedEpoch
    || restored.optimizerState.step !== saved.manifest.optimizerStep) {
    throw new Error("Training session manifest and checkpoint progress do not match; resume was refused.");
  }
  return runBersaTrainingSession(
    store,
    trainingExamples,
    validationExamples,
    config,
    restored.weights,
    {
      ...options,
      // Preserve the exact optimizer hyperparameters saved with the checkpoint
      // unless the caller explicitly requests a new configuration.
      optimizerConfig: options.optimizerConfig ?? restored.optimizerConfig,
      sessionId,
      modelName: saved.manifest.modelName,
    },
    restored.optimizerState,
    saved.manifest.completedEpoch,
  );
}
