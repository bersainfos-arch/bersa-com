/**
 * Measures memory available to a BERSA Node/Bun compute process.
 *
 * Uses host free RAM and, when present, the remaining cgroup v2/v1 memory
 * allowance. The result is a point-in-time estimate, not a reservation.
 */
import { readFile } from "node:fs/promises";
import { freemem } from "node:os";

export interface BersaNodeMemoryMeasurementOptions {
  readonly hostFreeBytes?: number;
  readonly readText?: (path: string) => Promise<string>;
}

const DEFAULT_READ_TEXT = (path: string) => readFile(path, "utf8");

async function readCgroupRemainingBytes(
  readText: (path: string) => Promise<string>,
): Promise<number | null> {
  try {
    const [limitText, currentText] = await Promise.all([
      readText("/sys/fs/cgroup/memory.max"),
      readText("/sys/fs/cgroup/memory.current"),
    ]);
    const limit = limitText.trim();
    if (limit === "max") return null;
    if (!/^\d+$/.test(limit) || !/^\d+$/.test(currentText.trim())) return null;
    const remaining = BigInt(limit) - BigInt(currentText.trim());
    if (remaining < 0n) return 0;
    if (remaining > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(remaining);
  } catch {
    // Older Linux hosts and non-container hosts may not expose cgroup v2.
  }

  try {
    const [limitText, currentText] = await Promise.all([
      readText("/sys/fs/cgroup/memory/memory.limit_in_bytes"),
      readText("/sys/fs/cgroup/memory/memory.usage_in_bytes"),
    ]);
    if (!/^\d+$/.test(limitText.trim()) || !/^\d+$/.test(currentText.trim())) return null;
    const limit = BigInt(limitText.trim());
    const current = BigInt(currentText.trim());
    // cgroup v1 commonly reports a huge sentinel when no memory limit exists.
    if (limit > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    const remaining = limit - current;
    if (remaining < 0n) return 0;
    return Number(remaining);
  } catch {
    return null;
  }
}

/** Return the conservative free-memory budget available at measurement time. */
export async function measureBersaNodeAvailableMemoryBytes(
  options: BersaNodeMemoryMeasurementOptions = {},
): Promise<number> {
  const hostFreeBytes = options.hostFreeBytes ?? freemem();
  if (!Number.isSafeInteger(hostFreeBytes) || hostFreeBytes <= 0) {
    throw new Error("BERSA host free memory could not be measured.");
  }
  const readText = options.readText ?? DEFAULT_READ_TEXT;
  const cgroupRemainingBytes = await readCgroupRemainingBytes(readText);
  const availableBytes = Math.min(hostFreeBytes, cgroupRemainingBytes ?? hostFreeBytes);
  if (!Number.isSafeInteger(availableBytes) || availableBytes <= 0) {
    throw new Error("Insufficient available memory for the BERSA compute process.");
  }
  return availableBytes;
}
