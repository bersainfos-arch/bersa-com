/**
 * BERSA native tensor primitives.
 * Pure TypeScript / TypedArray implementation; no external numerical runtime.
 * Matrices are row-major Float32Array buffers.
 */

export interface Matrix {
  readonly rows: number;
  readonly columns: number;
  readonly data: Float32Array;
}

export function matrix(rows: number, columns: number, data?: Float32Array): Matrix {
  if (!Number.isSafeInteger(rows) || rows <= 0 || !Number.isSafeInteger(columns) || columns <= 0) {
    throw new Error("Matrix dimensions must be positive safe integers.");
  }
  const size = rows * columns;
  if (!Number.isSafeInteger(size)) throw new Error("Matrix is too large.");
  if (data && data.length !== size) throw new Error("Matrix data length does not match its shape.");
  return { rows, columns, data: data ?? new Float32Array(size) };
}

export function assertSameShape(left: Matrix, right: Matrix): void {
  if (left.rows !== right.rows || left.columns !== right.columns) {
    throw new Error("Matrix shapes must match.");
  }
}

/**
 * Cache-tiled row-major matrix multiplication.
 * The inner reduction order for each output element remains ascending, while
 * small tiles improve locality for larger projection matrices.
 */
export function matmul(left: Matrix, right: Matrix): Matrix {
  if (left.columns !== right.rows) throw new Error("Matrix dimensions are not compatible for multiplication.");
  const output = matrix(left.rows, right.columns);
  const tile = 32;
  for (let rowStart = 0; rowStart < left.rows; rowStart += tile) {
    const rowEnd = Math.min(rowStart + tile, left.rows);
    for (let columnStart = 0; columnStart < right.columns; columnStart += tile) {
      const columnEnd = Math.min(columnStart + tile, right.columns);
      for (let innerStart = 0; innerStart < left.columns; innerStart += tile) {
        const innerEnd = Math.min(innerStart + tile, left.columns);
        for (let row = rowStart; row < rowEnd; row += 1) {
          const leftOffset = row * left.columns;
          const outputOffset = row * right.columns;
          for (let inner = innerStart; inner < innerEnd; inner += 1) {
            const value = left.data[leftOffset + inner]!;
            const rightOffset = inner * right.columns;
            for (let column = columnStart; column < columnEnd; column += 1) {
              const index = outputOffset + column;
              output.data[index] = output.data[index]! + value * right.data[rightOffset + column]!;
            }
          }
        }
      }
    }
  }
  return output;
}

export function addMatrices(left: Matrix, right: Matrix): Matrix {
  assertSameShape(left, right);
  const output = matrix(left.rows, left.columns);
  for (let i = 0; i < output.data.length; i += 1) {
    output.data[i] = left.data[i]! + right.data[i]!;
  }
  return output;
}

export function addVector(matrixValue: Matrix, vector: Float32Array): Matrix {
  if (matrixValue.columns !== vector.length) throw new Error("Vector width must match matrix columns.");
  const output = matrix(matrixValue.rows, matrixValue.columns);
  for (let row = 0; row < matrixValue.rows; row += 1) {
    const offset = row * matrixValue.columns;
    for (let column = 0; column < matrixValue.columns; column += 1) {
      output.data[offset + column] = matrixValue.data[offset + column]! + vector[column]!;
    }
  }
  return output;
}

export function layerNorm(input: Matrix, scale: Float32Array, bias: Float32Array, epsilon = 1e-5): Matrix {
  if (scale.length !== input.columns || bias.length !== input.columns) {
    throw new Error("LayerNorm parameters must match the hidden dimension.");
  }
  if (!(epsilon > 0)) throw new Error("LayerNorm epsilon must be positive.");
  const output = matrix(input.rows, input.columns);
  for (let row = 0; row < input.rows; row += 1) {
    const offset = row * input.columns;
    let mean = 0;
    for (let column = 0; column < input.columns; column += 1) mean += input.data[offset + column]!;
    mean /= input.columns;
    let variance = 0;
    for (let column = 0; column < input.columns; column += 1) {
      const centered = input.data[offset + column]! - mean;
      variance += centered * centered;
    }
    variance /= input.columns;
    const inverseStd = 1 / Math.sqrt(variance + epsilon);
    for (let column = 0; column < input.columns; column += 1) {
      output.data[offset + column] = (input.data[offset + column]! - mean) * inverseStd * scale[column]! + bias[column]!;
    }
  }
  return output;
}

export function gelu(input: Matrix): Matrix {
  const output = matrix(input.rows, input.columns);
  const coefficient = Math.sqrt(2 / Math.PI);
  for (let i = 0; i < input.data.length; i += 1) {
    const x = input.data[i]!;
    output.data[i] = 0.5 * x * (1 + Math.tanh(coefficient * (x + 0.044715 * x * x * x)));
  }
  return output;
}

export function softmax(values: Float32Array): Float32Array {
  if (values.length === 0) throw new Error("Softmax requires at least one value.");
  let maximum = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!Number.isFinite(value)) throw new Error("Softmax input must contain finite values.");
    maximum = Math.max(maximum, value);
  }
  const output = new Float32Array(values.length);
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    output[i] = Math.exp(values[i]! - maximum);
    total += output[i]!;
  }
  for (let i = 0; i < output.length; i += 1) output[i] = output[i]! / total;
  return output;
}

export function linear(input: Matrix, weights: Matrix, bias?: Float32Array): Matrix {
  if (input.columns !== weights.rows) throw new Error("Linear layer input width does not match weight rows.");
  const projected = matmul(input, weights);
  return bias ? addVector(projected, bias) : projected;
}

/**
 * Causal attention using online, numerically stable softmax.
 * It avoids allocating score and probability arrays for every token/head.
 * Each position only keeps one small Float64 accumulator for its head output.
 */
export function causalSelfAttention(
  query: Matrix,
  key: Matrix,
  value: Matrix,
  headCount: number,
): Matrix {
  if (query.rows !== key.rows || query.rows !== value.rows
    || query.columns !== key.columns || query.columns !== value.columns) {
    throw new Error("Query, key and value shapes must match.");
  }
  if (!Number.isSafeInteger(headCount) || headCount <= 0 || query.columns % headCount !== 0) {
    throw new Error("Hidden size must be divisible by a positive attention head count.");
  }
  const sequenceLength = query.rows;
  const hiddenSize = query.columns;
  const headSize = hiddenSize / headCount;
  const output = matrix(sequenceLength, hiddenSize);
  const scale = 1 / Math.sqrt(headSize);

  for (let head = 0; head < headCount; head += 1) {
    const headOffset = head * headSize;
    const accumulator = new Float64Array(headSize);
    for (let position = 0; position < sequenceLength; position += 1) {
      accumulator.fill(0);
      let runningMaximum = Number.NEGATIVE_INFINITY;
      let denominator = 0;
      const queryOffset = position * hiddenSize + headOffset;
      for (let prior = 0; prior <= position; prior += 1) {
        const keyOffset = prior * hiddenSize + headOffset;
        let score = 0;
        for (let dimension = 0; dimension < headSize; dimension += 1) {
          score += query.data[queryOffset + dimension]! * key.data[keyOffset + dimension]!;
        }
        score *= scale;
        const nextMaximum = Math.max(runningMaximum, score);
        const oldScale = runningMaximum === Number.NEGATIVE_INFINITY
          ? 0
          : Math.exp(runningMaximum - nextMaximum);
        const newScale = Math.exp(score - nextMaximum);
        denominator = denominator * oldScale + newScale;
        const valueOffset = prior * hiddenSize + headOffset;
        for (let dimension = 0; dimension < headSize; dimension += 1) {
          accumulator[dimension] = accumulator[dimension]! * oldScale
            + newScale * value.data[valueOffset + dimension]!;
        }
        runningMaximum = nextMaximum;
      }
      const outputOffset = position * hiddenSize + headOffset;
      for (let dimension = 0; dimension < headSize; dimension += 1) {
        output.data[outputOffset + dimension] = accumulator[dimension]! / denominator;
      }
    }
  }
  return output;
}
