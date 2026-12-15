/**
 * Structural adapter for a Cloudflare R2 bucket binding.
 *
 * Pass env.BERSA_MODEL_ARTIFACTS from a Worker handler. This module imports
 * no Cloudflare SDK types, so it remains testable in the existing TypeScript
 * toolchain and does not create a provider-specific AI dependency.
 */
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaR2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface BersaR2Bucket {
  get(key: string): Promise<BersaR2ObjectBody | null>;
  put(
    key: string,
    value: Uint8Array,
    options?: {
      httpMetadata?: { contentType?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<unknown>;
}

export function createBersaR2ArtifactStore(bucket: BersaR2Bucket): BersaArtifactStore {
  return {
    async get(key: string): Promise<Uint8Array | null> {
      const object = await bucket.get(key);
      if (!object) return null;
      return new Uint8Array(await object.arrayBuffer());
    },
    async put(
      key: string,
      value: Uint8Array,
      metadata: Readonly<Record<string, string>> = {},
    ): Promise<void> {
      const contentType = metadata["content-type"];
      const customMetadata = Object.fromEntries(
        Object.entries(metadata).filter(([name]) => name !== "content-type"),
      );
      await bucket.put(key, value, {
        ...(contentType ? { httpMetadata: { contentType } } : {}),
        ...(Object.keys(customMetadata).length > 0 ? { customMetadata } : {}),
      });
    },
  };
}
