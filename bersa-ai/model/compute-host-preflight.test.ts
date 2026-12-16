import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG, type BersaModelConfig } from "./architecture";
import { assessBersaComputeHost } from "./compute-host-preflight";
import { estimateBersaTrainingMemory } from "./initialize";

const tinyConfig: BersaModelConfig = {
  name: "tiny-preflight",
  architecture: "decoder-only-transformer",
  vocabularySize: 8,
  hiddenSize: 4,
  layerCount: 2,
  attentionHeadCount: 2,
  feedForwardSize: 8,
  maximumSequenceLength: 16,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

describe("BERSA measured compute-host preflight", () => {
  it("approves training and model loading only when measured memory and disk cover both estimates", () => {
    const result = assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: 128 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 10 * 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      maximumTensorArtifactBytes: 1024 * 1024,
      tokenizerBytes: 1024 * 1024,
    });
    expect(result.canTrain).toBe(true);
    expect(result.canLoadModel).toBe(true);
    expect(result.blockers).toEqual([]);
  });

  it("includes tokenizer bytes and runtime reserve in the training host budget", () => {
    const tokenizerBytes = 1024 * 1024;
    const runtimeReserveBytes = 16 * 1024 * 1024;
    const result = assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: 128 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 10 * 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      maximumTensorArtifactBytes: 1024 * 1024,
      tokenizerBytes,
      runtimeReserveBytes,
    });
    expect(result.trainingMemoryRequiredBytes).toBe(
      estimateBersaTrainingMemory(tinyConfig).totalBytes + tokenizerBytes + runtimeReserveBytes,
    );
  });

  it("blocks the 110M training and inference workload on a small host", () => {
    const result = assessBersaComputeHost({
      config: BERSA_110M_CONFIG,
      measurements: {
        availableMemoryBytes: 1024 * 1024 * 1024,
        freeDiskBytes: 4 * 1024 * 1024 * 1024,
        requiredDiskBytes: 8 * 1024 * 1024 * 1024,
        logicalCpuCores: 2,
      },
      maximumTensorArtifactBytes: 32 * 1024 * 1024,
      tokenizerBytes: 2 * 1024 * 1024,
    });
    expect(result.trainingMemoryFits).toBe(false);
    // 1 Gio is insufficient for training, but the bounded inference-load
    // estimate fits; the disk gate still prevents loading on this host.
    expect(result.inferenceMemoryFits).toBe(true);
    expect(result.storageFits).toBe(false);
    expect(result.canTrain).toBe(false);
    expect(result.canLoadModel).toBe(false);
    expect(result.blockers).toHaveLength(2);
  });

  it("rejects missing or invalid host measurements rather than guessing", () => {
    expect(() => assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: Number.NaN,
        freeDiskBytes: 10,
        requiredDiskBytes: 5,
        logicalCpuCores: 1,
      },
      maximumTensorArtifactBytes: 1,
      tokenizerBytes: 1,
    })).toThrow("availableMemoryBytes");
  });

  it("keeps throughput unverified even when resource estimates fit", () => {
    const result = assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: 128 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 10 * 1024 * 1024 * 1024,
        logicalCpuCores: 8,
      },
      maximumTensorArtifactBytes: 1024 * 1024,
      tokenizerBytes: 1024 * 1024,
    });
    expect(result.canTrain).toBe(true);
    expect(result.canLoadModel).toBe(true);
    expect(result.trainingPerformanceVerified).toBe(false);
    expect(result.inferencePerformanceVerified).toBe(false);
    expect(result.warnings).toHaveLength(2);
  });

  it("rejects a missing tokenizer artifact size", () => {
    expect(() => assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: 128 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 10 * 1024 * 1024 * 1024,
        logicalCpuCores: 4,
      },
      maximumTensorArtifactBytes: 1024 * 1024,
      tokenizerBytes: 0,
    })).toThrow("positive");
  });

  it("does not infer performance from CPU core count", () => {
    const result = assessBersaComputeHost({
      config: tinyConfig,
      measurements: {
        availableMemoryBytes: 128 * 1024 * 1024,
        freeDiskBytes: 20 * 1024 * 1024 * 1024,
        requiredDiskBytes: 10 * 1024 * 1024 * 1024,
        logicalCpuCores: 1,
      },
      maximumTensorArtifactBytes: 1024 * 1024,
      tokenizerBytes: 1024 * 1024,
    });
    expect(result.canTrain).toBe(true);
    expect(result.logicalCpuCores).toBe(1);
  });
});
