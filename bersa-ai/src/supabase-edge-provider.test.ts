import { afterEach, describe, expect, it, vi } from "vitest";
import { createBersaSupabaseEdgeProvider } from "./supabase-edge-provider";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("BERSA first-party Supabase Edge provider", () => {
  it("reports unavailable when no validated active MICRO model exists and caches the result briefly", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      status: "no-active-model",
      modelName: "BERSA-MICRO",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createBersaSupabaseEdgeProvider({
      supabaseUrl: "https://edge-no-active-model-test.supabase.co",
      publishableKey: "sb_publishable_test",
    });

    await expect(provider.health()).resolves.toBe(false);
    await expect(provider.health()).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://edge-no-active-model-test.supabase.co/functions/v1/bersa-micro-inference");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("apikey")).toBe("sb_publishable_test");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
  });

  it("reports ready only when the active registry points to BERSA-MICRO", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      status: "active-model-present",
      modelName: "BERSA-MICRO",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createBersaSupabaseEdgeProvider({
      supabaseUrl: "https://edge-active-model-test.supabase.co",
      publishableKey: "sb_publishable_test",
    });
    await expect(provider.health()).resolves.toBe(true);
  });

  it("forwards only the authenticated user JWT and publishable key for native generation", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Réponse BERSA."}}]}\n\n'));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = createBersaSupabaseEdgeProvider({
      supabaseUrl: "https://edge-stream-test.supabase.co",
      publishableKey: "sb_publishable_test",
      authorizationHeader: "Bearer authenticated-user-jwt",
    });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "Bonjour" }],
      maxTokens: 32,
    })) chunks.push(chunk);

    expect(chunks).toEqual(["Réponse BERSA."]);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://edge-stream-test.supabase.co/functions/v1/bersa-micro-inference");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer authenticated-user-jwt");
    expect(new Headers(init.headers).get("apikey")).toBe("sb_publishable_test");
    expect(new Headers(init.headers).get("authorization")).not.toContain("service_role");
  });

  it("refuses generation without an authenticated user JWT", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const provider = createBersaSupabaseEdgeProvider({
      supabaseUrl: "https://edge-unauthenticated-test.supabase.co",
      publishableKey: "sb_publishable_test",
    });
    await expect(async () => {
      for await (const _chunk of provider.stream({ messages: [{ role: "user", content: "Bonjour" }] })) {
        // No output is expected.
      }
    }).rejects.toThrow("Une session Supabase authentifiée est nécessaire");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});