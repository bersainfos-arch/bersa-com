import { describe, expect, it } from "vitest";
import { BersaMemoryMonitor, validateBersaMemorySnapshot } from "./memory-telemetry";

describe("BERSA host memory telemetry", () => {
  it("tracks independent high-water marks from host samples", () => {
    const monitor = new BersaMemoryMonitor();
    monitor.record({ rssBytes: 100, heapUsedBytes: 40, externalBytes: 30, arrayBuffersBytes: 20 });
    const result = monitor.record({ rssBytes: 120, heapUsedBytes: 35, externalBytes: 50, arrayBuffersBytes: 45 });
    expect(result).toMatchObject({
      samples: 2,
      peakRssBytes: 120,
      peakHeapUsedBytes: 40,
      peakExternalBytes: 50,
      peakArrayBuffersBytes: 45,
    });
  });

  it("does not add ArrayBuffer bytes to external bytes", () => {
    const monitor = new BersaMemoryMonitor();
    const result = monitor.record({ externalBytes: 80, arrayBuffersBytes: 60 });
    expect(result.peakExternalBytes).toBe(80);
    expect(result.peakArrayBuffersBytes).toBe(60);
  });

  it("rejects empty, negative and unsafe samples", () => {
    expect(() => validateBersaMemorySnapshot({})).toThrow("at least one");
    expect(() => validateBersaMemorySnapshot({ rssBytes: -1 })).toThrow("non-negative");
    expect(() => validateBersaMemorySnapshot({ heapUsedBytes: Number.MAX_SAFE_INTEGER + 1 }))
      .toThrow("safe integer");
  });

  it("resets all high-water marks", () => {
    const monitor = new BersaMemoryMonitor();
    monitor.record({ rssBytes: 100 });
    monitor.reset();
    expect(monitor.snapshot()).toEqual({
      samples: 0,
      latest: null,
      peakRssBytes: null,
      peakHeapUsedBytes: null,
      peakExternalBytes: null,
      peakArrayBuffersBytes: null,
    });
  });
});
