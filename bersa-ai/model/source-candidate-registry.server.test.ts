import { describe, expect, it, vi } from "vitest";
import { syncBersaCrossrefCandidatesToSupabase, type BersaSourceCandidateSyncClient } from "./source-candidate-registry-sync";
import type { BersaDiscoveredSource } from "../scripts/crossref-metadata-discovery";

const candidate: BersaDiscoveredSource = {
  schemaVersion: 1,
  dossierId: "science",
  title: "Research on open science",
  url: "https://doi.org/10.1234/ABC?utm_source=test#abstract",
  provider: "Crossref",
  excerpt: "Author · Publisher · Licence non déterminée.",
  discoveryStatus: "candidate_only",
  rightsStatus: "not_assessed",
  fullTextStatus: "not_retrieved",
  trainingEligible: false,
  providerRecordId: "10.1234/abc",
  doi: "10.1234/abc",
  authors: ["A. Author"],
  publisher: "Publisher",
  publicationDate: "2024",
  landingPageUrl: "https://doi.org/10.1234/abc",
  language: "en",
  licenseHints: [],
};

function client(response: { data: unknown; error: { message: string } | null }): BersaSourceCandidateSyncClient {
  return { rpc: vi.fn(async () => response) };
}

describe("Supabase source candidate metadata sync", () => {
  it("stores canonical metadata in quarantine and never grants training eligibility", async () => {
    const api = client({
      data: { dossierId: "science", processed: 1, total: 1, trainingEligible: false },
      error: null,
    });
    const report = await syncBersaCrossrefCandidatesToSupabase(api, "science", [candidate],
      () => new Date("2026-12-16T00:00:00.000Z"));
    expect(report).toEqual({
      dossierId: "science", processed: 1, total: 1, trainingEligible: false,
      quality: {
        totalCandidates: 1, uniqueUrls: 1, duplicateGroups: [],
        emptyExcerptCandidateIds: [], missingMetadataCandidateIds: [],
        crossDossierDuplicateCount: 0, trainingEligibleCount: 0,
      },
    });
    const args = vi.mocked(api.rpc).mock.calls[0]?.[1] as Record<string, unknown>;
    const records = args["p_candidates"] as Array<Record<string, unknown>>;
    expect(records[0]?.["canonicalUrl"]).toBe("https://doi.org/10.1234/abc");
    expect(records[0]?.["trainingEligible"]).toBe(false);
    expect(records[0]?.["discoveryStatus"]).toBe("candidate_only");
    expect(records[0]?.["candidateId"]).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects unassessed-state changes before calling Supabase", async () => {
    const api = client({ data: null, error: null });
    await expect(syncBersaCrossrefCandidatesToSupabase(api, "science", [
      { ...candidate, trainingEligible: true } as unknown as BersaDiscoveredSource,
    ])).rejects.toThrow("unassessed Crossref");
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it("fails closed on RPC errors", async () => {
    const api = client({ data: null, error: { message: "permission denied" } });
    await expect(syncBersaCrossrefCandidatesToSupabase(api, "science", [candidate]))
      .rejects.toThrow("permission denied");
  });
});
