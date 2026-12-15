import { describe, expect, it, vi } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import { createBersaSupabaseNativeComputeService } from "./supabase-native-compute-service";

function options() {
  return {
    bucket: {
      download: vi.fn(async () => ({ data: null, error: { message: "Object not found" } })),
      upload: vi.fn(async () => ({ data: {}, error: null })),
    },
    model: {
      modelName: BERSA_110M_CONFIG.name,
      config: BERSA_110M_CONFIG,
      availableMemoryBytes: 2 * 1024 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 512 * 1024 * 1024,
        maximumTensorArtifactBytes: 256 * 1024 * 1024,
        maximumFloat32WeightBytes: 512 * 1024 * 1024,
      },
      runtime: { maximumWeightBytes: 512 * 1024 * 1024, maximumNewTokens: 512 },
    },
  };
}

describe("BERSA Supabase native compute composition", () => {
  it("constructs lazily without reading Supabase Storage", () => {
    const config = options();
    const service = createBersaSupabaseNativeComputeService(config);
    expect(service.manager.status().state).toBe("unloaded");
    expect(config.bucket.download).not.toHaveBeenCalled();
  });

  it("remains not-ready until a validated active model exists in Supabase Storage", async () => {
    const config = options();
    const service = createBersaSupabaseNativeComputeService(config);
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(config.bucket.download).toHaveBeenCalled();
  });

  it("still validates the configured runtime memory budget", () => {
    const config = options();
    expect(() => createBersaSupabaseNativeComputeService({
      ...config,
      model: { ...config.model, availableMemoryBytes: 0 },
    })).toThrow("An explicit compute-host memory budget is required");
  });
});
