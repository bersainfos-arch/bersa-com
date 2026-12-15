import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "../model/architecture";
import { createBersaFilesystemNativeComputeService } from "./filesystem-native-compute-service";

const directories: string[] = [];

async function createRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "bersa-native-host-"));
  directories.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function modelOptions() {
  return {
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
  };
}

describe("BERSA local filesystem native compute composition", () => {
  it("constructs lazily without requiring R2 or reading model artifacts", async () => {
    const rootDirectory = await createRoot();
    const service = createBersaFilesystemNativeComputeService({
      rootDirectory,
      model: modelOptions(),
    });
    expect(service.manager.status().state).toBe("unloaded");
    expect(typeof service.fetch).toBe("function");
  });

  it("reports not-ready until a validated active model exists on local disk", async () => {
    const rootDirectory = await createRoot();
    const service = createBersaFilesystemNativeComputeService({
      rootDirectory,
      model: modelOptions(),
    });
    const response = await service.fetch(new Request(
      "http://127.0.0.1/internal/bersa-ai/health",
      { headers: { "x-bersa-internal-protocol": "1" } },
    ));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ready: false, model: "", versionId: null });
    expect(service.manager.status().state).toBe("unavailable");
  });

  it("still requires a positive host memory budget", async () => {
    const rootDirectory = await createRoot();
    expect(() => createBersaFilesystemNativeComputeService({
      rootDirectory,
      model: { ...modelOptions(), availableMemoryBytes: 0 },
    })).toThrow("An explicit compute-host memory budget is required");
  });
});
