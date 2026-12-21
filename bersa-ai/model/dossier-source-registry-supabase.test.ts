import { describe, expect, it, vi } from "vitest";
import { createBersaSupabaseArtifactStore } from "./supabase-artifact-store";
import { syncBersaDossierSourcesToRegistry } from "./dossier-source-registry-sync";
import { readBersaCandidateRegistry } from "./source-candidate-registry";

function makeBucket() {
  const objects = new Map<string, Blob>();
  const bucket = {
    objects,
    download: vi.fn(async (key: string) => ({
      data: objects.get(key) ?? null,
      error: objects.has(key) ? null : { message: "Object not found" },
    })),
    upload: vi.fn(async (key: string, body: Blob, options?: { upsert?: boolean }) => {
      if (objects.has(key) && !options?.upsert) {
        return { data: null, error: { message: "Object already exists" } };
      }
      objects.set(key, body);
      return { data: { path: key }, error: null };
    }),
  };
  return bucket;
}

describe("BERSA discovery to Supabase candidate registry", () => {
  it("persists a discovery, reloads it, and safely refreshes it on rerun", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const registryOptions = { prefix: "corpus/candidate-registry" };
    const discover = async (dossierId: string) => ({
      dossierId,
      candidates: [{
        dossierId,
        title: "Notice scientifique",
        url: "https://example.org/paper?utm_source=first",
        provider: "OpenAlex" as const,
        excerpt: "Notice bibliographique uniquement.",
        discoveryStatus: "candidate_only" as const,
        rightsStatus: "not_assessed" as const,
        fullTextStatus: "not_retrieved" as const,
        trainingEligible: false as const,
      }],
      warnings: [],
    });

    const first = await syncBersaDossierSourcesToRegistry(store, registryOptions, {
      dossierIds: ["science"], discover,
    });
    expect(first[0]?.registry?.inserted).toBe(1);
    const persisted = await readBersaCandidateRegistry(store, registryOptions, "science");
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      status: "discovered",
      trainingEligible: false,
      canonicalUrl: "https://example.org/paper",
    });

    const second = await syncBersaDossierSourcesToRegistry(store, registryOptions, {
      dossierIds: ["science"], discover,
    });
    expect(second[0]?.registry?.inserted).toBe(0);
    expect(second[0]?.registry?.refreshed).toBe(1);
    expect(bucket.upload).toHaveBeenCalledTimes(2);
    expect(bucket.upload).toHaveBeenLastCalledWith(
      "corpus/candidate-registry/science.json",
      expect.any(Blob),
      { contentType: "application/json", cacheControl: "0", upsert: true },
    );
    expect(await readBersaCandidateRegistry(store, registryOptions, "science")).toHaveLength(1);
  });

  it("never enables overwrite for raw corpus documents", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    await expect(store.put("corpus/raw-records/science.json", new Uint8Array([1]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("allowlisted");
    expect(bucket.upload).not.toHaveBeenCalled();
  });
});
