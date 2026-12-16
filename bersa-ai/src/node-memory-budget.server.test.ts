import { describe, expect, it } from "vitest";
import { measureBersaNodeAvailableMemoryBytes } from "./node-memory-budget.server";

describe("BERSA Node compute memory measurement", () => {
  it("uses the smaller of host free memory and cgroup v2 remaining allowance", async () => {
    const values = new Map([
      ["/sys/fs/cgroup/memory.max", "1000000000"],
      ["/sys/fs/cgroup/memory.current", "400000000"],
    ]);
    const result = await measureBersaNodeAvailableMemoryBytes({
      hostFreeBytes: 900_000_000,
      readText: async (path) => {
        const value = values.get(path);
        if (value === undefined) throw new Error("not found");
        return value;
      },
    });
    expect(result).toBe(600_000_000);
  });

  it("uses host free memory when cgroup v2 reports no limit", async () => {
    const result = await measureBersaNodeAvailableMemoryBytes({
      hostFreeBytes: 500_000_000,
      readText: async (path) => {
        if (path.endsWith("memory.max")) return "max";
        if (path.endsWith("memory.current")) return "120000000";
        throw new Error("not found");
      },
    });
    expect(result).toBe(500_000_000);
  });

  it("falls back to cgroup v1 when v2 files are unavailable", async () => {
    const result = await measureBersaNodeAvailableMemoryBytes({
      hostFreeBytes: 1_500_000_000,
      readText: async (path) => {
        if (path === "/sys/fs/cgroup/memory.max" || path === "/sys/fs/cgroup/memory.current") {
          throw new Error("not found");
        }
        if (path.endsWith("memory.limit_in_bytes")) return "2000000000";
        if (path.endsWith("memory.usage_in_bytes")) return "800000000";
        throw new Error("not found");
      },
    });
    expect(result).toBe(1_200_000_000);
  });

  it("does not report more than host free RAM when the cgroup has more headroom", async () => {
    const result = await measureBersaNodeAvailableMemoryBytes({
      hostFreeBytes: 300_000_000,
      readText: async (path) => {
        if (path.endsWith("memory.max")) return "4000000000";
        if (path.endsWith("memory.current")) return "100000000";
        throw new Error("not found");
      },
    });
    expect(result).toBe(300_000_000);
  });

  it("refuses to report zero free memory or an invalid host measurement", async () => {
    await expect(measureBersaNodeAvailableMemoryBytes({
      hostFreeBytes: 100,
      readText: async (path) => path.endsWith("memory.max") ? "1000" : "1000",
    })).rejects.toThrow("Insufficient available memory");
    await expect(measureBersaNodeAvailableMemoryBytes({ hostFreeBytes: 0 }))
      .rejects.toThrow("could not be measured");
  });
});
