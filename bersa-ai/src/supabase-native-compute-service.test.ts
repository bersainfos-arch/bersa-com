import { describe, expect, it, vi } from "vitest";

const { getActive } = vi.hoisted(() => ({ getActive: vi.fn(async () => null) }));
vi.mock("../model/supabase-model-registry.server", () => ({
  getServerBersaModelRegistry: () => ({ getActive }),
}));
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

  it("fails closed when PostgreSQL has no active model without falling back to Storage", async () => {
    const config = options();
    const service = createBersaSupabaseNativeComputeService(config);
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(getActive).toHaveBeenCalledWith(BERSA_110M_CONFIG.name);
    expect(config.bucket.download).not.toHaveBeenCalled();
  });

  it("requires the private token on the remote HTTP gateway", async () => {
    const config = options();
    const service = createBersaSupabaseNativeComputeService({
      ...config,
      internalToken: "private-host-token",
      modelId: "BERSA-LM-110M",
    });
    const denied = await service.fetch(new Request("https://compute.internal/v1/models"));
    expect(denied.status).toBe(403);
    const accepted = await service.fetch(new Request("https://compute.internal/v1/models", {
      headers: { authorization: "Bearer private-host-token" },
    }));
    // Authentication passed; 503 is expected because no validated model is active in this fixture.
    expect(accepted.status).toBe(503);
    expect(getActive).toHaveBeenCalledWith(BERSA_110M_CONFIG.name);
  });

  it("still validates the configured runtime memory budget", () => {
    const config = options();
    expect(() => createBersaSupabaseNativeComputeService({
      ...config,
      model: { ...config.model, availableMemoryBytes: 0 },
    })).toThrow("An explicit compute-host memory budget is required");
  });
});
