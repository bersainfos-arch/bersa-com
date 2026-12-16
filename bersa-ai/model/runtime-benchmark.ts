/**
 * Reproducible, privacy-preserving benchmark primitives for a BERSA-owned
 * runtime. The caller injects the real generation operation and monotonic clock.
 * This module stores no prompts, generated text, credentials or host identifiers.
 */
import type { BersaModelRuntime, BersaRuntimeGenerationOptions } from "./runtime";

export interface BersaBenchmarkRun {
  /** Number of tokens actually emitted by the runtime. */
  readonly generatedTokens: number;
}

export interface BersaRuntimeBenchmarkOptions {
  readonly runOnce: () => Promise<BersaBenchmarkRun>;
  readonly now?: () => number;
  readonly warmupRuns?: number;
  readonly measuredRuns?: number;
}

export interface BersaRuntimeBenchmarkResult {
  readonly warmupRuns: number;
  readonly measuredRuns: number;
  readonly totalGeneratedTokens: number;
  readonly totalElapsedMilliseconds: number;
  readonly tokensPerSecond: number;
  readonly medianMillisecondsPerRun: number;
  readonly p95MillisecondsPerRun: number;
  readonly runs: readonly {
    readonly elapsedMilliseconds: number;
    readonly generatedTokens: number;
    readonly tokensPerSecond: number;
  }[];
}

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]!;
}

function positiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(name + " must be a positive safe integer.");
  }
}

/**
 * Runs warmups separately, then measures sequential generations. It measures
 * execution only; it does not certify answer quality, training capability,
 * sustained concurrency, or GPU availability.
 */
export async function benchmarkBersaRuntime(
  options: BersaRuntimeBenchmarkOptions,
): Promise<BersaRuntimeBenchmarkResult> {
  const warmupRuns = options.warmupRuns ?? 1;
  const measuredRuns = options.measuredRuns ?? 5;
  positiveInteger("warmupRuns", warmupRuns);
  positiveInteger("measuredRuns", measuredRuns);
  const now = options.now ?? (() => performance.now());

  for (let index = 0; index < warmupRuns; index += 1) {
    const result = await options.runOnce();
    if (!result || !Number.isSafeInteger(result.generatedTokens) || result.generatedTokens < 0) {
      throw new Error("Benchmark generation returned an invalid token count.");
    }
  }

  const runs: BersaRuntimeBenchmarkResult["runs"][number][] = [];
  for (let index = 0; index < measuredRuns; index += 1) {
    const start = now();
    const result = await options.runOnce();
    const end = now();
    if (!result || !Number.isSafeInteger(result.generatedTokens) || result.generatedTokens < 0) {
      throw new Error("Benchmark generation returned an invalid token count.");
    }
    const elapsedMilliseconds = end - start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || elapsedMilliseconds <= 0) {
      throw new Error("Benchmark clock must return finite, strictly increasing measurements.");
    }
    runs.push({
      elapsedMilliseconds,
      generatedTokens: result.generatedTokens,
      tokensPerSecond: result.generatedTokens * 1000 / elapsedMilliseconds,
    });
  }

  const totalElapsedMilliseconds = runs.reduce((sum, run) => sum + run.elapsedMilliseconds, 0);
  const totalGeneratedTokens = runs.reduce((sum, run) => sum + run.generatedTokens, 0);
  const sortedDurations = runs.map((run) => run.elapsedMilliseconds).sort((a, b) => a - b);
  return {
    warmupRuns,
    measuredRuns,
    totalGeneratedTokens,
    totalElapsedMilliseconds,
    tokensPerSecond: totalGeneratedTokens * 1000 / totalElapsedMilliseconds,
    medianMillisecondsPerRun: percentile(sortedDurations, 0.5),
    p95MillisecondsPerRun: percentile(sortedDurations, 0.95),
    runs,
  };
}


/**
 * Benchmarks the actual loaded BERSA native runtime. The caller supplies token
 * IDs (not raw conversation text); only generated-token counts and timings
 * leave this adapter. The runtime must already be loaded and remains owned by
 * its lifecycle manager.
 */
export async function benchmarkLoadedBersaRuntime(options: {
  readonly runtime: BersaModelRuntime;
  readonly promptTokenIds: readonly number[];
  readonly generation: BersaRuntimeGenerationOptions;
  readonly warmupRuns?: number;
  readonly measuredRuns?: number;
  readonly now?: () => number;
}): Promise<BersaRuntimeBenchmarkResult> {
  if (!options.runtime.status().loaded) {
    throw new Error("Cannot benchmark an unloaded BERSA runtime.");
  }
  if (options.promptTokenIds.length === 0) {
    throw new Error("Benchmark prompt token IDs must not be empty.");
  }
  return benchmarkBersaRuntime({
    ...(options.warmupRuns !== undefined ? { warmupRuns: options.warmupRuns } : {}),
    ...(options.measuredRuns !== undefined ? { measuredRuns: options.measuredRuns } : {}),
    ...(options.now ? { now: options.now } : {}),
    runOnce: async () => ({
      generatedTokens: options.runtime.generate(
        options.promptTokenIds,
        options.generation,
      ).generatedTokenIds.length,
    }),
  });
}
