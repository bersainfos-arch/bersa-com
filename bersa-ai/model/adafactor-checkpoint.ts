/**
 * Durable checkpoints for BERSA's factored Adafactor optimizer.
 * The existing AdamW checkpoint format remains backward-compatible.
 */
import type { BersaModelConfig } from "./architecture";
import { decodeBersaCheckpoint, encodeBersaCheckpoint, encodeBersaCheckpointChunks, type BersaCheckpoint } from "./checkpoint";
import { GradientTape } from "./autograd";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import {
  createDifferentiableBersaModelCheckpoint, decodeDifferentiableBersaModelCheckpoint,
} from "./model-checkpoint";
import { getBersaTrainableParameters } from "./train-step";
import {
  BERSA_ADAFACTOR_DEFAULTS, createAdafactorState,
  type AdafactorConfig, type AdafactorState,
} from "./training";

export interface RestoredBersaAdafactorCheckpoint {
  readonly weights: DifferentiableBersaModelWeights;
  readonly optimizerState: AdafactorState;
  readonly optimizerConfig: AdafactorConfig;
  readonly createdAt: string;
  readonly completedEpoch: number;
  readonly completedBatch: number;
}

const ROW = "optimizer.adafactor.row.";
const COLUMN = "optimizer.adafactor.column.";
const VECTOR = "optimizer.adafactor.vector.";

function validateConfig(config: AdafactorConfig): void {
  if (![config.learningRate, config.beta2, config.epsilon, config.weightDecay,
    config.maxGradientNorm].every(Number.isFinite)
    || !(config.learningRate > 0) || !(config.beta2 >= 0 && config.beta2 < 1)
    || !(config.epsilon > 0) || !(config.weightDecay >= 0) || !(config.maxGradientNorm > 0)) {
    throw new Error("Adafactor settings are invalid.");
  }
}

function createBersaAdafactorCheckpoint(
  config: BersaModelConfig, weights: DifferentiableBersaModelWeights,
  state: AdafactorState, optimizerConfig: AdafactorConfig = BERSA_ADAFACTOR_DEFAULTS,
  createdAt = new Date().toISOString(), completedEpoch = 0, completedBatch = completedEpoch,
): BersaCheckpoint {
  validateConfig(optimizerConfig);
  if (!Number.isSafeInteger(state.step) || state.step < 0
    || !Number.isSafeInteger(completedEpoch) || completedEpoch < 0
    || !Number.isSafeInteger(completedBatch) || completedBatch < 0
    || !(state.rowMoments instanceof Map) || !(state.columnMoments instanceof Map)
    || !(state.vectorMoments instanceof Map)) throw new Error("Adafactor checkpoint state is invalid.");

  const model = createDifferentiableBersaModelCheckpoint(config, weights, createdAt);
  const parameters = getBersaTrainableParameters(weights);
  const expectedRows = new Map<string, number>();
  const expectedColumns = new Map<string, number>();
  const expectedVectors = new Map<string, number>();
  for (const p of parameters) {
    if (p.rows > 1 && p.columns > 1) {
      expectedRows.set(p.name, p.rows); expectedColumns.set(p.name, p.columns);
    } else expectedVectors.set(p.name, p.values.length);
  }
  const checkMap = (map: Map<string, Float32Array>, expected: Map<string, number>, label: string) => {
    if (map.size !== (state.step === 0 ? 0 : expected.size)) {
      throw new Error(`Adafactor checkpoint has incomplete ${label} statistics.`);
    }
    for (const [name, values] of map) {
      if (expected.get(name) !== values.length) throw new Error(`Adafactor ${label} shape mismatch: ${name}.`);
      for (const value of values) if (!Number.isFinite(value) || value < 0) {
        throw new Error(`Adafactor ${label} contains an invalid value: ${name}.`);
      }
    }
  };
  checkMap(state.rowMoments, expectedRows, "row");
  checkMap(state.columnMoments, expectedColumns, "column");
  checkMap(state.vectorMoments, expectedVectors, "vector");

  const tensors = [...model.tensors];
  const append = (prefix: string, map: Map<string, Float32Array>) => {
    for (const [name, values] of map) {
      tensors.push({ name: prefix + name, shape: [values.length], values });
    }
  };
  append(ROW, state.rowMoments); append(COLUMN, state.columnMoments); append(VECTOR, state.vectorMoments);
  return {
    ...model,
    metadata: {
      ...model.metadata, optimizerType: "adafactor-v1", optimizerStep: state.step, completedEpoch, completedBatch,
      learningRate: optimizerConfig.learningRate, beta2: optimizerConfig.beta2,
      epsilon: optimizerConfig.epsilon, weightDecay: optimizerConfig.weightDecay,
      maxGradientNorm: optimizerConfig.maxGradientNorm,
    },
    tensors,
  };
}

/** Legacy single-buffer encoder, retained for existing callers and sessions. */
export function encodeBersaAdafactorCheckpoint(
  config: BersaModelConfig, weights: DifferentiableBersaModelWeights,
  state: AdafactorState, optimizerConfig: AdafactorConfig = BERSA_ADAFACTOR_DEFAULTS,
  createdAt = new Date().toISOString(), completedEpoch = 0, completedBatch = completedEpoch,
): Uint8Array {
  return encodeBersaCheckpoint(createBersaAdafactorCheckpoint(
    config, weights, state, optimizerConfig, createdAt, completedEpoch, completedBatch,
  ));
}

/** Bounded-memory encoder for durable chunk-by-chunk persistence. */
export function* encodeBersaAdafactorCheckpointChunks(
  config: BersaModelConfig, weights: DifferentiableBersaModelWeights,
  state: AdafactorState, optimizerConfig: AdafactorConfig = BERSA_ADAFACTOR_DEFAULTS,
  createdAt = new Date().toISOString(), completedEpoch = 0, completedBatch = completedEpoch,
  chunkBytes = 1024 * 1024,
): Generator<Uint8Array, void, void> {
  yield* encodeBersaCheckpointChunks(createBersaAdafactorCheckpoint(
    config, weights, state, optimizerConfig, createdAt, completedEpoch, completedBatch,
  ), chunkBytes);
}

export function decodeBersaAdafactorCheckpoint(
  source: Uint8Array | BersaCheckpoint, config: BersaModelConfig, tape: GradientTape = new GradientTape(),
): RestoredBersaAdafactorCheckpoint {
  const checkpoint = source instanceof Uint8Array ? decodeBersaCheckpoint(source) : source;
  if (checkpoint.metadata.optimizerType !== "adafactor-v1") {
    throw new Error("Checkpoint does not contain an Adafactor optimizer state.");
  }
  const step = checkpoint.metadata.optimizerStep;
  const completedEpoch = checkpoint.metadata.completedEpoch ?? 0;
  // Older checkpoints used completedEpoch as the batch cursor; retain safe legacy resume.
  const completedBatch = checkpoint.metadata.completedBatch ?? completedEpoch;
  if (typeof step !== "number" || !Number.isSafeInteger(step) || step < 0
    || typeof completedEpoch !== "number" || !Number.isSafeInteger(completedEpoch) || completedEpoch < 0
    || typeof completedBatch !== "number" || !Number.isSafeInteger(completedBatch) || completedBatch < 0) {
    throw new Error("Adafactor checkpoint step or epoch is invalid.");
  }
  const read = (key: keyof AdafactorConfig): number => {
    const value = checkpoint.metadata[String(key)];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Missing Adafactor setting: ${String(key)}.`);
    return value;
  };
  const optimizerConfig: AdafactorConfig = {
    learningRate: read("learningRate"), beta2: read("beta2"), epsilon: read("epsilon"),
    weightDecay: read("weightDecay"), maxGradientNorm: read("maxGradientNorm"),
  };
  validateConfig(optimizerConfig);

  const modelTensors = checkpoint.tensors.filter((t) =>
    !t.name.startsWith(ROW) && !t.name.startsWith(COLUMN) && !t.name.startsWith(VECTOR));
  const modelCheckpoint: BersaCheckpoint = { ...checkpoint, tensors: modelTensors };
  const weights = decodeDifferentiableBersaModelCheckpoint(modelCheckpoint, config, tape);
  const parameters = getBersaTrainableParameters(weights);
  const state = createAdafactorState();
  state.step = step;
  const expected = new Map<string, { kind: "row" | "column" | "vector"; length: number }>();
  for (const p of parameters) {
    if (p.rows > 1 && p.columns > 1) {
      expected.set(ROW + p.name, { kind: "row", length: p.rows });
      expected.set(COLUMN + p.name, { kind: "column", length: p.columns });
    } else expected.set(VECTOR + p.name, { kind: "vector", length: p.values.length });
  }
  for (const tensor of checkpoint.tensors) {
    const entry = [...expected.entries()].find(([prefixName]) => tensor.name === prefixName);
    if (!entry) {
      if (tensor.name.startsWith(ROW) || tensor.name.startsWith(COLUMN) || tensor.name.startsWith(VECTOR)) {
        throw new Error(`Unexpected Adafactor tensor: ${tensor.name}.`);
      }
      continue;
    }
    const [key, descriptor] = entry;
    if (tensor.shape.length !== 1 || tensor.shape[0] !== descriptor.length
      || tensor.values.length !== descriptor.length) throw new Error(`Adafactor tensor shape mismatch: ${key}.`);
    for (const value of tensor.values) if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Adafactor tensor contains an invalid value: ${key}.`);
    }
    const name = key.slice(key.indexOf("optimizer.adafactor.") + "optimizer.adafactor.".length);
    const separator = name.indexOf(".");
    const kind = name.slice(0, separator);
    const parameterName = name.slice(separator + 1);
    const destination = kind === "row" ? state.rowMoments : kind === "column" ? state.columnMoments : state.vectorMoments;
    if (destination.has(parameterName)) throw new Error(`Duplicate Adafactor tensor: ${key}.`);
    destination.set(parameterName, new Float32Array(tensor.values));
  }
  if (state.rowMoments.size !== (step ? parameters.filter(p => p.rows > 1 && p.columns > 1).length : 0)
    || state.columnMoments.size !== (step ? parameters.filter(p => p.rows > 1 && p.columns > 1).length : 0)
    || state.vectorMoments.size !== (step ? parameters.filter(p => p.rows === 1 || p.columns === 1).length : 0)) {
    throw new Error("Adafactor checkpoint has incomplete optimizer statistics.");
  }
  return { weights, optimizerState: state, optimizerConfig, createdAt: checkpoint.createdAt, completedEpoch, completedBatch };
}
