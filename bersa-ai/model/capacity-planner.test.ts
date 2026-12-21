import { describe, expect, it } from "vitest";
import { BERSA_CAPACITY_CANDIDATES, planBersaModelCapacity } from "./capacity-planner";

describe("BERSA adaptive model capacity planner", () => {
  it("keeps a compact CPU vocabulary for Micro and a shared 32k envelope for larger tiers", () => {
    const reference = BERSA_CAPACITY_CANDIDATES.find(
      (candidate) => candidate.config.name === "BERSA-LM-110M",
    )!;
    const micro = BERSA_CAPACITY_CANDIDATES.find(
      (candidate) => candidate.config.name === "BERSA-MICRO",
    )!;
    expect(micro.config.vocabularySize).toBe(1_024);
    expect(micro.config.maximumSequenceLength).toBe(reference.config.maximumSequenceLength);
    expect(micro.config.hiddenSize).toBeLessThan(reference.config.hiddenSize);
    expect(micro.config.layerCount).toBeLessThan(reference.config.layerCount);
    for (const candidate of BERSA_CAPACITY_CANDIDATES) {
      if (candidate.config.name === "BERSA-MICRO") continue;
      expect(candidate.config.vocabularySize).toBe(32_000);
      expect(candidate.config.maximumSequenceLength).toBe(reference.config.maximumSequenceLength);
    }
  });

  it("preflights Micro exactly and never substitutes a larger tier", () => {
    const fit = planBersaModelCapacity({
      measurements: {
        availableMemoryBytes: 1024 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      requiredDiskBytes: 1024 * 1024 * 1024,
      maximumTokenizerBytes: 8 * 1024 * 1024,
      requestedModelName: "BERSA-MICRO",
    });
    expect(fit.selected?.config.name).toBe("BERSA-MICRO");
    expect(fit.rejected).toHaveLength(0);

    const blocked = planBersaModelCapacity({
      measurements: {
        availableMemoryBytes: 1_024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      requiredDiskBytes: 1024 * 1024 * 1024,
      maximumTokenizerBytes: 8 * 1024 * 1024,
      requestedModelName: "BERSA-MICRO",
    });
    expect(blocked.selected).toBeNull();
    expect(blocked.rejected.map((item) => item.name)).toEqual(["BERSA-MICRO"]);
  });

  it("selects the largest candidate that fits measured memory and disk", () => {
    const plan = planBersaModelCapacity({
      measurements: {
        availableMemoryBytes: 1024 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      requiredDiskBytes: 1024 * 1024 * 1024,
      maximumTokenizerBytes: 8 * 1024 * 1024,
    });

    expect(plan.selected).not.toBeNull();
    expect(plan.assessment?.canTrain).toBe(true);
    expect(plan.selectedParameterCount).toBeGreaterThan(0);
    expect(plan.selected?.config.name).not.toBe("BERSA-LM-110M");
    expect(plan.rejected.some((candidate) => candidate.name === "BERSA-LM-110M")).toBe(true);
    expect(plan.reason).toContain("performances");
  });

  it("refuses to select any model when measured resources cannot fit the smallest profile", () => {
    const plan = planBersaModelCapacity({
      measurements: {
        availableMemoryBytes: 1024,
        freeDiskBytes: 1024,
        requiredDiskBytes: 1024 * 1024,
        logicalCpuCores: 1,
      },
      requiredDiskBytes: 1024 * 1024,
      maximumTokenizerBytes: 1024,
    });

    expect(plan.selected).toBeNull();
    expect(plan.selectedParameterCount).toBeNull();
    expect(plan.assessment).toBeNull();
    expect(plan.reason).toContain("Aucun profil");
    expect(plan.rejected).toHaveLength(BERSA_CAPACITY_CANDIDATES.length);
  });

  it("never treats the candidate list as proof of training or model quality", () => {
    const plan = planBersaModelCapacity({
      measurements: {
        availableMemoryBytes: 1024 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 1024 * 1024 * 1024,
        logicalCpuCores: 2,
      },
      requiredDiskBytes: 1024 * 1024 * 1024,
      maximumTokenizerBytes: 8 * 1024 * 1024,
    });

    expect(plan.assessment?.trainingPerformanceVerified).toBe(false);
    expect(plan.assessment?.inferencePerformanceVerified).toBe(false);
    expect(plan.reason).toContain("qualité");
  });
});
