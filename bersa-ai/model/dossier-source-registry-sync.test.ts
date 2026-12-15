import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import { readBersaCandidateRegistry } from "./source-candidate-registry";
import { syncBersaDossierSourcesToRegistry } from "./dossier-source-registry-sync";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key)?.slice() ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

function candidate(dossierId: string, url = "https://example.org/paper?utm_campaign=test"): BersaSourceCandidate {
  return {
    dossierId, title: "Article candidat", url, provider: "OpenAlex",
    excerpt: "Notice uniquement; texte intégral non acquis.",
    discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
    fullTextStatus: "not_retrieved", trainingEligible: false,
  };
}

describe("BERSA dossier discovery registry synchronization", () => {
  it("persists discovery batches sequentially without approving sources", async () => {
    const store = new MemoryStore();
    const order: string[] = [];
    const results = await syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, {
      dossierIds: ["science", "education"],
      discover: async (dossierId) => {
        order.push(dossierId);
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    });
    expect(order).toEqual(["science", "education"]);
    expect(results.map((item) => item.registry?.inserted)).toEqual([1, 1]);
    expect((await readBersaCandidateRegistry(store, { prefix: "candidates" }, "science"))[0])
      .toMatchObject({ status: "discovered", trainingEligible: false });
    expect((await readBersaCandidateRegistry(store, { prefix: "candidates" }, "education"))).toHaveLength(1);
  });

  it("supports safe reruns and reports refreshed candidates rather than duplicating them", async () => {
    const store = new MemoryStore();
    const options = {
      dossierIds: ["science"] as const,
      discover: async (dossierId: string) => ({
        dossierId, candidates: [candidate(dossierId)], warnings: ["Notice à vérifier."],
      }),
    };
    const first = await syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, options);
    const second = await syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, options);
    expect(first[0]?.registry?.inserted).toBe(1);
    expect(second[0]?.registry?.inserted).toBe(0);
    expect(second[0]?.registry?.refreshed).toBe(1);
    expect(second[0]?.warnings).toEqual(["Notice à vérifier."]);
    expect(await readBersaCandidateRegistry(store, { prefix: "candidates" }, "science")).toHaveLength(1);
  });

  it("keeps successful earlier dossiers and reports an isolated discovery failure", async () => {
    const store = new MemoryStore();
    const results = await syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, {
      dossierIds: ["science", "education", "health"],
      discover: async (dossierId) => {
        if (dossierId === "education") throw new Error("Provider indisponible.");
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    });
    expect(results.map((item) => item.dossierId)).toEqual(["science", "education", "health"]);
    expect(results[0]?.registry?.inserted).toBe(1);
    expect(results[1]?.error).toBe("Provider indisponible.");
    expect(results[2]?.registry?.inserted).toBe(1);
    expect(await readBersaCandidateRegistry(store, { prefix: "candidates" }, "science")).toHaveLength(1);
    expect(await readBersaCandidateRegistry(store, { prefix: "candidates" }, "health")).toHaveLength(1);
  });

  it("rejects duplicate or unknown dossiers before starting discovery", async () => {
    const store = new MemoryStore();
    let called = false;
    const discover = async (dossierId: string) => {
      called = true;
      return { dossierId, candidates: [], warnings: [] };
    };
    await expect(syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, {
      dossierIds: ["science", "science"], discover,
    })).rejects.toThrow("Unknown or duplicate");
    expect(called).toBe(false);
  });

  it("honors cancellation before the next dossier starts", async () => {
    const store = new MemoryStore();
    const controller = new AbortController();
    const order: string[] = [];
    await expect(syncBersaDossierSourcesToRegistry(store, { prefix: "candidates" }, {
      dossierIds: ["science", "education"],
      signal: controller.signal,
      discover: async (dossierId) => {
        order.push(dossierId);
        if (dossierId === "science") controller.abort();
        return { dossierId, candidates: [candidate(dossierId)], warnings: [] };
      },
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(order).toEqual(["science"]);
    expect(await readBersaCandidateRegistry(store, { prefix: "candidates" }, "science")).toHaveLength(0);
  });
});
