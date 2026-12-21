import { afterEach, describe, expect, it, vi } from "vitest";

const { storageFrom } = vi.hoisted(() => ({ storageFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { storage: { from: storageFrom } },
}));

import {
  createBersaServerSupabaseArtifactStore,
  getBersaServerSupabaseArtifactStore,
  validateBersaAiStorageBucketName,
  DEFAULT_BERSA_AI_STORAGE_BUCKET,
} from "./supabase-artifact-store.server";

function makeBucket() {
  const objects = new Map<string, Blob>();
  return {
    objects,
    download: vi.fn(async (key: string) => ({
      data: objects.get(key) ?? null,
      error: objects.has(key) ? null : { message: "Object not found" },
    })),
    upload: vi.fn(async (key: string, body: Blob, options?: { upsert?: boolean }) => {
      if (objects.has(key) && !options?.upsert) {
        return { data: null, error: { message: "Object already exists" } };
      }
      objects.set(key, body);
      return { data: { path: key }, error: null };
    }),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  storageFrom.mockReset();
});

describe("BERSA server-only Supabase artifact store", () => {
  it("accepts a dedicated bucket name and rejects reserved app buckets", () => {
    expect(validateBersaAiStorageBucketName("bersa-ai-private")).toBe("bersa-ai-private");
    expect(() => validateBersaAiStorageBucketName("books")).toThrow("must not reuse");
    expect(() => validateBersaAiStorageBucketName("community")).toThrow("must not reuse");
    expect(() => validateBersaAiStorageBucketName("../books")).toThrow("valid dedicated");
    expect(() => validateBersaAiStorageBucketName("Books")).toThrow("valid dedicated");
  });

  it("uses only the configured dedicated bucket and a BERSA-owned prefix", async () => {
    const bucket = makeBucket();
    const storage = { from: vi.fn(() => bucket) };
    const store = createBersaServerSupabaseArtifactStore({
      bucketName: "bersa-ai-private",
      storage,
    });

    await store.put("corpus/candidate-registry/science.json", new Uint8Array([7]));
    expect(storage.from).toHaveBeenCalledExactlyOnceWith("bersa-ai-private");
    expect(bucket.upload).toHaveBeenCalledWith(
      "bersa-ai/corpus/candidate-registry/science.json",
      expect.any(Blob),
      { contentType: "application/octet-stream", cacheControl: "0", upsert: false },
    );
    expect([...(await store.get("corpus/candidate-registry/science.json"))!]).toEqual([7]);
  });

  it("uses the existing private BERSA-LM bucket when no bucket variable is configured", () => {
    vi.stubEnv("BERSA_AI_STORAGE_BUCKET", "");
    storageFrom.mockReturnValue(makeBucket());
    const store = getBersaServerSupabaseArtifactStore();
    expect(DEFAULT_BERSA_AI_STORAGE_BUCKET).toBe("bersa-lm-storage");
    expect(storageFrom).toHaveBeenCalledExactlyOnceWith("bersa-lm-storage");
    expect(store).toBeDefined();
  });

  it("resolves the configured bucket lazily through the server admin client", () => {
    const bucket = makeBucket();
    storageFrom.mockReturnValue(bucket);
    vi.stubEnv("BERSA_AI_STORAGE_BUCKET", "bersa-ai-private");

    const store = getBersaServerSupabaseArtifactStore();
    expect(storageFrom).toHaveBeenCalledExactlyOnceWith("bersa-ai-private");
    expect(store).toBeDefined();
  });

  it("does not allow production resolution to reuse application buckets", () => {
    vi.stubEnv("BERSA_AI_STORAGE_BUCKET", "books");
    expect(() => getBersaServerSupabaseArtifactStore()).toThrow("must not reuse");
    expect(storageFrom).not.toHaveBeenCalled();
  });
});
