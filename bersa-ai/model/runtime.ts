/**
 * BERSA bounded native inference runtime.
 *
 * This runtime is deliberately independent of any AI vendor. It executes
 * already-loaded BERSA weights and applies explicit memory/context/token
 * limits. It does not fetch artifacts or allocate the 110M model implicitly.
 */
import { countBersaParameters, validateBersaModelConfig, type BersaModelConfig } from "./architecture";
import {
  generateBersaTokens,
  streamBersaTokens,
  type BersaAsyncGenerationOptions,
  type BersaGenerationResult,
  type BersaTokenStreamEvent,
} from "./generation";
import type { BersaModelWeights } from "./model";

export interface BersaRuntimeOptions {
  /** Maximum resident weight bytes accepted by this runtime instance. */
  readonly maximumWeightBytes: number;
  /** Maximum generated tokens per request. */
  readonly maximumNewTokens: number;
  /** Maximum temporary generation memory; defaults to maximumWeightBytes. */
  readonly maximumGenerationMemoryBytes?: number;
  /** Maximum concurrent requests; this synchronous runtime supports one. */
  readonly maximumConcurrentRequests?: 1;
}

export interface BersaRuntimeStatus {
  readonly loaded: boolean;
  readonly modelName: string;
  readonly parameterCount: number;
  readonly estimatedWeightBytes: number;
  readonly maximumWeightBytes: number;
  readonly maximumNewTokens: number;
  readonly estimatedGenerationMemoryBytes: number;
  readonly maximumGenerationMemoryBytes: number;
  readonly activeRequests: number;
  readonly completedRequests: number;
  readonly rejectedRequests: number;
}

export interface BersaRuntimeGenerationOptions {
  readonly maxNewTokens: number;
  readonly temperature?: number;
  readonly topK?: number;
  readonly eosTokenId?: number;
  readonly seed?: number;
}

function estimateActualWeightBytes(weights: BersaModelWeights): number {
  let bytes = weights.tokenEmbeddings.data.byteLength + weights.positionEmbeddings.data.byteLength
    + weights.finalNormScale.byteLength + weights.finalNormBias.byteLength;
  for (const block of weights.blocks) {
    bytes += block.attentionNormScale.byteLength + block.attentionNormBias.byteLength
      + block.queryWeights.data.byteLength + block.queryBias.byteLength
      + block.keyWeights.data.byteLength + block.keyBias.byteLength
      + block.valueWeights.data.byteLength + block.valueBias.byteLength
      + block.attentionOutputWeights.data.byteLength + block.attentionOutputBias.byteLength
      + block.feedForwardNormScale.byteLength + block.feedForwardNormBias.byteLength
      + block.feedForwardUpWeights.data.byteLength + block.feedForwardUpBias.byteLength
      + block.feedForwardDownWeights.data.byteLength + block.feedForwardDownBias.byteLength;
  }
  return bytes;
}

/**
 * A single-model, single-request runtime. The owner controls artifact loading;
 * this class never duplicates model weights and releases its reference on unload.
 */
export class BersaModelRuntime {
  private weights: BersaModelWeights | null;
  private activeRequests = 0;
  private completedRequests = 0;
  private rejectedRequests = 0;
  private readonly weightBytes: number;
  private readonly parameterCount: number;
  private readonly generationMemoryBytes: number;
  private readonly maximumGenerationMemoryBytes: number;

  constructor(
    readonly config: BersaModelConfig,
    weights: BersaModelWeights,
    private readonly options: BersaRuntimeOptions,
  ) {
    validateBersaModelConfig(config);
    if (!Number.isSafeInteger(options.maximumWeightBytes) || options.maximumWeightBytes <= 0
      || !Number.isSafeInteger(options.maximumNewTokens) || options.maximumNewTokens <= 0
      || (options.maximumConcurrentRequests !== undefined && options.maximumConcurrentRequests !== 1)) {
      throw new Error("Invalid BERSA runtime resource limits.");
    }
    this.weightBytes = estimateActualWeightBytes(weights);
    this.parameterCount = countBersaParameters(config).total;
    this.generationMemoryBytes = estimateBersaGenerationMemoryBytes(config);
    this.maximumGenerationMemoryBytes = options.maximumGenerationMemoryBytes ?? options.maximumWeightBytes;
    if (!Number.isSafeInteger(this.maximumGenerationMemoryBytes) || this.maximumGenerationMemoryBytes <= 0) {
      throw new Error("BERSA generation memory budget must be a positive safe integer.");
    }
    if (this.generationMemoryBytes > this.maximumGenerationMemoryBytes) {
      throw new Error("Generation requires an estimated " + this.generationMemoryBytes + " bytes, exceeding the configured " + this.maximumGenerationMemoryBytes + "-byte generation memory budget.");
    }
    if (this.weightBytes > options.maximumWeightBytes) {
      throw new Error(
        `Model weights (${this.weightBytes} bytes) exceed the runtime memory budget (${options.maximumWeightBytes} bytes).`,
      );
    }
    this.validateWeightShapes(weights);
    this.weights = weights;
  }

  private validateWeightShapes(weights: BersaModelWeights): void {
    const hidden = this.config.hiddenSize;
    const feedForward = this.config.feedForwardSize;
    const fail = (): never => {
      throw new Error("BERSA runtime weights do not match the configured architecture.");
    };
    const checkVector = (value: Float32Array, length: number): void => {
      if (!(value instanceof Float32Array) || value.length !== length) fail();
      for (const item of value) if (!Number.isFinite(item)) {
        throw new Error("BERSA runtime weights contain a non-finite parameter.");
      }
    };
    const checkMatrix = (value: { rows: number; columns: number; data: Float32Array }, rows: number, columns: number): void => {
      if (value.rows !== rows || value.columns !== columns || !(value.data instanceof Float32Array)
        || value.data.length !== rows * columns) fail();
      for (const item of value.data) if (!Number.isFinite(item)) {
        throw new Error("BERSA runtime weights contain a non-finite parameter.");
      }
    };

    checkMatrix(weights.tokenEmbeddings, this.config.vocabularySize, hidden);
    checkMatrix(weights.positionEmbeddings, this.config.maximumSequenceLength, hidden);
    checkVector(weights.finalNormScale, hidden);
    checkVector(weights.finalNormBias, hidden);
    if (weights.blocks.length !== this.config.layerCount) fail();

    for (const block of weights.blocks) {
      checkVector(block.attentionNormScale, hidden);
      checkVector(block.attentionNormBias, hidden);
      checkMatrix(block.queryWeights, hidden, hidden);
      checkVector(block.queryBias, hidden);
      checkMatrix(block.keyWeights, hidden, hidden);
      checkVector(block.keyBias, hidden);
      checkMatrix(block.valueWeights, hidden, hidden);
      checkVector(block.valueBias, hidden);
      checkMatrix(block.attentionOutputWeights, hidden, hidden);
      checkVector(block.attentionOutputBias, hidden);
      checkVector(block.feedForwardNormScale, hidden);
      checkVector(block.feedForwardNormBias, hidden);
      checkMatrix(block.feedForwardUpWeights, hidden, feedForward);
      checkVector(block.feedForwardUpBias, feedForward);
      checkMatrix(block.feedForwardDownWeights, feedForward, hidden);
      checkVector(block.feedForwardDownBias, hidden);
    }
  }

  status(): BersaRuntimeStatus {
    return {
      loaded: this.weights !== null,
      modelName: this.config.name,
      parameterCount: this.parameterCount,
      estimatedWeightBytes: this.weightBytes,
      maximumWeightBytes: this.options.maximumWeightBytes,
      maximumNewTokens: this.options.maximumNewTokens,
      estimatedGenerationMemoryBytes: this.generationMemoryBytes,
      maximumGenerationMemoryBytes: this.maximumGenerationMemoryBytes,
      activeRequests: this.activeRequests,
      completedRequests: this.completedRequests,
      rejectedRequests: this.rejectedRequests,
    };
  }

  generate(
    promptTokenIds: readonly number[],
    requestOptions: BersaRuntimeGenerationOptions,
  ): BersaGenerationResult {
    const weights = this.weights;
    if (!weights) {
      this.rejectedRequests += 1;
      throw new Error("BERSA model runtime is unloaded.");
    }
    if (this.activeRequests !== 0) {
      this.rejectedRequests += 1;
      throw new Error("BERSA model runtime is busy; retry after the current generation.");
    }
    if (!Number.isSafeInteger(requestOptions.maxNewTokens) || requestOptions.maxNewTokens <= 0
      || requestOptions.maxNewTokens > this.options.maximumNewTokens) {
      this.rejectedRequests += 1;
      throw new Error("Requested generation length exceeds the BERSA runtime limit.");
    }
    if (promptTokenIds.length === 0 || promptTokenIds.length > this.config.maximumSequenceLength) {
      this.rejectedRequests += 1;
      throw new Error("Prompt length is outside the BERSA runtime context window.");
    }

    this.activeRequests = 1;
    try {
      const result = generateBersaTokens(promptTokenIds, this.config, weights, requestOptions);
      this.completedRequests += 1;
      return result;
    } catch (error) {
      this.rejectedRequests += 1;
      throw error;
    } finally {
      this.activeRequests = 0;
    }
  }

  /** Token-by-token async inference with cancellation and bounded single-request access. */
  async *stream(
    promptTokenIds: readonly number[],
    requestOptions: BersaAsyncGenerationOptions,
  ): AsyncGenerator<BersaTokenStreamEvent, BersaGenerationResult, void> {
    const weights = this.weights;
    if (!weights) {
      this.rejectedRequests += 1;
      throw new Error("BERSA model runtime is unloaded.");
    }
    if (this.activeRequests !== 0) {
      this.rejectedRequests += 1;
      throw new Error("BERSA model runtime is busy; retry after the current generation.");
    }
    if (!Number.isSafeInteger(requestOptions.maxNewTokens) || requestOptions.maxNewTokens <= 0
      || requestOptions.maxNewTokens > this.options.maximumNewTokens) {
      this.rejectedRequests += 1;
      throw new Error("Requested generation length exceeds the BERSA runtime limit.");
    }
    if (promptTokenIds.length === 0 || promptTokenIds.length > this.config.maximumSequenceLength) {
      this.rejectedRequests += 1;
      throw new Error("Prompt length is outside the BERSA runtime context window.");
    }

    this.activeRequests = 1;
    try {
      const iterator = streamBersaTokens(promptTokenIds, this.config, weights, requestOptions);
      while (true) {
        const item = await iterator.next();
        if (item.done) {
          this.completedRequests += 1;
          return item.value;
        }
        yield item.value;
      }
    } catch (error) {
      this.rejectedRequests += 1;
      throw error;
    } finally {
      this.activeRequests = 0;
    }
  }

  /** Release this runtime's reference to model weights. */
  unload(): void {
    if (this.activeRequests !== 0) {
      throw new Error("Cannot unload BERSA model while a generation is active.");
    }
    this.weights = null;
  }
}

/**
 * Exact upper bound for fixed Float32 KV/scratch arrays and final vocabulary
 * logits allocated by one generation. Excludes JS/object and temporary matrix overhead.
 */
export function estimateBersaGenerationMemoryBytes(config: BersaModelConfig): number {
  validateBersaModelConfig(config);
  const perLayer = 2 * config.maximumSequenceLength * config.hiddenSize
    + 2 * config.maximumSequenceLength;
  const bytes = (config.layerCount * perLayer + config.vocabularySize) * Float32Array.BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(bytes)) throw new Error("BERSA generation memory estimate exceeds safe integer limits.");
  return bytes;
}

/** Float32 weight budget estimate; excludes activations and runtime overhead. */
export function estimateBersaRuntimeWeightBytes(config: BersaModelConfig): number {
  return countBersaParameters(config).approximateFloat32WeightBytes;
}
