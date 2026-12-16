import { describe, expect, it, vi } from "vitest";
import { syncBersaDiscoveredSourcesToSupabase } from "./source-candidate-registry-discovery-sync";
import type { BersaSourceCandidate } from "./dossier-source-discovery";

const source: BersaSourceCandidate = {
  dossierId: "science", title: "Open science paper",
  url: "https://Example.org/paper/?utm_source=feed#section",
  provider: "Wikimedia", excerpt: "A bibliographic discovery lead.",
  discoveryStatus: "candidate_only", rightsStatus: "not_assessed",
  fullTextStatus: "not_retrieved", trainingEligible: false,
};
describe("syncBersaDiscoveredSourcesToSupabase", () => {
  it("stores canonical metadata only and keeps training disabled", async () => {
    const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => ({
      data: { dossierId: "science", processed: 1, total: 1, trainingEligible: false },
      error: null,
    }));
    const report = await syncBersaDiscoveredSourcesToSupabase({ rpc }, "science", [source],
      () => new Date("2026-12-16T10:00:00.000Z"));
    expect(report.trainingEligible).toBe(false);
    expect(report.quality).toMatchObject({ totalCandidates: 1, uniqueUrls: 1, trainingEligibleCount: 0 });
    const payload = rpc.mock.calls[0]?.[1]["p_candidates"] as Array<Record<string, unknown>>;
    expect(payload[0]?.["canonicalUrl"]).toBe("https://example.org/paper");
    expect(payload[0]?.["provider"]).toBe("Wikimedia");
    expect(payload[0]?.["trainingEligible"]).toBe(false);
    expect(payload[0]?.["discoveryStatus"]).toBe("candidate_only");
  });
  it("rejects candidates with unreviewed rights fields altered", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    await expect(syncBersaDiscoveredSourcesToSupabase({ rpc }, "science", [
      { ...source, rightsStatus: "approved" as "not_assessed" },
    ])).rejects.toThrow("Only unassessed");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects non-public URLs", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    await expect(syncBersaDiscoveredSourcesToSupabase({ rpc }, "science", [
      { ...source, url: "file:///etc/passwd" },
    ])).rejects.toThrow("public HTTP(S)");
  });
});
