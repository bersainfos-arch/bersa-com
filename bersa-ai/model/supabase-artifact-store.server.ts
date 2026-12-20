/**
 * Trusted server-only entry point for BERSA AI artifacts in Supabase Storage.
 *
 * The existing private bucket bersa-lm-storage is the default; an explicit override is optional.
 * Existing application buckets are rejected. The service-role client is
 * imported only from this .server.ts module and must never reach browser code.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { BersaArtifactStore } from "./artifact-store";
import {
  createBersaSupabaseArtifactStore,
  type BersaSupabaseStorageBucket,
} from "./supabase-artifact-store";

const RESERVED_APPLICATION_BUCKETS = new Set(["books", "community"]);
export const DEFAULT_BERSA_AI_STORAGE_BUCKET = "bersa-lm-storage";

export interface BersaServerSupabaseArtifactStoreOptions {
  readonly bucketName: string;
  readonly storage: {
    from(name: string): BersaSupabaseStorageBucket;
  };
}

export function validateBersaAiStorageBucketName(value: string): string {
  const bucketName = typeof value === "string" ? value.trim() : "";
  if (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(bucketName)) {
    throw new Error("BERSA_AI_STORAGE_BUCKET must be a valid dedicated Storage bucket name.");
  }
  if (RESERVED_APPLICATION_BUCKETS.has(bucketName)) {
    throw new Error("BERSA AI must not reuse the application books or community Storage buckets.");
  }
  return bucketName;
}

/** Injectable composition point for tests and trusted server runtimes. */
export function createBersaServerSupabaseArtifactStore(
  options: BersaServerSupabaseArtifactStoreOptions,
): BersaArtifactStore {
  const bucketName = validateBersaAiStorageBucketName(options.bucketName);
  const bucket = options.storage.from(bucketName);
  return createBersaSupabaseArtifactStore({
    bucket,
    prefix: "bersa-ai",
  });
}

/**
 * Resolves the production store lazily. It defaults to the verified private BERSA-LM
 * bucket and rejects reserved application buckets; it never falls back to books/community.
 */
export function getBersaServerSupabaseArtifactStore(bucketNameOverride?: string): BersaArtifactStore {
  const bucketName = bucketNameOverride?.trim()
    || process.env["BERSA_AI_STORAGE_BUCKET"]?.trim()
    || DEFAULT_BERSA_AI_STORAGE_BUCKET;
  return createBersaServerSupabaseArtifactStore({
    bucketName,
    storage: supabaseAdmin.storage,
  });
}
