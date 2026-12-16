import { describe, expect, it, vi } from "vitest";
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import type { BersaPostgresCandidateRegistry } from "./postgres-dossier-source-registry-sync";
import { syncBersaDossierSourcesToPostgres } from "./postgres-dossier-source-registry-sync";

function candidate(dossierId: string): BersaSourceCandidate {
  return {
    dossierId, title: "Notice bibliographique", url: "https://publisher.example/article",
    provider: "OpenAlex", excerpt: "Métadonnées seulement.",
    discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
    fullTextStatus: "not_retrieved", trainingEligible: false,
  };
}

function registry(sync = vi.fn(async (dossierId: string, candidates: readonly BersaSourceCandidate[]) => ({
  dossierId, processed: candidates.length, total: candidates.length, trainingEligible: false as const,
}))) {
  return { client: { sync } as BersaPostgresCandidateRegistry, sync };
}

describe("BERSA PostgreSQL dossier source synchronization", () => {
  it("discovers and persists dossiers sequentially without granting training eligibility", async () => {
    const calls: string[] = [];
    const store = registry();
    const result = await syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["science", "education"],
      discover: async (dossierId) => {
        calls.push(dossierId);
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    });
    expect(calls).toEqual(["science", "education"]);
    expect(result.map((item) => item.registry?.processed)).toEqual([1, 1]);
    expect(store.sync).toHaveBeenCalledTimes(2);
    expect(result.every((item) => item.registry?.trainingEligible === false)).toBe(true);
  });

  it("isolates a failed dossier and continues with the next one", async () => {
    const store = registry();
    const result = await syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["science", "education", "health"],
      discover: async (dossierId) => {
        if (dossierId === "education") throw new Error("Fournisseur indisponible.");
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    });
    expect(result.map((item) => item.dossierId)).toEqual(["science", "education", "health"]);
    expect(result[1]?.error).toBe("Fournisseur indisponible.");
    expect(store.sync).toHaveBeenCalledTimes(2);
  });

  it("rejects duplicate and unknown dossiers before discovery", async () => {
    const store = registry();
    const discover = vi.fn();
    await expect(syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["science", "science"], discover,
    })).rejects.toThrow("Unknown or duplicate");
    await expect(syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["unknown"], discover,
    })).rejects.toThrow("Unknown or duplicate");
    expect(discover).not.toHaveBeenCalled();
  });

  it("validates limits and refuses inconsistent registry responses", async () => {
    const store = registry();
    await expect(syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["science"], maximumCandidatesPerDossier: 101,
    })).rejects.toThrow("maximumCandidatesPerDossier");
    const broken: BersaPostgresCandidateRegistry = {
      sync: async (dossierId) => ({
        dossierId, processed: 99, total: 99, trainingEligible: false,
      }),
    };
    await expect(syncBersaDossierSourcesToPostgres(broken, {
      dossierIds: ["science"],
      discover: async (dossierId) => ({ dossierId, candidates: [candidate(dossierId)], warnings: [] }),
    })).resolves.toMatchObject([{ error: expect.stringContaining("inconsistent") }]);
  });

  it("honors cancellation before starting the next dossier", async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const store = registry();
    await expect(syncBersaDossierSourcesToPostgres(store.client, {
      dossierIds: ["science", "education"], signal: controller.signal,
      discover: async (dossierId) => {
        calls.push(dossierId);
        controller.abort();
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toEqual(["science"]);
    expect(store.sync).not.toHaveBeenCalled();
  });
});
