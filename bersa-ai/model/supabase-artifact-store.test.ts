import { describe, expect, it, vi } from "vitest";
import { createBersaSupabaseArtifactStore } from "./supabase-artifact-store";

function makeBucket() {
  const objects = new Map<string, Blob>();
  return {
    objects,
    download: vi.fn(async (key: string) => ({
      data: objects.get(key) ?? null,
      error: objects.has(key) ? null : { message: "Object not found" },
    })),
    upload: vi.fn(async (key: string, body: Blob) => {
      if (objects.has(key)) return { data: null, error: { message: "Object already exists" } };
      objects.set(key, body);
      return { data: { path: key }, error: null };
    }),
  };
}

describe("BERSA Supabase artifact store", () => {
  it("writes and reads bytes under a configured bucket prefix", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket, prefix: "bersa/models" });
    await store.put("v1/weights/000001.i8", new Uint8Array([2, 4, 8]), {
      "content-type": "application/octet-stream",
    });
    expect(bucket.upload).toHaveBeenCalledWith(
      "bersa/models/v1/weights/000001.i8",
      expect.any(Blob),
      { contentType: "application/octet-stream", upsert: false },
    );
    expect([...(await store.get("v1/weights/000001.i8"))!]).toEqual([2, 4, 8]);
  });

  it("does not overwrite an existing versioned artifact key", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    await store.put("models/v1/manifest.json", new Uint8Array([1]));
    await expect(store.put("models/v1/manifest.json", new Uint8Array([2])))
      .rejects.toThrow("Object already exists");
    expect(bucket.objects.get("models/v1/manifest.json")).toBeInstanceOf(Blob);
    expect([...(await store.get("models/v1/manifest.json"))!]).toEqual([1]);
  });

  it("returns null for a missing object and propagates other storage errors", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    expect(await store.get("missing.bin")).toBeNull();
    bucket.download.mockResolvedValueOnce({ data: null, error: { message: "permission denied" } });
    await expect(store.get("private.bin")).rejects.toThrow("permission denied");
  });

  it("rejects traversal and malformed storage keys", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    for (const key of ["../outside", "/absolute", "a//b", "a/./b", "a\\b"]) {
      await expect(store.get(key)).rejects.toThrow("key");
    }
  });

  it("rejects an unsafe prefix", () => {
    const bucket = makeBucket();
    expect(() => createBersaSupabaseArtifactStore({ bucket, prefix: "../outside" }))
      .toThrow("prefix");
  });
});
