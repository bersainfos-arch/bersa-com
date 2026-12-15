import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import {
  exportBersaReleasePublicKey,
  generateBersaReleaseKeyPair,
  signBersaModelBundle,
  verifyBersaModelBundleSignature,
} from "./bundle-signature";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }
  async put(key: string, value: Uint8Array): Promise<void> {
    this.values.set(key, value.slice());
  }
}

describe("BERSA offline bundle release signatures", () => {
  it("verifies a signed integrity record using a separately supplied public key", async () => {
    const store = new MemoryStore();
    const prefix = "models/signed-test";
    await store.put(`${prefix}/bundle-integrity.json`,
      new TextEncoder().encode(JSON.stringify({
        format: "BERSA-BUNDLE-INTEGRITY",
        version: 1,
        modelName: "BERSA-LM-test",
        manifestSha256: "a".repeat(64),
        tokenizerSha256: "b".repeat(64),
      })));
    const keys = await generateBersaReleaseKeyPair();
    const publicJwk = await exportBersaReleasePublicKey(keys.publicKey);
    await signBersaModelBundle(store, prefix, keys.privateKey);
    await expect(verifyBersaModelBundleSignature(store, prefix, publicJwk)).resolves.toBeUndefined();

    await store.put(`${prefix}/bundle-integrity.json`, new TextEncoder().encode("tampered"));
    await expect(verifyBersaModelBundleSignature(store, prefix, publicJwk))
      .rejects.toThrow("release signature verification failed");
  });

  it("refuses a bundle with no signature record", async () => {
    const store = new MemoryStore();
    await store.put("models/unsigned/bundle-integrity.json", new Uint8Array([1]));
    const keys = await generateBersaReleaseKeyPair();
    await expect(verifyBersaModelBundleSignature(
      store, "models/unsigned", await exportBersaReleasePublicKey(keys.publicKey),
    )).rejects.toThrow("missing its signed release record");
  });
});
