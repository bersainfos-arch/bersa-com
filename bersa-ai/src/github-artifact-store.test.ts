import { afterEach, describe, expect, it, vi } from "vitest";
import { createBersaGitHubArtifactStore } from "./github-artifact-store";

afterEach(() => vi.unstubAllGlobals());

describe("BERSA GitHub artifact store", () => {
  it("reads a public artifact from the configured repository and branch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const store = createBersaGitHubArtifactStore({
      owner: "bersainfos-arch",
      repository: "bersa-com",
      ref: "icon-512.png",
    });
    const bytes = await store.get("bersa-ai/model/artifacts/manifest.json");
    expect([...bytes ?? []]).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/bersainfos-arch/bersa-com/icon-512.png/bersa-ai/model/artifacts/manifest.json",
      expect.objectContaining({ method: "GET", cache: "no-store", redirect: "error" }),
    );
  });

  it("returns null for an artifact that does not exist", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));
    const store = createBersaGitHubArtifactStore({ owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" });
    await expect(store.get("missing.bin")).resolves.toBeNull();
  });

  it("rejects path traversal before making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const store = createBersaGitHubArtifactStore({ owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" });
    await expect(store.get("../private.bin")).rejects.toThrow("Invalid GitHub artifact key");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects objects larger than the configured limit", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const store = createBersaGitHubArtifactStore({
      owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png", maximumObjectBytes: 3,
    });
    await expect(store.get("large.bin")).rejects.toThrow("size limit");
  });

  it("never permits unauthenticated writes from the browser", async () => {
    const store = createBersaGitHubArtifactStore({ owner: "bersainfos-arch", repository: "bersa-com", ref: "icon-512.png" });
    await expect(store.put("weights/shard.bin", new Uint8Array([1]))).rejects.toThrow("read-only");
  });
  it("enforces the object limit while streaming when Content-Length is absent", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4]));
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
    const store = createBersaGitHubArtifactStore({
      owner: "bersainfos-arch",
      repository: "bersa-com",
      ref: "icon-512.png",
      maximumObjectBytes: 3,
    });
    await expect(store.get("weights/shard.i8")).rejects.toThrow("size limit");
  });

  it("surfaces non-404 GitHub HTTP failures without treating them as missing files", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));
    const store = createBersaGitHubArtifactStore({
      owner: "bersainfos-arch",
      repository: "bersa-com",
      ref: "icon-512.png",
    });
    await expect(store.get("weights/shard.i8")).rejects.toThrow("HTTP 503");
  });

});
