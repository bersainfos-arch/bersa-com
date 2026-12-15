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

async function fixture() {
  const store = new MemoryStore();
  const prefix = "models/signed-test";
  await store.put(`${prefix}/bundle-integrity.json`, new TextEncoder().encode(JSON.stringify({
    format: "BERSA-BUNDLE-INTEGRITY",
    version: 1,
    modelName: "BERSA-LM-test",
    manifestSha256: "a".repeat(64),
    tokenizerSha256: "b".repeat(64),
  })));
  const keys = await generateBersaReleaseKeyPair();
  const publicJwk = await exportBersaReleasePublicKey(keys.publicKey);
  const keyId = "bersa-key-primary";
  const policy = {
    keys: { [keyId]: publicJwk },
    acceptedKeyIds: [keyId],
    revokedKeyIds: [],
  };
  await signBersaModelBundle(store, prefix, keys.privateKey, keyId);
  return { store, prefix, keys, policy, keyId };
}

describe("BERSA offline bundle release signatures", () => {
  it("verifies a signed integrity record against the trusted keyring", async () => {
    const { store, prefix, policy } = await fixture();
    await expect(verifyBersaModelBundleSignature(store, prefix, policy)).resolves.toBeUndefined();
    await store.put(`${prefix}/bundle-integrity.json`, new TextEncoder().encode("tampered"));
    await expect(verifyBersaModelBundleSignature(store, prefix, policy))
      .rejects.toThrow("release signature verification failed");
  });

  it("refuses a bundle with no signature record", async () => {
    const { store, keys } = await fixture();
    const policy = {
      keys: { "bersa-key-primary": await exportBersaReleasePublicKey(keys.publicKey) },
      acceptedKeyIds: ["bersa-key-primary"],
      revokedKeyIds: [],
    };
    await store.put("models/unsigned/bundle-integrity.json", new Uint8Array([1]));
    await expect(verifyBersaModelBundleSignature(store, "models/unsigned", policy))
      .rejects.toThrow("missing its signed release record");
  });

  it("rejects a revoked signing key even when its signature is valid", async () => {
    const { store, prefix, policy, keyId } = await fixture();
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      ...policy, revokedKeyIds: [keyId],
    })).rejects.toThrow("signing key is revoked");
  });

  it("binds the signing key ID to the cryptographic signature", async () => {
    const { store, prefix, policy } = await fixture();
    const signatureBytes = await store.get(`${prefix}/bundle-signature.json`);
    if (!signatureBytes) throw new Error("Test signature record missing.");
    const record = JSON.parse(new TextDecoder().decode(signatureBytes));
    record.keyId = "bersa-key-altered";
    await store.put(`${prefix}/bundle-signature.json`, new TextEncoder().encode(JSON.stringify(record)));
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      keys: { ...policy.keys, "bersa-key-altered": policy.keys["bersa-key-primary"] },
      acceptedKeyIds: ["bersa-key-altered"],
      revokedKeyIds: [],
    })).rejects.toThrow("release signature verification failed");
  });

  it("rejects a key outside the accepted rotation set", async () => {
    const { store, prefix, policy } = await fixture();
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      ...policy, acceptedKeyIds: [],
    })).rejects.toThrow("signing key is not accepted");
  });

  it("supports overlapping old and new keys during controlled rotation", async () => {
    const { store, prefix, policy } = await fixture();
    const replacement = await generateBersaReleaseKeyPair();
    const replacementId = "bersa-key-next";
    const replacementJwk = await exportBersaReleasePublicKey(replacement.publicKey);
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      keys: { ...policy.keys, [replacementId]: replacementJwk },
      acceptedKeyIds: ["bersa-key-primary", replacementId],
      revokedKeyIds: [],
    })).resolves.toBeUndefined();
    await signBersaModelBundle(store, prefix, replacement.privateKey, replacementId);
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      keys: { ...policy.keys, [replacementId]: replacementJwk },
      acceptedKeyIds: ["bersa-key-primary", replacementId],
      revokedKeyIds: [],
    })).resolves.toBeUndefined();
    await expect(verifyBersaModelBundleSignature(store, prefix, {
      keys: { ...policy.keys, [replacementId]: replacementJwk },
      acceptedKeyIds: [replacementId],
      revokedKeyIds: ["bersa-key-primary"],
    })).resolves.toBeUndefined();
  });
});
