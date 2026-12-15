import { describe, expect, it, vi } from "vitest";
import { createBersaSupabaseModelRegistry } from "./supabase-model-registry";

const activeResult = {
  pointer: {
    format: "BERSA-ACTIVE-MODEL",
    schemaVersion: 1,
    modelName: "BERSA-LM-110M",
    versionId: "version-001",
    changedAt: "2026-12-15T12:00:00.000Z",
    revision: 4,
  },
  version: {
    format: "BERSA-MODEL-VERSION",
    schemaVersion: 1,
    versionId: "version-001",
    modelName: "BERSA-LM-110M",
    artifactPrefix: "artifacts/version-001",
    artifactManifestKey: "artifacts/version-001/manifest.json",
    artifactManifestSha256: "a".repeat(64),
    tokenizerSha256: "b".repeat(64),
    createdAt: "2026-12-15T11:00:00.000Z",
    status: "active",
    parentVersionId: null,
    validation: {
      passed: true,
      evaluatedAt: "2026-12-15T11:30:00.000Z",
      validationExamples: 100,
      validationLoss: 1,
      validationPerplexity: 2,
      languageCoverage: ["fr"],
      dossierCoverage: ["science"],
    },
  },
};

describe("Supabase BERSA model registry adapter", () => {
  it("reads the active model and its monotonic registry revision from PostgreSQL", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: activeResult, error: null });
    const registry = createBersaSupabaseModelRegistry({ rpc });

    const result = await registry.getActive("BERSA-LM-110M");

    expect(rpc).toHaveBeenCalledWith("bersa_get_active_model_version", {
      p_model_name: "BERSA-LM-110M",
    });
    expect(result?.pointer.revision).toBe(4);
    expect(result?.version.versionId).toBe("version-001");
  });

  it("returns null when PostgreSQL has no active version", async () => {
    const registry = createBersaSupabaseModelRegistry({
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    });
    await expect(registry.getActive("BERSA-LM-110M")).resolves.toBeNull();
  });

  it("fails closed on RPC errors instead of falling back to a Storage pointer", async () => {
    const registry = createBersaSupabaseModelRegistry({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "database unavailable" },
      }),
    });
    await expect(registry.getActive("BERSA-LM-110M"))
      .rejects.toThrow("database unavailable");
  });

  it("rejects a pointer and version that do not agree", async () => {
    const registry = createBersaSupabaseModelRegistry({
      rpc: vi.fn().mockResolvedValue({
        data: {
          ...activeResult,
          version: { ...activeResult.version, versionId: "other-version" },
        },
        error: null,
      }),
    });
    await expect(registry.getActive("BERSA-LM-110M"))
      .rejects.toThrow("inconsistent");
  });
});
