import { describe, expect, it, vi } from "vitest";
import { createBersaSupabaseModelRegistry } from "./supabase-model-registry";

const activeResult = {
  revision: 4,
  pointer: {
    format: "BERSA-ACTIVE-MODEL",
    schemaVersion: 1,
    modelName: "BERSA-LM-110M",
    versionId: "version-001",
    changedAt: "2026-12-15T12:00:00.000Z",
    reason: "promotion",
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
      promotionEligible: true,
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
      rpc: vi.fn().mockResolvedValue({ data: { revision: 0, pointer: null, version: null }, error: null }),
    });
    await expect(registry.getActive("BERSA-LM-110M")).resolves.toBeNull();
    await expect(registry.getRevision("BERSA-LM-110M")).resolves.toBe(0);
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

  it("registers, validates, and transitions through transactional SQL RPCs", async () => {
    const transitionPointer = {
      format: "BERSA-ACTIVE-MODEL",
      schemaVersion: 1,
      modelName: "BERSA-LM-110M",
      versionId: "version-001",
      changedAt: "2026-12-15T12:00:00.000Z",
      reason: "promotion",
      revision: 1,
    };
    const rpc = vi.fn(async (functionName: string) => {
      if (functionName === "bersa_get_active_model_version") {
        return { data: { revision: 0, pointer: null, version: null }, error: null };
      }
      if (functionName === "bersa_transition_active_model") {
        return { data: transitionPointer, error: null };
      }
      return { data: {}, error: null };
    });
    const registry = createBersaSupabaseModelRegistry({ rpc });
    const candidateRecord = { ...activeResult.version, status: "candidate", validation: null };
    await registry.registerVersion(candidateRecord as never);
    await registry.validateVersion("BERSA-LM-110M", "version-001", activeResult.version.validation as never);
    await expect(registry.getRevision("BERSA-LM-110M")).resolves.toBe(0);
    const pointer = await registry.transitionActive("BERSA-LM-110M", "version-001", 0, "promotion");
    expect(pointer.versionId).toBe("version-001");
    expect(rpc).toHaveBeenNthCalledWith(1, "bersa_register_model_version", { p_record: candidateRecord });
    expect(rpc).toHaveBeenNthCalledWith(2, "bersa_validate_model_version", {
      p_model_name: "BERSA-LM-110M", p_version_id: "version-001", p_validation: activeResult.version.validation,
    });
    expect(rpc).toHaveBeenNthCalledWith(3, "bersa_get_active_model_version", { p_model_name: "BERSA-LM-110M" });
    expect(rpc).toHaveBeenNthCalledWith(4, "bersa_transition_active_model", {
      p_model_name: "BERSA-LM-110M", p_version_id: "version-001", p_expected_revision: 0, p_reason: "promotion",
    });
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
