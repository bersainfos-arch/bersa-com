import { beforeEach, describe, expect, it, vi } from "vitest";

const { discover, getRegistry, sync } = vi.hoisted(() => ({
  discover: vi.fn(),
  getRegistry: vi.fn(),
  sync: vi.fn(),
}));
vi.mock("./dossier-source-discovery", () => ({
  BERSA_DOSSIER_SEARCH_PROFILES: [
    { dossierId: "general", queries: ["general"] },
    { dossierId: "education", queries: ["education"] },
  ],
  discoverBersaDossierSources: discover,
}));
vi.mock("./postgres-source-candidate-registry.server", () => ({
  getServerBersaPostgresSourceCandidateRegistry: getRegistry,
}));

import { syncBersaSourcesToPostgres } from "./sync-dossier-sources-postgres.server";

beforeEach(() => {
  vi.clearAllMocks();
  getRegistry.mockReturnValue({ sync });
  discover.mockImplementation(async (dossierId: string) => ({
    dossierId,
    candidates: [{
      dossierId, title: "Notice", url: "https://example.org/" + dossierId,
      provider: "openalex", excerpt: "", discoveryStatus: "candidate_only",
      rightsStatus: "not_assessed", fullTextStatus: "not_retrieved",
      trainingEligible: false,
    }],
    warnings: [],
  }));
  sync.mockImplementation(async (dossierId: string, candidates: unknown[]) => ({
    dossierId, processed: candidates.length, total: candidates.length, trainingEligible: false,
  }));
});

describe("BERSA PostgreSQL source discovery orchestration", () => {
  it("runs dossiers sequentially and records persisted counts", async () => {
    const events: string[] = [];
    discover.mockImplementation(async (dossierId: string) => {
      events.push("discover:" + dossierId);
      return {
        dossierId, candidates: [{
          dossierId, title: "Notice", url: "https://example.org/" + dossierId,
          provider: "openalex", excerpt: "", discoveryStatus: "candidate_only",
          rightsStatus: "not_assessed", fullTextStatus: "not_retrieved",
          trainingEligible: false,
        }], warnings: [],
      };
    });
    sync.mockImplementation(async (dossierId: string) => {
      events.push("persist:" + dossierId);
      return { dossierId, processed: 1, total: 1, trainingEligible: false };
    });

    const results = await syncBersaSourcesToPostgres({ dossierIds: ["general", "education"] });
    expect(events).toEqual([
      "discover:general", "persist:general", "discover:education", "persist:education",
    ]);
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.trainingEligible === false)).toBe(true);
  });

  it("retains discovery counts when persistence fails and continues to the next dossier", async () => {
    sync.mockRejectedValueOnce(new Error("database unavailable"));
    const results = await syncBersaSourcesToPostgres({ dossierIds: ["general", "education"] });
    expect(results[0]).toMatchObject({
      dossierId: "general", discovered: 1, persisted: 0, error: "database unavailable",
    });
    expect(results[1]).toMatchObject({ dossierId: "education", discovered: 1, persisted: 1 });
  });

  it("rejects invalid requests and pre-aborted runs before discovery", async () => {
    await expect(syncBersaSourcesToPostgres({ dossierIds: ["unknown"] })).rejects.toThrow("Unknown");
    const controller = new AbortController();
    controller.abort();
    await expect(syncBersaSourcesToPostgres({ dossierIds: ["general"], signal: controller.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(discover).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it("does not start discovery if the private registry cannot be initialized", async () => {
    getRegistry.mockImplementationOnce(() => { throw new Error("private database unavailable"); });
    await expect(syncBersaSourcesToPostgres({ dossierIds: ["general"] }))
      .rejects.toThrow("private database unavailable");
    expect(discover).not.toHaveBeenCalled();
  });
});
