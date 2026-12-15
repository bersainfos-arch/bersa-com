import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, getStore, syncRegistry } = vi.hoisted(() => {
  const store = { get: vi.fn(), put: vi.fn() };
  return { store, getStore: vi.fn(() => store), syncRegistry: vi.fn(async () => []) };
});
vi.mock("./supabase-artifact-store.server", () => ({
  getBersaServerSupabaseArtifactStore: getStore,
}));
vi.mock("./dossier-source-registry-sync", () => ({
  syncBersaDossierSourcesToRegistry: syncRegistry,
}));

import { syncBersaDossierSourcesToSupabaseRegistry } from "./dossier-source-registry-supabase.server";

beforeEach(() => {
  vi.clearAllMocks();
  getStore.mockImplementation(() => store);
  syncRegistry.mockResolvedValue([]);
});

describe("BERSA server corpus registry composition", () => {
  it("resolves the private store before starting discovery and delegates explicit options", async () => {
    const registryOptions = { prefix: "corpus/candidate-registry" };
    const syncOptions = { dossierIds: ["science"], maximumCandidatesPerDossier: 25 };
    await syncBersaDossierSourcesToSupabaseRegistry(registryOptions, syncOptions);
    expect(getStore).toHaveBeenCalledOnce();
    expect(syncRegistry).toHaveBeenCalledOnce();
    expect(syncRegistry).toHaveBeenCalledWith(store, registryOptions, syncOptions);
  });

  it("fails closed before discovery when private storage cannot be resolved", async () => {
    getStore.mockImplementationOnce(() => {
      throw new Error("BERSA_AI_STORAGE_BUCKET is not configured.");
    });
    await expect(syncBersaDossierSourcesToSupabaseRegistry({
      prefix: "corpus/candidate-registry",
    })).rejects.toThrow("not configured");
    expect(syncRegistry).not.toHaveBeenCalled();
  });
});
