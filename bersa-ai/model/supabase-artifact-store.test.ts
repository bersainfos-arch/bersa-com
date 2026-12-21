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
    upload: vi.fn(async (key: string, body: Blob, options?: { cacheControl?: string; upsert?: boolean }) => {
      if (objects.has(key) && !options?.upsert) return { data: null, error: { message: "Object already exists" } };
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
      { contentType: "application/octet-stream", cacheControl: "0", upsert: false },
    );
    expect([...(await store.get("v1/weights/000001.i8"))!]).toEqual([2, 4, 8]);
  });

  it("accepts a concurrent immutable upload only when the stored bytes are identical", async () => {
    const bucket = makeBucket();
    const originalUpload = bucket.upload.getMockImplementation()!;
    bucket.upload.mockImplementationOnce(async (key, body, options) => {
      bucket.objects.set(key, body);
      return { data: null, error: { message: "The resource already exists" } };
    });
    const store = createBersaSupabaseArtifactStore({ bucket });
    await expect(store.put("corpora/batch-001.jsonl", new Uint8Array([7, 8, 9])))
      .resolves.toBeUndefined();
    expect(bucket.objects.has("corpora/batch-001.jsonl")).toBe(true);
    bucket.upload.mockImplementation(originalUpload);
  });

  it("rejects a duplicate immutable path when its bytes differ", async () => {
    const bucket = makeBucket();
    bucket.objects.set("corpora/batch-002.jsonl", new Blob([new Uint8Array([1, 2, 3])]));
    bucket.upload.mockResolvedValueOnce({ data: null, error: { message: "The resource already exists" } });
    const store = createBersaSupabaseArtifactStore({ bucket });
    await expect(store.put("corpora/batch-002.jsonl", new Uint8Array([3, 2, 1])))
      .rejects.toThrow("existing object has different bytes");
  });

  it("does not overwrite an existing versioned artifact key", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    await store.put("models/v1/manifest.json", new Uint8Array([1]));
    await expect(store.put("models/v1/manifest.json", new Uint8Array([2])))
      .rejects.toThrow("existing object has different bytes");
    expect(bucket.objects.get("models/v1/manifest.json")).toBeInstanceOf(Blob);
    expect([...(await store.get("models/v1/manifest.json"))!]).toEqual([1]);
  });

  it("allows overwriting only explicitly marked model registry control records", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const key = "model-versions/test-version/version.json";
    await store.put(key, new Uint8Array([1]), { "bersa-mutable": "true" });
    await store.put(key, new Uint8Array([2]), { "bersa-mutable": "true" });
    expect(bucket.upload).toHaveBeenLastCalledWith(key, expect.any(Blob), {
      contentType: "application/octet-stream", cacheControl: "0", upsert: true,
    });
    await expect(store.put("models/v1/weights.i8", new Uint8Array([3]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("Only explicitly allowlisted BERSA model or corpus registry control records");
  });

  it("allows updates only for allowlisted BERSA corpus candidate registry records", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const key = "corpus/candidate-registry/science.json";
    await store.put(key, new Uint8Array([1]), { "bersa-mutable": "true" });
    await store.put(key, new Uint8Array([2]), { "bersa-mutable": "true" });
    expect(bucket.upload).toHaveBeenLastCalledWith(key, expect.any(Blob), {
      contentType: "application/octet-stream", cacheControl: "0", upsert: true,
    });
    await expect(store.put("corpus/candidate-registry/unknown.json", new Uint8Array([3]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("allowlisted");
    await expect(store.put("corpus/raw-records/science.json", new Uint8Array([4]), {
      "bersa-mutable": "true",
    })).rejects.toThrow("allowlisted");
  });

  it("allows only singular corpus manifests and dedup pointers to be updated", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    const manifest = "corpus/bersa-general-20261216/manifest.json";
    const idPointer = "corpus/bersa-general-20261216/index/ids/document-001.json";
    const contentPointer = "corpus/bersa-general-20261216/index/content/0123456789abcdef.json";
    await store.put(manifest, new Uint8Array([1]), mutable);
    await store.put(manifest, new Uint8Array([2]), mutable);
    await store.put(idPointer, new Uint8Array([1]), mutable);
    await store.put(idPointer, new Uint8Array([2]), mutable);
    await store.put(contentPointer, new Uint8Array([1]), mutable);
    await store.put(contentPointer, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(contentPointer, expect.any(Blob), {
      contentType: "application/json", cacheControl: "0", upsert: true,
    });
    await expect(store.put("corpus/bersa-general-20261216/batches/general/00000001.json",
      new Uint8Array([3]), mutable)).rejects.toThrow("allowlisted");
    await expect(store.put("corpus/other-path/manifest.json",
      new Uint8Array([4]), mutable)).rejects.toThrow("allowlisted");
  });

  it("allows updates only to a validated durable corpus manifest", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket, prefix: "bersa-ai" });
    const key = "corpora/bersa-general-20261216/manifest.json";
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    await store.put(key, new Uint8Array([1]), mutable);
    await store.put(key, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(
      "bersa-ai/" + key, expect.any(Blob), { contentType: "application/json", cacheControl: "0", upsert: true },
    );
    await expect(store.put("corpora/bersa-general-20261216/batches/general/00000001.json",
      new Uint8Array([3]), { "bersa-mutable": "true" })).rejects.toThrow("allowlisted");
    await expect(store.put("corpora/../manifest.json", new Uint8Array([4]),
      { "bersa-mutable": "true" })).rejects.toThrow("key");
  });

  it("allows only per-record corpus dedup pointers to be updated", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket, prefix: "bersa-ai" });
    const idKey = "corpora/bersa-general-20261216/index/ids/00000000-0000-4000-8000-000000000001.json";
    const contentKey = "corpora/bersa-general-20261216/index/content/0123456789abcdef.json";
    const documentKey = "corpora/bersa-general-20261216/index/documents/00000000-0000-4000-8000-000000000001.json";
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    await store.put(idKey, new Uint8Array([1]), mutable);
    await store.put(idKey, new Uint8Array([2]), mutable);
    await store.put(contentKey, new Uint8Array([1]), mutable);
    await store.put(contentKey, new Uint8Array([2]), mutable);
    await store.put(documentKey, new Uint8Array([1]), mutable);
    await store.put(documentKey, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(
      "bersa-ai/" + documentKey, expect.any(Blob), { contentType: "application/json", cacheControl: "0", upsert: true },
    );
    await expect(store.put("corpora/bersa-general-20261216/batches/science/00000001.json",
      new Uint8Array([3]), mutable)).rejects.toThrow("allowlisted");
  });

  it("allows only the scoped latest BERSA checkpoint journal to be updated", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const key = "training/checkpoints/bersa-general-20261216/micro-50691225245-1/efc597c3410d11cd/latest.json";
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    await store.put(key, new Uint8Array([1]), mutable);
    await store.put(key, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(key, expect.any(Blob), {
      contentType: "application/json", cacheControl: "0", upsert: true,
    });
    await expect(store.put("training/checkpoints/bersa-general-20261216/micro-50691225245-1/efc597c3410d11cd/epoch-00000001.bersackp",
      new Uint8Array([3]), mutable)).rejects.toThrow("allowlisted");
    await expect(store.put("training/checkpoints/other-corpus/micro-50691225245-1/efc597c3410d11cd/latest.json",
      new Uint8Array([4]), mutable)).rejects.toThrow("allowlisted");
  });

  it("allows only the version-scoped tokenizer checkpoint pointer to advance", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const key = "training/tokenizers/corpus-bersa-general-20261216/training-checkpoint.json";
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    await store.put(key, new Uint8Array([1]), mutable);
    await store.put(key, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(key, expect.any(Blob), {
      contentType: "application/json", cacheControl: "0", upsert: true,
    });
    await expect(store.put("training/tokenizers/other-run/training-checkpoint.json",
      new Uint8Array([3]), mutable)).rejects.toThrow("allowlisted");
    await expect(store.put("training/tokenizers/micro-50784782345-1/statistics/manifest.json",
      new Uint8Array([4]), mutable)).rejects.toThrow("allowlisted");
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

  it.each([
    "../outside",
    "models//version",
    "models/./version",
    "models/../outside",
    "models\\version",
    "models/\u0000/version",
  ])("rejects an unsafe prefix: %s", (prefix) => {
    const bucket = makeBucket();
    expect(() => createBersaSupabaseArtifactStore({ bucket, prefix }))
      .toThrow("prefix");
  });

  it("rejects control characters in artifact keys", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    await expect(store.get("models/\u0001/weights.i8")).rejects.toThrow("key");
  });

  it("allows updates to session manifests but never to immutable checkpoint revisions", async () => {
    const bucket = makeBucket();
    const store = createBersaSupabaseArtifactStore({ bucket });
    const manifestKey = "training-sessions/session-001/session.json";
    const mutable = { "content-type": "application/json", "bersa-mutable": "true" };
    await store.put(manifestKey, new Uint8Array([1]), mutable);
    await store.put(manifestKey, new Uint8Array([2]), mutable);
    expect(bucket.upload).toHaveBeenLastCalledWith(manifestKey, expect.any(Blob), {
      contentType: "application/json", cacheControl: "0", upsert: true,
    });
    await expect(store.put(
      "training-sessions/session-001/revisions/checkpoint-00000002.bin",
      new Uint8Array([3]),
      { "bersa-mutable": "true" },
    )).rejects.toThrow("allowlisted");
  });
});
