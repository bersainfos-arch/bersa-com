import { describe, expect, it, vi } from "vitest";
import { createBersaPostgresSourceCandidateRegistry } from "./postgres-source-candidate-registry";
import type { BersaSourceCandidate } from "./dossier-source-discovery";

const candidate: BersaSourceCandidate = {
  dossierId: "science",
  title: "Open science paper",
  url: "https://EXAMPLE.org/paper?utm_source=feed#abstract",
  provider: "OpenAlex",
  excerpt: "Bibliographic abstract only.",
  discoveryStatus: "candidate_only",
  rightsStatus: "not_assessed",
  fullTextStatus: "not_retrieved",
  trainingEligible: false,
};

describe("BERSA PostgreSQL source candidate registry", () => {
  it("normalizes URLs and submits only quarantined metadata to the transactional RPC", async () => {
    const rpc = vi.fn(async (_functionName: string, _args: Readonly<Record<string, unknown>>) => ({
      data: { dossierId: "science", processed: 1, total: 1, trainingEligible: false },
      error: null,
    }));
    const registry = createBersaPostgresSourceCandidateRegistry(
      { rpc },
      { now: () => new Date("2026-12-15T10:00:00.000Z") },
    );

    const result = await registry.sync("science", [candidate, candidate]);
    expect(result).toEqual({
      dossierId: "science", processed: 1, total: 1, trainingEligible: false,
    });
    expect(rpc).toHaveBeenCalledOnce();
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe("bersa_sync_source_candidates");
    expect(args["p_dossier_id"]).toBe("science");
    expect(args["p_maximum"]).toBe(null);
    const payload = args["p_candidates"] as Array<Record<string, unknown>>;
    expect(payload).toHaveLength(1);
    expect(payload[0]!).toMatchObject({
      dossierId: "science",
      canonicalUrl: "https://example.org/paper",
      title: "Open science paper",
      trainingEligible: false,
      discoveryStatus: "candidate_only",
      firstDiscoveredAt: "2026-12-15T10:00:00.000Z",
    });
    expect(payload[0]!["candidateId"]).toMatch(/^[a-f0-9]{64}$/);
  });

  it("synchronizes more than one thousand candidates using internal transport chunks", async () => {
    const rpc = vi.fn(async (_name: string, args: Readonly<Record<string, unknown>>) => ({
      data: { dossierId: "science", processed: (args["p_candidates"] as unknown[]).length,
        total: 1001, trainingEligible: false }, error: null,
    }));
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    const candidates = Array.from({ length: 1001 }, (_, index) => ({
      ...candidate, url: "https://example.org/paper-" + index,
    }));
    const result = await registry.sync("science", candidates);
    expect(result).toMatchObject({ processed: 1001, total: 1001, trainingEligible: false });
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.calls.map((call) => (call[1]["p_candidates"] as unknown[]).length)).toEqual([500, 500, 1]);
    expect(rpc.mock.calls.every((call) => call[1]["p_maximum"] === null)).toBe(true);
  });

  it("rejects candidates with unverified rights or retrieved full text", async () => {
    const rpc = vi.fn();
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    await expect(registry.sync("science", [{
      ...candidate, rightsStatus: "approved" as "not_assessed",
    }])).rejects.toThrow("unreviewed, metadata-only");
    await expect(registry.sync("science", [{
      ...candidate, fullTextStatus: "retrieved" as "not_retrieved",
    }])).rejects.toThrow("unreviewed, metadata-only");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects a database response that marks material eligible for training", async () => {
    const rpc = vi.fn(async () => ({
      data: { dossierId: "science", processed: 1, total: 1, trainingEligible: true },
      error: null,
    }));
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    await expect(registry.sync("science", [candidate])).rejects.toThrow("inconsistent");
  });

  it("propagates PostgreSQL errors without silently falling back to JSON storage", async () => {
    const rpc = vi.fn(async () => ({
      data: null, error: { message: "migration missing" },
    }));
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    await expect(registry.sync("science", [candidate])).rejects.toThrow("migration missing");
  });

  it("validates dossier IDs before any RPC", async () => {
    const rpc = vi.fn();
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    await expect(registry.sync("unknown", [])).rejects.toThrow("Unknown");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads only non-training-eligible records from the list RPC", async () => {
    const row = {
      dossierId: "science", candidateId: "a".repeat(64),
      canonicalUrl: "https://example.org/paper", title: "Paper",
      provider: "openalex", excerpt: "Abstract", status: "discovered",
      trainingEligible: false,
    };
    const rpc = vi.fn(async () => ({ data: [row], error: null }));
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    expect(await registry.list("science", 10)).toEqual([row]);
    expect(rpc).toHaveBeenCalledWith("bersa_list_source_candidates", {
      p_dossier_id: "science", p_limit: 10,
    });
  });
});
