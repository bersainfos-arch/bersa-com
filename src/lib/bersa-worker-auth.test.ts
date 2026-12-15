import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateBersaWorkerRequest } from "./bersa-worker-auth";

const environment = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

afterEach(() => vi.restoreAllMocks());

describe("authenticateBersaWorkerRequest", () => {
  it("rejects missing and malformed bearer credentials without contacting Auth", async () => {
    const fetcher = vi.fn();
    const missing = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api"), environment, fetcher);
    const malformed = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api", {
      headers: { authorization: "Basic abc" },
    }), environment, fetcher);
    expect(missing).toEqual({ authenticated: false, reason: "missing-token" });
    expect(malformed).toEqual({ authenticated: false, reason: "missing-token" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("asks Supabase Auth to validate the token and returns only its verified user ID", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ id: "user-123" }));
    const result = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api", {
      headers: { authorization: "Bearer valid-access-token" },
    }), environment, fetcher);
    expect(result).toEqual({ authenticated: true, identity: { userId: "user-123" } });
    expect(fetcher).toHaveBeenCalledWith(
      new URL("https://project.supabase.co/auth/v1/user"),
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          apikey: "sb_publishable_test",
          authorization: "Bearer valid-access-token",
        }),
      }),
    );
  });

  it("rejects tokens refused by Supabase Auth", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("{}", { status: 401 }));
    const result = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api", {
      headers: { authorization: "Bearer expired-token" },
    }), environment, fetcher);
    expect(result).toEqual({ authenticated: false, reason: "invalid-token" });
  });

  it("fails closed when Supabase Auth is unavailable or not configured", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 }));
    const unavailable = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api", {
      headers: { authorization: "Bearer token" },
    }), environment, fetcher);
    const unconfigured = await authenticateBersaWorkerRequest(new Request("https://bersa.test/api", {
      headers: { authorization: "Bearer token" },
    }), {}, fetcher);
    expect(unavailable).toEqual({ authenticated: false, reason: "unavailable" });
    expect(unconfigured).toEqual({ authenticated: false, reason: "unavailable" });
  });
});
