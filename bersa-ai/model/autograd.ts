/**
 * BERSA reverse-mode automatic differentiation for dense matrices.
 * This is the native training foundation; all buffers use Float32Array.
 */
import { matrix, type Matrix } from "./tensor";

export interface ADTensor {
  readonly value: Matrix;
  grad: Float32Array | null;
  backward?: () => void;
}

export class GradientTape {
  private readonly nodes: ADTensor[] = [];

  variable(value: Matrix): ADTensor {
    const node: ADTensor = { value, grad: null };
    this.nodes.push(node);
    return node;
  }

  recordOperation(value: Matrix, backward: (gradient: Float32Array) => void): ADTensor {
    const node: ADTensor = {
      value,
      grad: null,
      backward: () => {
        if (node.grad) backward(node.grad);
      },
    };
    this.nodes.push(node);
    return node;
  }

  backward(output: ADTensor, seed?: Float32Array): void {
    if (!this.nodes.includes(output)) throw new Error("Output tensor does not belong to this gradient tape.");
    if (output.grad) throw new Error("This gradient tape has already backpropagated this output.");
    const initial = seed ?? new Float32Array(output.value.data.length).fill(1);
    if (initial.length !== output.value.data.length) throw new Error("Output gradient shape mismatch.");
    output.grad = new Float32Array(initial);
    for (let index = this.nodes.length - 1; index >= 0; index -= 1) {
      this.nodes[index]!.backward?.();
    }
  }

  clearGradients(): void {
    for (const node of this.nodes) node.grad = null;
  }

  /** Releases graph nodes and their captured activation buffers after evaluation. */
  release(): void {
    for (const node of this.nodes) node.grad = null;
    this.nodes.length = 0;
  }

  get nodeCount(): number {
    return this.nodes.length;
  }
}

function accumulate(target: ADTensor, gradient: Float32Array): void {
  if (gradient.length !== target.value.data.length) throw new Error("Gradient shape mismatch.");
  if (!target.grad) target.grad = new Float32Array(gradient.length);
  for (let i = 0; i < gradient.length; i += 1) {
    target.grad[i] = target.grad[i]! + gradient[i]!;
  }
}

export function adAdd(tape: GradientTape, left: ADTensor, right: ADTensor): ADTensor {
  if (left.value.rows !== right.value.rows || left.value.columns !== right.value.columns) {
    throw new Error("AD addition requires equal matrix shapes.");
  }
  const output = matrix(left.value.rows, left.value.columns);
  for (let i = 0; i < output.data.length; i += 1) {
    output.data[i] = left.value.data[i]! + right.value.data[i]!;
  }
  return tape.recordOperation(output, (gradient) => {
    accumulate(left, gradient);
    accumulate(right, gradient);
  });
}

export function adMatmul(tape: GradientTape, left: ADTensor, right: ADTensor): ADTensor {
  if (left.value.columns !== right.value.rows) throw new Error("AD matrix dimensions are incompatible.");
  const m = left.value.rows;
  const k = left.value.columns;
  const n = right.value.columns;
  const output = matrix(m, n);
  for (let row = 0; row < m; row += 1) {
    for (let inner = 0; inner < k; inner += 1) {
      const a = left.value.data[row * k + inner]!;
      for (let column = 0; column < n; column += 1) {
        const index = row * n + column;
        output.data[index] = output.data[index]! + a * right.value.data[inner * n + column]!;
      }
    }
  }
  return tape.recordOperation(output, (gradient) => {
    const leftGradient = new Float32Array(left.value.data.length);
    const rightGradient = new Float32Array(right.value.data.length);
    for (let row = 0; row < m; row += 1) {
      for (let inner = 0; inner < k; inner += 1) {
        for (let column = 0; column < n; column += 1) {
          const g = gradient[row * n + column]!;
          leftGradient[row * k + inner] = leftGradient[row * k + inner]! + g * right.value.data[inner * n + column]!;
          rightGradient[inner * n + column] = rightGradient[inner * n + column]! + left.value.data[row * k + inner]! * g;
        }
      }
    }
    accumulate(left, leftGradient);
    accumulate(right, rightGradient);
  });
}

export function adAddBias(tape: GradientTape, input: ADTensor, bias: ADTensor): ADTensor {
  if (bias.value.rows !== 1 || bias.value.columns !== input.value.columns) {
    throw new Error("AD bias must be a single row matching the input width.");
  }
  const rows = input.value.rows;
  const columns = input.value.columns;
  const output = matrix(rows, columns);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = row * columns + column;
      output.data[index] = input.value.data[index]! + bias.value.data[column]!;
    }
  }
  return tape.recordOperation(output, (gradient) => {
    const biasGradient = new Float32Array(columns);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const value = gradient[row * columns + column]!;
        biasGradient[column] = biasGradient[column]! + value;
      }
    }
    accumulate(input, gradient);
    accumulate(bias, biasGradient);
  });
}

export function adLayerNorm(
  tape: GradientTape,
  input: ADTensor,
  scale: ADTensor,
  bias: ADTensor,
  epsilon = 1e-5,
): ADTensor {
  const rows = input.value.rows;
  const columns = input.value.columns;
  if (scale.value.data.length !== columns || bias.value.data.length !== columns || !(epsilon > 0)) {
    throw new Error("AD LayerNorm parameters or epsilon are invalid.");
  }
  const output = matrix(rows, columns);
  const normalized = new Float32Array(rows * columns);
  const inverseStd = new Float32Array(rows);
  for (let row = 0; row < rows; row += 1) {
    const offset = row * columns;
    let mean = 0;
    for (let column = 0; column < columns; column += 1) mean += input.value.data[offset + column]!;
    mean /= columns;
    let variance = 0;
    for (let column = 0; column < columns; column += 1) {
      const centered = input.value.data[offset + column]! - mean;
      variance += centered * centered;
    }
    variance /= columns;
    inverseStd[row] = 1 / Math.sqrt(variance + epsilon);
    for (let column = 0; column < columns; column += 1) {
      const index = offset + column;
      normalized[index] = (input.value.data[index]! - mean) * inverseStd[row]!;
      output.data[index] = normalized[index]! * scale.value.data[column]! + bias.value.data[column]!;
    }
  }
  return tape.recordOperation(output, (gradient) => {
    const inputGradient = new Float32Array(rows * columns);
    const scaleGradient = new Float32Array(columns);
    const biasGradient = new Float32Array(columns);
    for (let row = 0; row < rows; row += 1) {
      const offset = row * columns;
      let sum = 0;
      let sumNormalized = 0;
      for (let column = 0; column < columns; column += 1) {
        const index = offset + column;
        const g = gradient[index]!;
        const scaled = g * scale.value.data[column]!;
        inputGradient[index] = scaled;
        sum += scaled;
        sumNormalized += scaled * normalized[index]!;
        scaleGradient[column] = scaleGradient[column]! + g * normalized[index]!;
        biasGradient[column] = biasGradient[column]! + g;
      }
      for (let column = 0; column < columns; column += 1) {
        const index = offset + column;
        inputGradient[index] = inverseStd[row]! / columns
          * (columns * inputGradient[index]! - sum - normalized[index]! * sumNormalized);
      }
    }
    accumulate(input, inputGradient);
    accumulate(scale, scaleGradient);
    accumulate(bias, biasGradient);
  });
}

export function adGelu(tape: GradientTape, input: ADTensor): ADTensor {
  const output = matrix(input.value.rows, input.value.columns);
  const coefficient = Math.sqrt(2 / Math.PI);
  const derivativeConstant = 0.044715;
  for (let i = 0; i < output.data.length; i += 1) {
    const x = input.value.data[i]!;
    const inner = coefficient * (x + derivativeConstant * x * x * x);
    output.data[i] = 0.5 * x * (1 + Math.tanh(inner));
  }
  return tape.recordOperation(output, (gradient) => {
    const inputGradient = new Float32Array(gradient.length);
    for (let i = 0; i < gradient.length; i += 1) {
      const x = input.value.data[i]!;
      const inner = coefficient * (x + derivativeConstant * x * x * x);
      const tanhInner = Math.tanh(inner);
      const derivativeInner = coefficient * (1 + 3 * derivativeConstant * x * x);
      const derivative = 0.5 * (1 + tanhInner)
        + 0.5 * x * (1 - tanhInner * tanhInner) * derivativeInner;
      inputGradient[i] = gradient[i]! * derivative;
    }
    accumulate(input, inputGradient);
  });
}

export function adCausalAttention(
  tape: GradientTape,
  query: ADTensor,
  key: ADTensor,
  value: ADTensor,
  headCount: number,
): ADTensor {
  const sequence = query.value.rows;
  const hidden = query.value.columns;
  if (key.value.rows !== sequence || value.value.rows !== sequence
    || key.value.columns !== hidden || value.value.columns !== hidden
    || !Number.isSafeInteger(headCount) || headCount <= 0 || hidden % headCount !== 0) {
    throw new Error("AD attention tensors or head count are incompatible.");
  }
  const headSize = hidden / headCount;
  const scale = 1 / Math.sqrt(headSize);
  const output = matrix(sequence, hidden);
  const probabilitiesByPosition: Float32Array[][] = [];

  for (let head = 0; head < headCount; head += 1) {
    const headOffset = head * headSize;
    const headProbabilities: Float32Array[] = [];
    for (let position = 0; position < sequence; position += 1) {
      const scores = new Float32Array(position + 1);
      let maximum = Number.NEGATIVE_INFINITY;
      for (let prior = 0; prior <= position; prior += 1) {
        let dot = 0;
        for (let dimension = 0; dimension < headSize; dimension += 1) {
          dot += query.value.data[position * hidden + headOffset + dimension]!
            * key.value.data[prior * hidden + headOffset + dimension]!;
        }
        scores[prior] = dot * scale;
        maximum = Math.max(maximum, scores[prior]!);
      }
      let total = 0;
      for (let prior = 0; prior <= position; prior += 1) {
        scores[prior] = Math.exp(scores[prior]! - maximum);
        total += scores[prior]!;
      }
      for (let prior = 0; prior <= position; prior += 1) scores[prior] = scores[prior]! / total;
      headProbabilities.push(scores);
      for (let dimension = 0; dimension < headSize; dimension += 1) {
        let weighted = 0;
        for (let prior = 0; prior <= position; prior += 1) {
          weighted += scores[prior]! * value.value.data[prior * hidden + headOffset + dimension]!;
        }
        output.data[position * hidden + headOffset + dimension] = weighted;
      }
    }
    probabilitiesByPosition.push(headProbabilities);
  }

  return tape.recordOperation(output, (gradient) => {
    const queryGradient = new Float32Array(query.value.data.length);
    const keyGradient = new Float32Array(key.value.data.length);
    const valueGradient = new Float32Array(value.value.data.length);
    for (let head = 0; head < headCount; head += 1) {
      const headOffset = head * headSize;
      for (let position = 0; position < sequence; position += 1) {
        const probabilities = probabilitiesByPosition[head]![position]!;
        const probabilityGradient = new Float32Array(position + 1);
        for (let prior = 0; prior <= position; prior += 1) {
          let dot = 0;
          for (let dimension = 0; dimension < headSize; dimension += 1) {
            const g = gradient[position * hidden + headOffset + dimension]!;
            valueGradient[prior * hidden + headOffset + dimension] =
              valueGradient[prior * hidden + headOffset + dimension]! + probabilities[prior]! * g;
            dot += g * value.value.data[prior * hidden + headOffset + dimension]!;
          }
          probabilityGradient[prior] = dot;
        }
        let weightedProbabilityGradient = 0;
        for (let prior = 0; prior <= position; prior += 1) {
          weightedProbabilityGradient += probabilities[prior]! * probabilityGradient[prior]!;
        }
        for (let prior = 0; prior <= position; prior += 1) {
          const scoreGradient = probabilities[prior]!
            * (probabilityGradient[prior]! - weightedProbabilityGradient) * scale;
          for (let dimension = 0; dimension < headSize; dimension += 1) {
            const qIndex = position * hidden + headOffset + dimension;
            const kIndex = prior * hidden + headOffset + dimension;
            queryGradient[qIndex] = queryGradient[qIndex]! + scoreGradient * key.value.data[kIndex]!;
            keyGradient[kIndex] = keyGradient[kIndex]! + scoreGradient * query.value.data[qIndex]!;
          }
        }
      }
    }
    accumulate(query, queryGradient);
    accumulate(key, keyGradient);
    accumulate(value, valueGradient);
  });
}

export function adLinear(tape: GradientTape, input: ADTensor, weights: ADTensor, bias: ADTensor): ADTensor {
  return adAddBias(tape, adMatmul(tape, input, weights), bias);
}
