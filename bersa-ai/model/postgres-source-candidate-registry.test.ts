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
    expect(args["p_maximum"]).toBe(50_000);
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

  it("validates dossier IDs and batch sizes before any RPC", async () => {
    const rpc = vi.fn();
    const registry = createBersaPostgresSourceCandidateRegistry({ rpc });
    await expect(registry.sync("unknown", [])).rejects.toThrow("Unknown");
    await expect(registry.list("science", 5001)).rejects.toThrow("Invalid");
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
