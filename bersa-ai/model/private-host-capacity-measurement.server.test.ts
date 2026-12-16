import { describe, expect, it } from "vitest";
import { calculateBersaAvailableMemoryBytes } from "./private-host-capacity-measurement.server";

describe("BERSA private host memory measurement", () => {
  it("uses the stricter of host free memory and remaining cgroup memory", () => {
    expect(calculateBersaAvailableMemoryBytes(8_000, 6_000, 2_000)).toBe(4_000);
    expect(calculateBersaAvailableMemoryBytes(3_000, 6_000, 2_000)).toBe(3_000);
  });

  it("falls back to host memory when the container has no finite cgroup limit", () => {
    expect(calculateBersaAvailableMemoryBytes(8_000, null, null)).toBe(8_000);
  });

  it("rejects invalid host and cgroup readings instead of guessing", () => {
    expect(() => calculateBersaAvailableMemoryBytes(0)).toThrow("positive");
    expect(() => calculateBersaAvailableMemoryBytes(8_000, 6_000, -1)).toThrow("Invalid cgroup");
  });

  it("reports zero available memory when the cgroup is exhausted", () => {
    expect(calculateBersaAvailableMemoryBytes(8_000, 6_000, 6_000)).toBe(0);
  });
});
