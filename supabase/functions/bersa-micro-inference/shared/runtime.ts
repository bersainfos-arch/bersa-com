/**
 * BERSA bounded native inference runtime.
 *
 * This runtime is deliberately independent of any AI vendor. It executes
 * already-loaded BERSA weights and applies explicit memory/context/token
 * limits. It does not fetch artifacts or allocate the 110M model implicitly.
 */
import { countBersaParameters, validateBersaModelConfig, type BersaModelConfig } from "./architecture.ts";
import {
  generateBersaTokens,
  streamBersaTokens,
  type BersaAsyncGenerationOptions,
  type BersaGenerationResult,
  type BersaTokenStreamEvent,
} from "./generation.ts";
import type { BersaModelWeights } from "./model.ts";
import { BersaMemoryMonitor, type BersaMemorySnapshot, type BersaMemoryTelemetry } from "./memory-telemetry.ts";

export type BersaMemorySamplePhase = "weights-loaded" | "generation-start" | "token" | "generation-end" | "unloaded";

export interface BersaRuntimeOptions {
  /** Maximum resident weight bytes accepted by this runtime instance. */
  readonly maximumWeightBytes: number;
  /** Maximum generated tokens per request. */
  readonly maximumNewTokens: number;
  /** Maximum concurrent requests; this synchronous runtime supports one. */
  readonly maximumConcurrentRequests?: 1;
  /** Optional host-provided sampler; e.g. Node/Bun process.memoryUsage(). */
  readonly sampleMemory?: (phase: BersaMemorySamplePhase) => BersaMemorySnapshot;
}

export interface BersaRuntimeStatus {
  readonly loaded: boolean;
  readonly modelName: string;
  readonly parameterCount: number;
  readonly estimatedWeightBytes: number;
  readonly maximumWeightBytes: number;
  readonly maximumNewTokens: number;
  readonly activeRequests: number;
  readonly completedRequests: number;
  readonly rejectedRequests: number;
  readonly memoryTelemetry: BersaMemoryTelemetry;
  readonly memorySampleFailures: number;
}

export interface BersaRuntimeGenerationOptions {
  readonly maxNewTokens: number;
  readonly temperature?: number;
  readonly topK?: number;
  readonly eosTokenId?: number;
  readonly bannedTokenIds?: readonly number[];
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
  private readonly memoryMonitor = new BersaMemoryMonitor();
  private memorySampleFailures = 0;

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
    if (this.weightBytes > options.maximumWeightBytes) {
      throw new Error(
        `Model weights (${this.weightBytes} bytes) exceed the runtime memory budget (${options.maximumWeightBytes} bytes).`,
      );
    }
    this.validateWeightShapes(weights);
    this.weights = weights;
    this.sampleMemory("weights-loaded");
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

  private sampleMemory(phase: BersaMemorySamplePhase): void {
    if (!this.options.sampleMemory) return;
    try {
      this.memoryMonitor.record(this.options.sampleMemory(phase));
    } catch {
      // Telemetry must never interrupt inference; failures remain visible in status.
      this.memorySampleFailures += 1;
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
      activeRequests: this.activeRequests,
      completedRequests: this.completedRequests,
      rejectedRequests: this.rejectedRequests,
      memoryTelemetry: this.memoryMonitor.snapshot(),
      memorySampleFailures: this.memorySampleFailures,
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
    this.sampleMemory("generation-start");
    try {
      const result = generateBersaTokens(promptTokenIds, this.config, weights, requestOptions);
      this.completedRequests += 1;
      return result;
    } catch (error) {
      this.rejectedRequests += 1;
      throw error;
    } finally {
      this.sampleMemory("generation-end");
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
    this.sampleMemory("generation-start");
    const iterator = streamBersaTokens(promptTokenIds, this.config, weights, requestOptions);
    try {
      while (true) {
        const item = await iterator.next();
        if (item.done) {
          this.completedRequests += 1;
          return item.value;
        }
        this.sampleMemory("token");
        yield item.value;
      }
    } catch (error) {
      this.rejectedRequests += 1;
      throw error;
    } finally {
      await iterator.return(undefined as never);
      this.sampleMemory("generation-end");
      this.activeRequests = 0;
    }
  }

  /** Release this runtime's reference to model weights. */
  unload(): void {
    if (this.activeRequests !== 0) {
      throw new Error("Cannot unload BERSA model while a generation is active.");
    }
    this.weights = null;
    this.sampleMemory("unloaded");
  }
}

/** Float32 weight budget estimate; excludes activations and runtime overhead. */
export function estimateBersaRuntimeWeightBytes(config: BersaModelConfig): number {
  return countBersaParameters(config).approximateFloat32WeightBytes;
}
