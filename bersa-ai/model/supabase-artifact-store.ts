/**
 * Supabase Storage adapter for BERSA model artifacts and checkpoints.
 * The Supabase client is injected by the server runtime; no credentials are
 * read from source code and no service-role key is exposed to the browser.
 */
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaSupabaseStorageBucket {
  download(path: string): Promise<{
    data: Blob | null;
    error: { message: string } | null;
  }>;
  upload(
    path: string,
    file: Blob | Uint8Array,
    options?: { contentType?: string; cacheControl?: string; upsert?: boolean },
  ): Promise<{
    data: unknown;
    error: { message: string } | null;
  }>;
}

export interface BersaSupabaseStorageOptions {
  readonly bucket: BersaSupabaseStorageBucket;
  readonly prefix?: string;
}

function validateKey(key: string): string {
  if (typeof key !== "string" || !key.trim() || key.startsWith("/")
    || key.includes("\\") || /[\u0000-\u001f\u007f]/.test(key)) {
    throw new Error("Invalid BERSA Supabase artifact key.");
  }
  const segments = key.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) {
    throw new Error("Invalid BERSA Supabase artifact key.");
  }
  return segments.map(encodeURIComponent).join("/");
}
export function createBersaSupabaseArtifactStore(
  options: BersaSupabaseStorageOptions,
): BersaArtifactStore {
  const prefix = options.prefix?.replace(/^\/+|\/+$/g, "") ?? "";
  const prefixSegments = prefix.split("/");
  if (prefix && (prefix.includes("\\") || /[\u0000-\u001f\u007f]/.test(prefix)
    || prefixSegments.some((part) => !part || part === "." || part === ".."))) {
    throw new Error("Invalid BERSA Supabase storage prefix.");
  }
  const normalizedPrefix = prefix ? prefixSegments.map(encodeURIComponent).join("/") + "/" : "";
  return {
    async get(key: string): Promise<Uint8Array | null> {
      const path = normalizedPrefix + validateKey(key);
      const { data, error } = await options.bucket.download(path);
      if (error) {
        if (/not found|object not found|404/i.test(error.message)) return null;
        throw new Error("BERSA Supabase artifact download failed: " + error.message);
      }
      if (!data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async put(
      key: string,
      value: Uint8Array,
      metadata: Readonly<Record<string, string>> = {},
    ): Promise<void> {
      if (!(value instanceof Uint8Array)) throw new Error("BERSA artifact value must be bytes.");
      const path = normalizedPrefix + validateKey(key);
      const contentType = metadata["content-type"] ?? "application/octet-stream";
      const body = new Blob([new Uint8Array(value)], { type: contentType });
      const mutableRegistryRecord = metadata["bersa-mutable"] === "true"
        && (/^model-versions\/[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}\/version\.json$/.test(key)
          || /^model-versions\/active\/[a-zA-Z0-9._%-]+\.json$/.test(key)
          || /^corpus\/candidate-registry\/(general|education|science|mathematics|law-governance|history-culture|technology|economy-development|health|environment)\.json$/.test(key)
          // Corpus manifests and per-record dedup pointers are mutable control files;
          // the actual JSONL batch payloads and model artifacts remain immutable.
          || /^corpora\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/manifest\.json$/.test(key)
          || /^corpora\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/index\/(?:ids|content|documents)\/[A-Za-z0-9._%-]+\.json$/.test(key)
          // The filesystem/test corpus namespace is singular; keep only BERSA IDs mutable.
          || /^corpus\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/manifest\.json$/.test(key)
          || /^corpus\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/index\/(?:ids|content|documents)\/[A-Za-z0-9._%-]+\.json$/.test(key)
          || /^training-sessions\/[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}\/session\.json$/.test(key)
          // A single version-scoped tokenizer checkpoint pointer advances as BPE merges are persisted.
          || /^training\/tokenizers\/(?:micro|corpus)-[a-zA-Z0-9._-]{3,72}\/training-checkpoint\.json$/.test(key)
          // The latest checkpoint journal is a mutable pointer; epoch checkpoint blobs remain immutable.
          || /^training\/checkpoints\/bersa-[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/micro-[a-zA-Z0-9._-]{3,72}\/[a-f0-9]{16}\/latest\.json$/.test(key));
      if (metadata["bersa-mutable"] === "true" && !mutableRegistryRecord) {
        throw new Error("Only explicitly allowlisted BERSA model or corpus registry control records may be updated.");
      }
      const { error } = await options.bucket.upload(path, body, {
        contentType,
        // Immutable model artifacts must not be served from a stale CDN copy.
        // Versioned paths are unique; zero cache lifetime keeps reads consistent
        // immediately after publication across Supabase Edge regions.
        cacheControl: metadata["cache-control"] ?? "0",
        upsert: mutableRegistryRecord,
      });
      if (error) {
        // Immutable writes may race: another worker can publish the same
        // content-addressed shard after our initial read. Treat Storage's
        // 409 "resource already exists" as success only after byte-for-byte
        // verification; never enable upsert for immutable model/corpus data.
        if (!mutableRegistryRecord && /already exists|duplicate/i.test(error.message)) {
          const { data: existing, error: readError } = await options.bucket.download(path);
          if (!readError && existing) {
            const persisted = new Uint8Array(await existing.arrayBuffer());
            const expected = new Uint8Array(value);
            if (persisted.byteLength === expected.byteLength
              && persisted.every((byte, index) => byte === expected[index])) return;
            throw new Error("BERSA immutable artifact conflict: the existing object has different bytes: " + key);
          }
        }
        throw new Error("BERSA Supabase artifact upload failed: " + error.message);
      }
    },
  };
}
