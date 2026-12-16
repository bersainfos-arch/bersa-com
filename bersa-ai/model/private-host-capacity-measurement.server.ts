/**
 * Reads real resource availability from the BERSA-owned Node/Bun host.
 * This is deliberately server-only: never import it from browser code.
 */
import { constants } from "node:fs";
import { access, lstat, realpath, readFile, statfs } from "node:fs/promises";
import { availableParallelism, freemem } from "node:os";
import { isAbsolute } from "node:path";
import type { BersaComputeHostMeasurements } from "./compute-host-preflight";

export interface BersaPrivateHostMeasurement {
  readonly measurements: BersaComputeHostMeasurements;
  readonly artifactRootDirectory: string;
  readonly memorySource: "cgroup-v2" | "cgroup-v1" | "host-free-memory";
  readonly diskSource: "filesystem-statfs";
}

/** Conservative available-memory calculation, exported for deterministic tests. */
export function calculateBersaAvailableMemoryBytes(
  hostAvailableBytes: number,
  cgroupLimitBytes?: number | null,
  cgroupUsageBytes?: number | null,
): number {
  if (!Number.isSafeInteger(hostAvailableBytes) || hostAvailableBytes <= 0) {
    throw new Error("Host available memory must be a positive safe integer.");
  }
  if (cgroupLimitBytes == null || cgroupUsageBytes == null) return hostAvailableBytes;
  if (!Number.isSafeInteger(cgroupLimitBytes) || !Number.isSafeInteger(cgroupUsageBytes)
    || cgroupLimitBytes <= 0 || cgroupUsageBytes < 0) {
    throw new Error("Invalid cgroup memory measurements.");
  }
  return Math.min(hostAvailableBytes, Math.max(0, cgroupLimitBytes - cgroupUsageBytes));
}

async function readCgroupV2Memory(): Promise<{ limit: number; usage: number } | null> {
  try {
    const [limitText, usageText] = await Promise.all([
      readFile("/sys/fs/cgroup/memory.max", "utf8"),
      readFile("/sys/fs/cgroup/memory.current", "utf8"),
    ]);
    const limitTextClean = limitText.trim();
    if (limitTextClean === "max") return null;
    const limit = Number(limitTextClean);
    const usage = Number(usageText.trim());
    if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(usage) || limit <= 0 || usage < 0) {
      throw new Error("Invalid cgroup v2 memory controller values.");
    }
    return { limit, usage };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function readCgroupV1Memory(): Promise<{ limit: number; usage: number } | null> {
  try {
    const [limitText, usageText] = await Promise.all([
      readFile("/sys/fs/cgroup/memory/memory.limit_in_bytes", "utf8"),
      readFile("/sys/fs/cgroup/memory/memory.usage_in_bytes", "utf8"),
    ]);
    const limitBig = BigInt(limitText.trim());
    const usageBig = BigInt(usageText.trim());
    // cgroup v1 commonly represents "unlimited" with a very large sentinel.
    if (limitBig >= 0x7ffffffffffff000n) return null;
    if (limitBig <= 0n || usageBig < 0n
      || limitBig > BigInt(Number.MAX_SAFE_INTEGER)
      || usageBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("Invalid cgroup v1 memory controller values.");
    }
    return { limit: Number(limitBig), usage: Number(usageBig) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Measures memory available to this process and free bytes on the configured
 * private artifact volume. It does not create directories or alter files.
 */
export async function measureBersaPrivateHostCapacity(options: {
  readonly requiredDiskBytes: number;
}): Promise<BersaPrivateHostMeasurement> {
  if (!Number.isSafeInteger(options.requiredDiskBytes) || options.requiredDiskBytes <= 0) {
    throw new Error("requiredDiskBytes must be a positive safe integer.");
  }
  const configuredRoot = process.env["BERSA_MODEL_ARTIFACTS_DIR"]?.trim();
  if (!configuredRoot || !isAbsolute(configuredRoot)) {
    throw new Error("Set BERSA_MODEL_ARTIFACTS_DIR to an existing absolute path on the private BERSA host.");
  }

  const rootInfo = await lstat(configuredRoot);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR must be a real directory, not a symbolic link.");
  }
  await access(configuredRoot, constants.R_OK | constants.W_OK);
  const artifactRootDirectory = await realpath(configuredRoot);
  const filesystem = await statfs(artifactRootDirectory);
  const freeDiskBytes = Number(filesystem.bavail) * Number(filesystem.bsize);
  if (!Number.isSafeInteger(freeDiskBytes) || freeDiskBytes < 0) {
    throw new Error("Could not obtain a reliable free-space measurement for the BERSA artifact volume.");
  }

  const hostAvailableBytes = freemem();
  const v2 = await readCgroupV2Memory();
  const v1 = v2 ? null : await readCgroupV1Memory();
  const cgroup = v2 ?? v1;
  const availableMemoryBytes = calculateBersaAvailableMemoryBytes(
    hostAvailableBytes,
    cgroup?.limit,
    cgroup?.usage,
  );
  const logicalCpuCores = availableParallelism();
  if (!Number.isSafeInteger(logicalCpuCores) || logicalCpuCores <= 0) {
    throw new Error("Could not measure available logical CPU cores.");
  }

  return {
    measurements: {
      availableMemoryBytes,
      freeDiskBytes,
      requiredDiskBytes: options.requiredDiskBytes,
      logicalCpuCores,
    },
    artifactRootDirectory,
    memorySource: v2 ? "cgroup-v2" : v1 ? "cgroup-v1" : "host-free-memory",
    diskSource: "filesystem-statfs",
  };
}
