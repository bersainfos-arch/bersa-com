import { describe, expect, it, vi } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import type { BersaArtifactStore } from "../model/artifact-store";
import { createBersaNativeComputeService } from "./native-compute-service";

function createOptions() {
  const store: BersaArtifactStore = {
    get: vi.fn(async () => null),
    put: vi.fn(async () => {}),
  };
  return {
    store,
    model: {
      modelName: BERSA_110M_CONFIG.name,
      config: BERSA_110M_CONFIG,
      availableMemoryBytes: 2 * 1024 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 512 * 1024 * 1024,
        maximumTensorArtifactBytes: 256 * 1024 * 1024,
        maximumFloat32WeightBytes: 512 * 1024 * 1024,
      },
      runtime: {
        maximumWeightBytes: 512 * 1024 * 1024,
        maximumNewTokens: 512,
      },
      registryControlPlane: {
        getActive: vi.fn(async () => null),
        getRevision: vi.fn(async () => 0),
        registerVersion: vi.fn(async () => {}),
        validateVersion: vi.fn(async () => {}),
        transitionActive: vi.fn(async () => { throw new Error("not used in this test"); }),
      },
    },
  };
}

describe("storage-neutral BERSA native compute service", () => {
  it("refuses to start without the authoritative PostgreSQL registry", () => {
    const options = createOptions();
    const { registryControlPlane: _registry, ...modelWithoutRegistry } = options.model;
    expect(() => createBersaNativeComputeService({
      ...options,
      model: modelWithoutRegistry as typeof options.model,
    })).toThrow("A PostgreSQL BERSA model registry control plane is required");
  });

  it("requires an explicit positive host memory budget", () => {
    const options = createOptions();
    expect(() => createBersaNativeComputeService({
      ...options,
      model: { ...options.model, availableMemoryBytes: 0 },
    })).toThrow("An explicit compute-host memory budget is required");
  });

  it("constructs lazily without reading model artifacts", () => {
    const options = createOptions();
    const service = createBersaNativeComputeService(options);
    expect(service.manager.status().state).toBe("unloaded");
    expect(options.store.get).not.toHaveBeenCalled();
    expect(typeof service.fetch).toBe("function");
  });

  it("re-measures host memory immediately before attempting to load the active model", async () => {
    const options = createOptions();
    const measureAvailableMemoryBytes = vi.fn(async () => 900 * 1024 * 1024);
    const service = createBersaNativeComputeService({ ...options, measureAvailableMemoryBytes });
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(measureAvailableMemoryBytes).toHaveBeenCalledOnce();
    expect(options.model.registryControlPlane.getActive).toHaveBeenCalledWith(BERSA_110M_CONFIG.name);
  });

  it("refuses to query the model registry when the live memory measurement is invalid", async () => {
    const options = createOptions();
    const service = createBersaNativeComputeService({
      ...options,
      measureAvailableMemoryBytes: async () => 0,
    });
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    expect(options.model.registryControlPlane.getActive).not.toHaveBeenCalled();
  });

  it("refuses readiness when no validated active BERSA artifact exists", async () => {
    const options = createOptions();
    const service = createBersaNativeComputeService(options);
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ready: false, model: "", versionId: null });
    // The PostgreSQL registry is authoritative: when it has no active
    // validated version, do not read model artifacts from Storage.
    expect(options.model.registryControlPlane.getActive).toHaveBeenCalledWith(BERSA_110M_CONFIG.name);
    expect(options.store.get).not.toHaveBeenCalled();
    expect(service.manager.status().state).toBe("unavailable");
  });
});
