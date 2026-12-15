/**
 * Offline release signing and trusted keyring verification for BERSA bundles.
 * Private keys stay in BERSA's offline release environment; trust policy is
 * supplied by the compute deployment, never read from the artifact bucket.
 */
import type { BersaArtifactStore } from "./artifact-store";

export interface BersaBundleSignature {
  readonly format: "BERSA-BUNDLE-SIGNATURE";
  readonly version: 2;
  readonly algorithm: "ECDSA-P256-SHA256";
  readonly keyId: string;
  readonly signatureHex: string;
}

export interface BersaReleaseTrustPolicy {
  /** Public JWKs pinned in trusted compute configuration, keyed by stable key ID. */
  readonly keys: Readonly<Record<string, JsonWebKey>>;
  /** IDs explicitly disabled by BERSA security operations. */
  readonly revokedKeyIds: readonly string[];
  /** IDs currently accepted for model release verification. */
  readonly acceptedKeyIds: readonly string[];
}

export async function generateBersaReleaseKeyPair(): Promise<CryptoKeyPair> {
  return globalThis.crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  ) as Promise<CryptoKeyPair>;
}

export async function exportBersaReleasePublicKey(publicKey: CryptoKey): Promise<JsonWebKey> {
  if (publicKey.type !== "public" || publicKey.algorithm.name !== "ECDSA") {
    throw new Error("A public ECDSA key is required.");
  }
  return globalThis.crypto.subtle.exportKey("jwk", publicKey);
}

export async function importBersaReleasePrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
  try {
    return await globalThis.crypto.subtle.importKey(
      "pkcs8", new Uint8Array(pkcs8), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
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

function validateKeyId(keyId: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(keyId)) {
    throw new Error("BERSA release key ID must contain 3 to 64 safe characters.");
  }
}

function validatePrefix(value: string): string {
  const prefix = value.replace(/^\/+|\/+$/g, "");
  if (!prefix || prefix.includes("..") || prefix.includes("\\\\")) {
    throw new Error("Invalid BERSA bundle prefix.");
  }
  return prefix;
}

function signaturePayload(keyId: string, integrityBytes: Uint8Array): Uint8Array {
  const domain = new TextEncoder().encode(`BERSA-BUNDLE-RELEASE-V2\n${keyId}\n`);
  const payload = new Uint8Array(domain.length + integrityBytes.length);
  payload.set(domain);
  payload.set(integrityBytes, domain.length);
  return payload;
}

/** Sign the exact integrity bytes and key identity with an offline private key. */
export async function signBersaModelBundle(
  store: BersaArtifactStore,
  prefixValue: string,
  privateKey: CryptoKey,
  keyId: string,
): Promise<string> {
  if (privateKey.type !== "private" || privateKey.algorithm.name !== "ECDSA") {
    throw new Error("A private ECDSA key is required to sign a BERSA model bundle.");
  }
  validateKeyId(keyId);
  const prefix = validatePrefix(prefixValue);
  const integrityBytes = await store.get(`${prefix}/bundle-integrity.json`);
  if (!integrityBytes) throw new Error("Cannot sign a BERSA bundle without its integrity record.");
  const signature = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, privateKey, signaturePayload(keyId, integrityBytes),
  );
  const record: BersaBundleSignature = {
    format: "BERSA-BUNDLE-SIGNATURE",
    version: 2,
    algorithm: "ECDSA-P256-SHA256",
    keyId,
    signatureHex: toHex(new Uint8Array(signature)),
  };
  const key = `${prefix}/bundle-signature.json`;
  await store.put(key, new TextEncoder().encode(JSON.stringify(record)), {
    "content-type": "application/json",
    "bersa-format": "bundle-signature-v2",
  });
  return key;
}

/** Verify against a deployment-pinned keyring with explicit allow/revocation lists. */
export async function verifyBersaModelBundleSignature(
  store: BersaArtifactStore,
  prefixValue: string,
  trustPolicy: BersaReleaseTrustPolicy,
): Promise<void> {
  const prefix = validatePrefix(prefixValue);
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
  if (record.format !== "BERSA-BUNDLE-SIGNATURE" || record.version !== 2
    || record.algorithm !== "ECDSA-P256-SHA256" || typeof record.signatureHex !== "string"
    || typeof record.keyId !== "string") {
    throw new Error("BERSA bundle signature record is invalid or obsolete.");
  }
  validateKeyId(record.keyId);
  if (!Array.isArray(trustPolicy.acceptedKeyIds) || trustPolicy.acceptedKeyIds.length === 0
    || !Array.isArray(trustPolicy.revokedKeyIds)
    || !trustPolicy.keys || typeof trustPolicy.keys !== "object"
    || new Set(trustPolicy.acceptedKeyIds).size !== trustPolicy.acceptedKeyIds.length
    || new Set(trustPolicy.revokedKeyIds).size !== trustPolicy.revokedKeyIds.length) {
    throw new Error("BERSA release trust policy is invalid.");
  }
  if (trustPolicy.revokedKeyIds.includes(record.keyId)) {
    throw new Error(`BERSA release signing key is revoked: ${record.keyId}.`);
  }
  if (!trustPolicy.acceptedKeyIds.includes(record.keyId)) {
    throw new Error(`BERSA release signing key is not accepted: ${record.keyId}.`);
  }
  const trustedJwk = Object.prototype.hasOwnProperty.call(trustPolicy.keys, record.keyId)
    ? trustPolicy.keys[record.keyId] : undefined;
  if (!trustedJwk) throw new Error("BERSA release signing key is not present in the trusted keyring.");
  let publicKey: CryptoKey;
  try {
    publicKey = await globalThis.crypto.subtle.importKey(
      "jwk", trustedJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
    );
  } catch {
    throw new Error("Trusted BERSA release public key is invalid.");
  }
  const valid = await globalThis.crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    fromHex(record.signatureHex),
    signaturePayload(record.keyId, integrityBytes),
  );
  if (!valid) throw new Error("BERSA model bundle release signature verification failed.");
}
