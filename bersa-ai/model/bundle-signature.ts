/**
 * Offline release signing for BERSA model bundles.
 *
 * Keep the private PKCS#8 key outside Workers and R2. The application pins
 * only the public JWK in trusted deployment configuration/source.
 */
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaBundleSignature {
  readonly format: "BERSA-BUNDLE-SIGNATURE";
  readonly version: 1;
  readonly algorithm: "ECDSA-P256-SHA256";
  readonly signatureHex: string;
}

/** Generate a release key pair in an offline, BERSA-controlled environment. */
export async function generateBersaReleaseKeyPair(): Promise<CryptoKeyPair> {
  return globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  ) as Promise<CryptoKeyPair>;
}

/** Export only the public key for pinning in trusted compute configuration. */
export async function exportBersaReleasePublicKey(publicKey: CryptoKey): Promise<JsonWebKey> {
  if (publicKey.type !== "public" || publicKey.algorithm.name !== "ECDSA") {
    throw new Error("A public ECDSA key is required.");
  }
  return globalThis.crypto.subtle.exportKey("jwk", publicKey);
}

/** Import an offline PKCS#8 private key for release signing. */
export async function importBersaReleasePrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
  try {
    return await globalThis.crypto.subtle.importKey(
      "pkcs8",
      new Uint8Array(pkcs8),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  } catch {
    throw new Error("BERSA release private key could not be imported.");
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/.test(value)) throw new Error("Invalid BERSA release signature encoding.");
  return Uint8Array.from(value.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
}

/** Sign the exact published integrity-record bytes with an offline release key. */
export async function signBersaModelBundle(
  store: BersaArtifactStore,
  prefixValue: string,
  privateKey: CryptoKey,
): Promise<string> {
  if (privateKey.type !== "private" || privateKey.algorithm.name !== "ECDSA") {
    throw new Error("A private ECDSA key is required to sign a BERSA model bundle.");
  }
  const prefix = prefixValue.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.includes("..") || prefix.includes("\\\\")) {
    throw new Error("Invalid BERSA bundle prefix.");
  }
  const integrityKey = `${prefix}/bundle-integrity.json`;
  const integrityBytes = await store.get(integrityKey);
  if (!integrityBytes) throw new Error("Cannot sign a BERSA bundle without its integrity record.");
  const signature = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new Uint8Array(integrityBytes),
  );
  const record: BersaBundleSignature = {
    format: "BERSA-BUNDLE-SIGNATURE",
    version: 1,
    algorithm: "ECDSA-P256-SHA256",
    signatureHex: toHex(new Uint8Array(signature)),
  };
  const key = `${prefix}/bundle-signature.json`;
  await store.put(key, new TextEncoder().encode(JSON.stringify(record)), {
    "content-type": "application/json",
    "bersa-format": "bundle-signature-v1",
  });
  return key;
}

/** Verify a bundle against a public key trusted outside the artifact store. */
export async function verifyBersaModelBundleSignature(
  store: BersaArtifactStore,
  prefixValue: string,
  trustedPublicKey: JsonWebKey,
): Promise<void> {
  const prefix = prefixValue.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.includes("..") || prefix.includes("\\\\")) {
    throw new Error("Invalid BERSA bundle prefix.");
  }
  const [integrityBytes, signatureBytes] = await Promise.all([
    store.get(`${prefix}/bundle-integrity.json`),
    store.get(`${prefix}/bundle-signature.json`),
  ]);
  if (!integrityBytes || !signatureBytes) {
    throw new Error("Active BERSA bundle is missing its signed release record.");
  }
  let record: BersaBundleSignature;
  try {
    record = JSON.parse(new TextDecoder().decode(signatureBytes)) as BersaBundleSignature;
  } catch {
    throw new Error("BERSA bundle signature record is not valid JSON.");
  }
  if (record.format !== "BERSA-BUNDLE-SIGNATURE" || record.version !== 1
    || record.algorithm !== "ECDSA-P256-SHA256" || typeof record.signatureHex !== "string") {
    throw new Error("BERSA bundle signature record is invalid.");
  }
  let publicKey: CryptoKey;
  try {
    publicKey = await globalThis.crypto.subtle.importKey(
      "jwk",
      trustedPublicKey,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  } catch {
    throw new Error("Trusted BERSA release public key is invalid.");
  }
  const valid = await globalThis.crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    fromHex(record.signatureHex),
    new Uint8Array(integrityBytes),
  );
  if (!valid) throw new Error("BERSA model bundle release signature verification failed.");
}
