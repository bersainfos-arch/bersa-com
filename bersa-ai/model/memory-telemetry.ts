/**
 * Host-neutral memory telemetry for BERSA native inference.
 *
 * The native host supplies snapshots from its real runtime (for example,
 * process.memoryUsage() on Node/Bun). ArrayBuffer bytes are reported separately
 * and are already included in Node's external memory; never sum these fields.
 */
export interface BersaMemorySnapshot {
  readonly rssBytes?: number;
  readonly heapUsedBytes?: number;
  readonly externalBytes?: number;
  readonly arrayBuffersBytes?: number;
  readonly sampledAt?: number;
}

export interface BersaNodeMemoryUsage {
  readonly rss: number;
  readonly heapUsed: number;
  readonly external: number;
  readonly arrayBuffers: number;
}

/** Adapter for a host that exposes Node/Bun process.memoryUsage(). */
export function createBersaNodeMemorySampler(
  readUsage: () => BersaNodeMemoryUsage,
  now: () => number = () => Date.now(),
): (phase: string) => BersaMemorySnapshot {
  return (_phase) => {
    const usage = readUsage();
    return {
      rssBytes: usage.rss,
      heapUsedBytes: usage.heapUsed,
      externalBytes: usage.external,
      arrayBuffersBytes: usage.arrayBuffers,
      sampledAt: now(),
    };
  };
}

export interface BersaMemoryTelemetry {
  readonly samples: number;
  readonly latest: BersaMemorySnapshot | null;
  readonly peakRssBytes: number | null;
  readonly peakHeapUsedBytes: number | null;
  readonly peakExternalBytes: number | null;
  readonly peakArrayBuffersBytes: number | null;
}

function validOptionalBytes(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`BERSA memory sample ${label} must be a non-negative safe integer.`);
  }
  return value;
}

export function validateBersaMemorySnapshot(
  snapshot: BersaMemorySnapshot,
): BersaMemorySnapshot {
  const rssBytes = validOptionalBytes(snapshot.rssBytes, "rssBytes");
  const heapUsedBytes = validOptionalBytes(snapshot.heapUsedBytes, "heapUsedBytes");
  const externalBytes = validOptionalBytes(snapshot.externalBytes, "externalBytes");
  const arrayBuffersBytes = validOptionalBytes(snapshot.arrayBuffersBytes, "arrayBuffersBytes");
  const sampledAt = snapshot.sampledAt;
  if (sampledAt !== undefined && (!Number.isFinite(sampledAt) || sampledAt < 0)) {
    throw new Error("BERSA memory sample sampledAt must be a non-negative finite number.");
  }
  if ([rssBytes, heapUsedBytes, externalBytes, arrayBuffersBytes].every((v) => v === undefined)) {
    throw new Error("BERSA memory sample must contain at least one measurable memory field.");
  }
  return {
    ...(rssBytes === undefined ? {} : { rssBytes }),
    ...(heapUsedBytes === undefined ? {} : { heapUsedBytes }),
    ...(externalBytes === undefined ? {} : { externalBytes }),
    ...(arrayBuffersBytes === undefined ? {} : { arrayBuffersBytes }),
    ...(sampledAt === undefined ? {} : { sampledAt }),
  };
}

export class BersaMemoryMonitor {
  private count = 0;
  private latestSample: BersaMemorySnapshot | null = null;
  private peakRss: number | null = null;
  private peakHeap: number | null = null;
  private peakExternal: number | null = null;
  private peakArrayBuffers: number | null = null;

  record(snapshot: BersaMemorySnapshot): BersaMemoryTelemetry {
    const sample = validateBersaMemorySnapshot(snapshot);
    this.count += 1;
    this.latestSample = sample;
    if (sample.rssBytes !== undefined) this.peakRss = Math.max(this.peakRss ?? 0, sample.rssBytes);
    if (sample.heapUsedBytes !== undefined) this.peakHeap = Math.max(this.peakHeap ?? 0, sample.heapUsedBytes);
    if (sample.externalBytes !== undefined) this.peakExternal = Math.max(this.peakExternal ?? 0, sample.externalBytes);
    if (sample.arrayBuffersBytes !== undefined) {
      this.peakArrayBuffers = Math.max(this.peakArrayBuffers ?? 0, sample.arrayBuffersBytes);
    }
    return this.snapshot();
  }

  snapshot(): BersaMemoryTelemetry {
    return {
      samples: this.count,
      latest: this.latestSample,
      peakRssBytes: this.peakRss,
      peakHeapUsedBytes: this.peakHeap,
      peakExternalBytes: this.peakExternal,
      peakArrayBuffersBytes: this.peakArrayBuffers,
    };
  }

  reset(): void {
    this.count = 0;
    this.latestSample = null;
    this.peakRss = null;
    this.peakHeap = null;
    this.peakExternal = null;
    this.peakArrayBuffers = null;
  }
}
