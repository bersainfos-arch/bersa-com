import { describe, expect, it, vi } from "vitest";
import { verifyBersaSupabaseReadiness, type BersaSupabaseReadinessClient } from "./supabase-readiness";

function client(overrides: Partial<BersaSupabaseReadinessClient> = {}): BersaSupabaseReadinessClient {
  return {
    storage: {
      getBucket: vi.fn(async () => ({ data: { id: "bersa-ai-private", public: false }, error: null })),
    },
    rpc: vi.fn(async (name: string) => ({
      data: name === "bersa_list_source_candidates" ? [] : null,
      error: null,
    })),
    ...overrides,
  };
}

describe("BERSA Supabase readiness", () => {
  it("verifies private bucket and all three database RPCs without mutation", async () => {
    const api = client();
    const result = await verifyBersaSupabaseReadiness(api, "bersa-ai-private");
    expect(result.ready).toBe(true);
    expect(result.verifiedMigrations).toEqual(["0021", "0022", "0023"]);
    expect(api.rpc).toHaveBeenCalledTimes(3);
  });

  it("rejects a missing dedicated bucket", async () => {
    const api = client({
      storage: { getBucket: vi.fn(async () => ({ data: null, error: { message: "not found" } })) },
    });
    await expect(verifyBersaSupabaseReadiness(api, "bersa-ai-private"))
      .rejects.toThrow("bucket");
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it("rejects a public bucket", async () => {
    const api = client({
      storage: { getBucket: vi.fn(async () => ({ data: { public: true }, error: null })) },
    });
    await expect(verifyBersaSupabaseReadiness(api, "bersa-ai-private"))
      .rejects.toThrow("must be private");
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when a migration RPC is unavailable", async () => {
    const api = client({
      rpc: vi.fn(async (name: string) => ({
        data: name === "bersa_list_source_candidates" ? [] : null,
        error: name === "bersa_get_source_rights_review" ? { message: "function missing" } : null,
      })),
    });
    await expect(verifyBersaSupabaseReadiness(api, "bersa-ai-private"))
      .rejects.toThrow("0021–0023");
  });

  it("rejects application buckets and unsafe names", async () => {
    const api = client();
    await expect(verifyBersaSupabaseReadiness(api, "books")).rejects.toThrow("reserved");
    await expect(verifyBersaSupabaseReadiness(api, "../private")).rejects.toThrow("reserved");
    expect(api.storage.getBucket).not.toHaveBeenCalled();
  });
});
