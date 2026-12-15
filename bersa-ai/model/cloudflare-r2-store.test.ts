import { describe, expect, it } from "vitest";
import { createBersaR2ArtifactStore, type BersaR2Bucket } from "./cloudflare-r2-store";

class FakeR2Bucket implements BersaR2Bucket {
  readonly objects = new Map<string, Uint8Array>();
  readonly options = new Map<string, unknown>();

  async get(key: string) {
    const bytes = this.objects.get(key);
    return bytes ? { arrayBuffer: async (): Promise<ArrayBuffer> => new Uint8Array(bytes).slice().buffer as ArrayBuffer } : null;
  }

  async put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ) {
    this.objects.set(key, new Uint8Array(value));
    this.options.set(key, options);
  }
}

describe("BERSA Cloudflare R2 adapter", () => {
  it("maps artifact reads and writes to the R2 bucket contract", async () => {
    const bucket = new FakeR2Bucket();
    const store = createBersaR2ArtifactStore(bucket);
    const payload = new Uint8Array([7, 8, 9]);
    await store.put("model/chunk.i8", payload, {
      "content-type": "application/octet-stream",
      "bersa-format": "int8",
    });
    expect([...((await store.get("model/chunk.i8")) ?? [])]).toEqual([7, 8, 9]);
    expect(bucket.options.get("model/chunk.i8")).toEqual({
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { "bersa-format": "int8" },
    });
    expect(await store.get("missing")).toBeNull();
  });
});
