import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import {
  readBersaCandidateRegistry,
  registerBersaDiscoveredCandidates,
} from "./source-candidate-registry";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

function candidate(url = "https://example.org/article?utm_source=search#top"): BersaSourceCandidate {
  return {
    dossierId: "science", title: "Étude scientifique", url, provider: "OpenAlex",
    excerpt: "Notice bibliographique", discoveryStatus: "candidate_only",
    rightsStatus: "not_assessed", fullTextStatus: "not_retrieved", trainingEligible: false,
  };
}

describe("BERSA persistent candidate registry", () => {
  it("stores discovery metadata without admitting sources to training", async () => {
    const store = new MemoryStore();
    const result = await registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [candidate()]);
    expect(result.inserted).toBe(1);
    expect(result.candidates[0]).toMatchObject({
      dossierId: "science", status: "discovered", trainingEligible: false,
      canonicalUrl: "https://example.org/article?utm_source=search",
      discoveryCount: 1,
    });
    expect(await readBersaCandidateRegistry(store, { prefix: "candidates" }, "science")).toHaveLength(1);
  });

  it("deduplicates tracking and fragment variants and increments discovery count", async () => {
    const store = new MemoryStore();
    await registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [candidate()]);
    const result = await registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [
      candidate("https://EXAMPLE.org/article?utm_source=other#abstract"),
    ]);
    expect(result.inserted).toBe(0);
    expect(result.refreshed).toBe(1);
    expect(result.total).toBe(1);
    expect(result.candidates[0]?.discoveryCount).toBe(2);
  });

  it("preserves existing status when a candidate is rediscovered", async () => {
    const store = new MemoryStore();
    const first = await registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [candidate()]);
    const item = first.candidates[0]!;
    const key = "candidates/science.json";
    const bytes = store.values.get(key)!;
    const doc = JSON.parse(new TextDecoder().decode(bytes));
    doc.candidates[0].status = "rights_review_pending";
    store.values.set(key, new TextEncoder().encode(JSON.stringify(doc)));
    const result = await registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [candidate()]);
    expect(result.candidates[0]?.status).toBe("rights_review_pending");
    expect(result.candidates[0]?.candidateId).toBe(item.candidateId);
  });

  it("rejects cross-dossier, training-eligible and unknown-dossier records", async () => {
    const store = new MemoryStore();
    await expect(registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [
      { ...candidate(), dossierId: "health" },
    ])).rejects.toThrow("quarantined");
    await expect(registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [
      { ...candidate(), trainingEligible: true } as unknown as BersaSourceCandidate,
    ])).rejects.toThrow("quarantined");
    await expect(readBersaCandidateRegistry(store, { prefix: "candidates" }, "unknown")).rejects.toThrow("Unknown BERSA");
  });

  it("does not overwrite the registry when the capacity would be exceeded", async () => {
    const store = new MemoryStore();
    await registerBersaDiscoveredCandidates(store, { prefix: "candidates", maximumCandidatesPerDossier: 1 }, "science", [candidate()]);
    const before = store.values.get("candidates/science.json")!.slice();
    await expect(registerBersaDiscoveredCandidates(store, { prefix: "candidates", maximumCandidatesPerDossier: 1 }, "science", [
      candidate("https://example.org/another"),
    ])).rejects.toThrow("capacity");
    expect(store.values.get("candidates/science.json")).toEqual(before);
  });

  it("rejects unsafe URLs and unsafe storage prefixes", async () => {
    const store = new MemoryStore();
    await expect(registerBersaDiscoveredCandidates(store, { prefix: "../escape" }, "science", [candidate()])).rejects.toThrow("path segment");
    await expect(registerBersaDiscoveredCandidates(store, { prefix: "candidates" }, "science", [
      candidate("javascript:alert(1)"),
    ])).rejects.toThrow("HTTP(S)");
  });
});
