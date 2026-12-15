import { describe, expect, it, vi } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import type { BersaR2Bucket } from "../model/cloudflare-r2-store";
import { createBersaR2NativeComputeService } from "./r2-native-compute-service";

function options(availableMemoryBytes?: number, withRegistry = true) {
  return {
    bucket: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
    } as BersaR2Bucket,
    model: {
      modelName: BERSA_110M_CONFIG.name,
      config: BERSA_110M_CONFIG,
      ...(availableMemoryBytes !== undefined ? { availableMemoryBytes } : {}),
      artifacts: {
        maximumArtifactBytes: 512 * 1024 * 1024,
        maximumTensorArtifactBytes: 256 * 1024 * 1024,
        maximumFloat32WeightBytes: 512 * 1024 * 1024,
      },
      runtime: {
        maximumWeightBytes: 512 * 1024 * 1024,
        maximumNewTokens: 512,
      },
      ...(withRegistry ? {
        registryControlPlane: {
          getActive: vi.fn(async () => null),
          getRevision: vi.fn(async () => 0),
          registerVersion: vi.fn(async () => {}),
          validateVersion: vi.fn(async () => {}),
          transitionActive: vi.fn(async () => { throw new Error("not used in this test"); }),
        },
      } : {}),
    },
  } as unknown as Parameters<typeof createBersaR2NativeComputeService>[0];
}

describe("R2-backed BERSA native compute service", () => {
  it("refuses to start without the authoritative PostgreSQL registry", () => {
    expect(() => createBersaR2NativeComputeService(options(2 * 1024 * 1024 * 1024, false)))
      .toThrow("A PostgreSQL BERSA model registry control plane is required");
  });

  it("refuses to start without a positive safe host memory budget", () => {
    expect(() => createBersaR2NativeComputeService(options())).toThrow(
      "An explicit positive compute-host memory budget is required",
    );
    expect(() => createBersaR2NativeComputeService(options(0))).toThrow(
      "An explicit positive compute-host memory budget is required",
    );
    expect(() => createBersaR2NativeComputeService(options(Number.NaN))).toThrow(
      "An explicit positive compute-host memory budget is required",
    );
  });

  it("creates a lazy service without reading model artifacts during construction", () => {
    const config = options(2 * 1024 * 1024 * 1024);
    const service = createBersaR2NativeComputeService(config);
    expect(service.manager.status().state).toBe("unloaded");
    expect(config.bucket.get).not.toHaveBeenCalled();
    expect(typeof service.fetch).toBe("function");
  });

  it("does not expose an active engine before a successful model load", async () => {
    const config = options(2 * 1024 * 1024 * 1024);
    const service = createBersaR2NativeComputeService(config);
    const response = await service.fetch(new Request(
      "https://compute.internal/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ready: false, model: "", versionId: null });
    expect(config.bucket.get).not.toHaveBeenCalled();
    expect(service.manager.status().state).toBe("unavailable");
  });
});
