import { describe, expect, it, vi } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import { createBersaFilesystemNativeComputeService } from "./filesystem-native-compute-service.server";

function options(rootDirectory: string) {
  return {
    rootDirectory,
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
      registryControlPlane: {
        getActive: vi.fn(async () => null),
        getRevision: vi.fn(async () => 0),
        registerVersion: vi.fn(async () => {}),
        validateVersion: vi.fn(async () => {}),
        transitionActive: vi.fn(async () => { throw new Error("not used"); }),
      },
    },
  };
}

describe("BERSA filesystem native compute host composition", () => {
  it("starts lazily without creating or reading model artifacts", async () => {
    const config = options("/tmp/bersa-test-private-artifacts");
    const service = createBersaFilesystemNativeComputeService(config);
    expect(service.manager.status().state).toBe("unloaded");
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(config.model.registryControlPlane.getActive).toHaveBeenCalledWith(BERSA_110M_CONFIG.name);
    expect(service.manager.status().state).toBe("unavailable");
  });

  it("requires the authoritative model registry and rejects an invalid live memory measurement", async () => {
    const config = options("/tmp/bersa-test-private-artifacts");
    const { registryControlPlane: _registry, ...modelWithoutRegistry } = config.model;
    expect(() => createBersaFilesystemNativeComputeService({
      ...config,
      model: modelWithoutRegistry as typeof config.model,
    })).toThrow("PostgreSQL BERSA model registry control plane is required");

    const service = createBersaFilesystemNativeComputeService({
      ...config,
      measureAvailableMemoryBytes: async () => 0,
    });
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(config.model.registryControlPlane.getActive).not.toHaveBeenCalled();
  });

  it("passes the private remote gateway configuration into the native handler", async () => {
    const config = options("/tmp/bersa-test-private-artifacts");
    const service = createBersaFilesystemNativeComputeService({
      ...config,
      internalToken: "private-host-token",
      modelId: "BERSA-LM-110M",
    });
    const denied = await service.fetch(new Request("https://compute.internal/v1/models"));
    expect(denied.status).toBe(403);
  });
});
