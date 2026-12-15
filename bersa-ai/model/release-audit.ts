/**
 * Signed, hash-chained BERSA release audit trail.
 *
 * The current checkpoint MUST be pinned outside the artifact store (for
 * example in protected BERSA deployment configuration). R2 is not immutable.
 */
import { computeBersaSha256, type BersaArtifactStore } from "./artifact-store";
import type { BersaReleaseTrustPolicy } from "./bundle-signature";

export type BersaReleaseAuditAction =
  | "version-registered"
  | "version-validated"
  | "version-promoted"
  | "version-rollback"
  | "version-revoked";

export interface BersaReleaseAuditCheckpoint {
  readonly format: "BERSA-RELEASE-AUDIT-CHECKPOINT";
  readonly version: 1;
  readonly modelName: string;
  readonly sequence: number;
  readonly eventHash: string;
}

export interface BersaReleaseAuditEvent {
  readonly format: "BERSA-RELEASE-AUDIT-EVENT";
  readonly version: 1;
  readonly modelName: string;
  readonly sequence: number;
  readonly action: BersaReleaseAuditAction;
  readonly versionId: string;
  readonly timestamp: string;
  readonly previousHash: string;
  readonly eventHash: string;
  readonly keyId: string;
  readonly signatureHex: string;
}

const GENESIS_HASH = "0".repeat(64);
const ACTIONS: readonly BersaReleaseAuditAction[] = [
  "version-registered", "version-validated", "version-promoted",
  "version-rollback", "version-revoked",
];

function validateName(value: string, label: string): void {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(value)) {
    throw new Error(`Invalid BERSA audit ${label}.`);
  }
}

function eventKey(modelName: string, sequence: number): string {
  return `model-audit/${encodeURIComponent(modelName)}/events/${String(sequence).padStart(12, "0")}.json`;
}

function headKey(modelName: string): string {
  return `model-audit/${encodeURIComponent(modelName)}/head.json`;
}

function canonicalEvent(event: Omit<BersaReleaseAuditEvent, "eventHash" | "signatureHex">): Uint8Array {
  const value = [
    "BERSA-RELEASE-AUDIT-V1",
    event.modelName,
    String(event.sequence),
    event.action,
    event.versionId,
    event.timestamp,
    event.previousHash,
    event.keyId,
  ].join("\n");
  return new TextEncoder().encode(value);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function unhex(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/.test(value)) throw new Error("Malformed BERSA audit signature.");
  return Uint8Array.from(value.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
}

function parseJson<T>(bytes: Uint8Array, label: string): T {
  try { return JSON.parse(new TextDecoder().decode(bytes)) as T; }
  catch { throw new Error(`BERSA audit ${label} is invalid JSON.`); }
}

function validateCheckpoint(checkpoint: BersaReleaseAuditCheckpoint, modelName: string): void {
  if (!checkpoint || checkpoint.format !== "BERSA-RELEASE-AUDIT-CHECKPOINT"
    || checkpoint.version !== 1 || checkpoint.modelName !== modelName
    || !Number.isSafeInteger(checkpoint.sequence) || checkpoint.sequence < 0
    || typeof checkpoint.eventHash !== "string" || !/^[a-f0-9]{64}$/.test(checkpoint.eventHash)
    || (checkpoint.sequence === 0 && checkpoint.eventHash !== GENESIS_HASH)) {
    throw new Error("Trusted BERSA audit checkpoint is invalid.");
  }
}

async function assertHeadMatchesCheckpoint(
  store: BersaArtifactStore,
  checkpoint: BersaReleaseAuditCheckpoint,
): Promise<void> {
  const bytes = await store.get(headKey(checkpoint.modelName));
  if (checkpoint.sequence === 0 && !bytes) return;
  if (!bytes) throw new Error("BERSA audit head is missing; refusing to append.");
  const head = parseJson<BersaReleaseAuditCheckpoint>(bytes, "head");
  validateCheckpoint(head, checkpoint.modelName);
  if (head.sequence !== checkpoint.sequence || head.eventHash !== checkpoint.eventHash) {
    throw new Error("BERSA audit head differs from the externally trusted checkpoint; append refused.");
  }
}

async function verifyEventSignature(
  event: BersaReleaseAuditEvent,
  trust: BersaReleaseTrustPolicy,
): Promise<void> {
  if (trust.revokedKeyIds.includes(event.keyId)) throw new Error("BERSA audit signing key is revoked.");
  if (!trust.acceptedKeyIds.includes(event.keyId)) throw new Error("BERSA audit signing key is not accepted.");
  const jwk = Object.prototype.hasOwnProperty.call(trust.keys, event.keyId) ? trust.keys[event.keyId] : undefined;
  if (!jwk) throw new Error("BERSA audit signing key is not trusted.");
  const publicKey = await globalThis.crypto.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
  );
  const unsigned = {
    format: event.format,
    version: event.version,
    modelName: event.modelName,
    sequence: event.sequence,
    action: event.action,
    versionId: event.versionId,
    timestamp: event.timestamp,
    previousHash: event.previousHash,
    keyId: event.keyId,
  };
  const digest = await computeBersaSha256(canonicalEvent(unsigned));
  if (digest !== event.eventHash) throw new Error("BERSA audit event hash is invalid.");
  const valid = await globalThis.crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, publicKey, unhex(event.signatureHex),
    new TextEncoder().encode(event.eventHash),
  );
  if (!valid) throw new Error("BERSA audit event signature verification failed.");
}

/** Append one signed event. Persist the returned checkpoint outside the artifact store. */
export async function appendBersaReleaseAuditEvent(
  store: BersaArtifactStore,
  input: {
    checkpoint: BersaReleaseAuditCheckpoint;
    action: BersaReleaseAuditAction;
    versionId: string;
    keyId: string;
    privateKey: CryptoKey;
    timestamp?: string;
  },
): Promise<{ event: BersaReleaseAuditEvent; checkpoint: BersaReleaseAuditCheckpoint }> {
  const { checkpoint } = input;
  validateName(checkpoint.modelName, "model name");
  validateCheckpoint(checkpoint, checkpoint.modelName);
  validateName(input.versionId, "version ID");
  validateName(input.keyId, "key ID");
  if (!ACTIONS.includes(input.action)) throw new Error("Unsupported BERSA audit action.");
  if (input.privateKey.type !== "private" || input.privateKey.algorithm.name !== "ECDSA") {
    throw new Error("A private ECDSA key is required for BERSA audit events.");
  }
  const timestamp = input.timestamp ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(timestamp))) throw new Error("Invalid BERSA audit timestamp.");
  await assertHeadMatchesCheckpoint(store, checkpoint);

  const unsigned = {
    format: "BERSA-RELEASE-AUDIT-EVENT" as const,
    version: 1 as const,
    modelName: checkpoint.modelName,
    sequence: checkpoint.sequence + 1,
    action: input.action,
    versionId: input.versionId,
    timestamp,
    previousHash: checkpoint.eventHash,
    keyId: input.keyId,
  };
  const eventHash = await computeBersaSha256(canonicalEvent(unsigned));
  const signature = await globalThis.crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, input.privateKey,
    new TextEncoder().encode(eventHash),
  );
  const event: BersaReleaseAuditEvent = {
    ...unsigned, eventHash, signatureHex: hex(new Uint8Array(signature)),
  };
  const nextCheckpoint: BersaReleaseAuditCheckpoint = {
    format: "BERSA-RELEASE-AUDIT-CHECKPOINT",
    version: 1,
    modelName: checkpoint.modelName,
    sequence: event.sequence,
    eventHash,
  };
  await store.put(eventKey(checkpoint.modelName, event.sequence),
    new TextEncoder().encode(JSON.stringify(event)), {
      "content-type": "application/json", "bersa-format": "release-audit-event-v1",
    });
  await store.put(headKey(checkpoint.modelName),
    new TextEncoder().encode(JSON.stringify(nextCheckpoint)), {
      "content-type": "application/json", "bersa-format": "release-audit-head-v1",
    });
  return { event, checkpoint: nextCheckpoint };
}

/** Verify every event from genesis through an externally pinned checkpoint. */
export async function verifyBersaReleaseAuditTrail(
  store: BersaArtifactStore,
  checkpoint: BersaReleaseAuditCheckpoint,
  trust: BersaReleaseTrustPolicy,
): Promise<{ verifiedEvents: number; finalHash: string }> {
  validateName(checkpoint.modelName, "model name");
  validateCheckpoint(checkpoint, checkpoint.modelName);
  let previousHash = GENESIS_HASH;
  for (let sequence = 1; sequence <= checkpoint.sequence; sequence += 1) {
    const bytes = await store.get(eventKey(checkpoint.modelName, sequence));
    if (!bytes) throw new Error(`BERSA audit event ${sequence} is missing.`);
    const event = parseJson<BersaReleaseAuditEvent>(bytes, "event");
    if (event.format !== "BERSA-RELEASE-AUDIT-EVENT" || event.version !== 1
      || event.modelName !== checkpoint.modelName || event.sequence !== sequence
      || !ACTIONS.includes(event.action) || typeof event.versionId !== "string"
      || !Number.isFinite(Date.parse(event.timestamp)) || event.previousHash !== previousHash
      || typeof event.eventHash !== "string" || !/^[a-f0-9]{64}$/.test(event.eventHash)
      || typeof event.signatureHex !== "string") {
      throw new Error(`BERSA audit event ${sequence} is malformed or chain continuity failed.`);
    }
    await verifyEventSignature(event, trust);
    previousHash = event.eventHash;
  }
  if (previousHash !== checkpoint.eventHash) {
    throw new Error("BERSA audit trail does not match the externally trusted checkpoint.");
  }
  return { verifiedEvents: checkpoint.sequence, finalHash: previousHash };
}

/** Empty checkpoint to be pinned in trusted BERSA configuration before first event. */
export function createBersaReleaseAuditGenesis(modelName: string): BersaReleaseAuditCheckpoint {
  validateName(modelName, "model name");
  return {
    format: "BERSA-RELEASE-AUDIT-CHECKPOINT",
    version: 1,
    modelName,
    sequence: 0,
    eventHash: GENESIS_HASH,
  };
}
