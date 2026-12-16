import { describe, expect, it } from "vitest";
import { benchmarkBersaRuntime } from "./runtime-benchmark";

describe("BERSA runtime benchmark", () => {
  it("separates warmup from measured runs and reports throughput without retaining text", async () => {
    let calls = 0;
    let clock = 0;
    const result = await benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 3,
      now: () => clock,
      runOnce: async () => {
        calls += 1;
        clock += 100;
        return { generatedTokens: calls === 1 ? 99 : 20 };
      },
    });
    expect(calls).toBe(4);
    expect(result.warmupRuns).toBe(1);
    expect(result.measuredRuns).toBe(3);
    expect(result.totalGeneratedTokens).toBe(60);
    expect(result.tokensPerSecond).toBe(200);
    expect(result.medianMillisecondsPerRun).toBe(100);
    expect(result.p95MillisecondsPerRun).toBe(100);
    expect(JSON.stringify(result)).not.toContain("prompt");
  });

  it("rejects invalid token counts", async () => {
    await expect(benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 1,
      runOnce: async () => ({ generatedTokens: -1 }),
    })).rejects.toThrow("invalid token count");
  });

  it("rejects a non-monotonic or zero-duration clock", async () => {
    let calls = 0;
    await expect(benchmarkBersaRuntime({
      warmupRuns: 1,
      measuredRuns: 1,
      now: () => calls++ === 0 ? 10 : 10,
      runOnce: async () => ({ generatedTokens: 4 }),
    })).rejects.toThrow("strictly increasing");
  });

  it("rejects zero measured runs", async () => {
    await expect(benchmarkBersaRuntime({
      measuredRuns: 0,
      runOnce: async () => ({ generatedTokens: 1 }),
    })).rejects.toThrow("measuredRuns");
  });
});
