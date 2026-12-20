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
    options?: { contentType?: string; upsert?: boolean },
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
          || /^corpora\/[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/manifest\.json$/.test(key)
          || /^corpora\/[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/index\/(?:ids|content)\/[A-Za-z0-9._%-]+\.json$/.test(key)
          // The live corpus writer uses the singular "corpus" namespace; keep
          // its manifest and dedup pointers mutable without opening batch payloads.
          || /^corpus\/[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/manifest\.json$/.test(key)
          || /^corpus\/[a-zA-Z0-9][a-zA-Z0-9._-]{1,78}[a-zA-Z0-9]\/index\/(?:ids|content)\/[A-Za-z0-9._%-]+\.json$/.test(key)
          || /^training-sessions\/[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}\/session\.json$/.test(key));
      if (metadata["bersa-mutable"] === "true" && !mutableRegistryRecord) {
        throw new Error("Only explicitly allowlisted BERSA model or corpus registry control records may be updated.");
      }
      const { error } = await options.bucket.upload(path, body, {
        contentType,
        upsert: mutableRegistryRecord,
      });
      if (error) throw new Error("BERSA Supabase artifact upload failed: " + error.message);
    },
  };
}
