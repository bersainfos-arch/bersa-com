import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import {
  appendBersaReleaseAuditEvent,
  createBersaReleaseAuditGenesis,
  verifyBersaReleaseAuditTrail,
} from "./release-audit";
import { exportBersaReleasePublicKey, generateBersaReleaseKeyPair } from "./bundle-signature";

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
  const keys = await generateBersaReleaseKeyPair();
  const keyId = "bersa-audit-key";
  const trust = {
    keys: { [keyId]: await exportBersaReleasePublicKey(keys.publicKey) },
    acceptedKeyIds: [keyId],
    revokedKeyIds: [],
  };
  const checkpoint = createBersaReleaseAuditGenesis("BERSA-LM-110M");
  return { store, keys, keyId, trust, checkpoint };
}

describe("BERSA signed release audit trail", () => {
  it("appends and verifies a signed hash chain against an external checkpoint", async () => {
    const f = await fixture();
    const first = await appendBersaReleaseAuditEvent(f.store, {
      checkpoint: f.checkpoint, action: "version-validated", versionId: "version-001",
      keyId: f.keyId, privateKey: f.keys.privateKey, timestamp: "2026-12-15T10:00:00.000Z",
    });
    const second = await appendBersaReleaseAuditEvent(f.store, {
      checkpoint: first.checkpoint, action: "version-promoted", versionId: "version-001",
      keyId: f.keyId, privateKey: f.keys.privateKey, timestamp: "2026-12-15T10:01:00.000Z",
    });
    await expect(verifyBersaReleaseAuditTrail(f.store, second.checkpoint, f.trust))
      .resolves.toEqual({ verifiedEvents: 2, finalHash: second.checkpoint.eventHash });
  });

  it("rejects modified events and checkpoints that do not match the chain", async () => {
    const f = await fixture();
    const added = await appendBersaReleaseAuditEvent(f.store, {
      checkpoint: f.checkpoint, action: "version-promoted", versionId: "version-002",
      keyId: f.keyId, privateKey: f.keys.privateKey,
    });
    const eventKey = "model-audit/BERSA-LM-110M/events/000000000001.json";
    const bytes = await f.store.get(eventKey);
    if (!bytes) throw new Error("Audit fixture event missing.");
    const event = JSON.parse(new TextDecoder().decode(bytes));
    event.versionId = "version-evil";
    await f.store.put(eventKey, new TextEncoder().encode(JSON.stringify(event)));
    await expect(verifyBersaReleaseAuditTrail(f.store, added.checkpoint, f.trust))
      .rejects.toThrow("event hash is invalid");
    await expect(verifyBersaReleaseAuditTrail(f.store, {
      ...added.checkpoint, eventHash: "f".repeat(64),
    }, f.trust)).rejects.toThrow("does not match");
  });

  it("refuses append from a stale externally trusted checkpoint", async () => {
    const f = await fixture();
    await appendBersaReleaseAuditEvent(f.store, {
      checkpoint: f.checkpoint, action: "version-registered", versionId: "version-003",
      keyId: f.keyId, privateKey: f.keys.privateKey,
    });
    await expect(appendBersaReleaseAuditEvent(f.store, {
      checkpoint: f.checkpoint, action: "version-promoted", versionId: "version-003",
      keyId: f.keyId, privateKey: f.keys.privateKey,
    })).rejects.toThrow("differs from the externally trusted checkpoint");
  });

  it("rejects audit events signed by a revoked key", async () => {
    const f = await fixture();
    const added = await appendBersaReleaseAuditEvent(f.store, {
      checkpoint: f.checkpoint, action: "version-rollback", versionId: "version-004",
      keyId: f.keyId, privateKey: f.keys.privateKey,
    });
    await expect(verifyBersaReleaseAuditTrail(f.store, added.checkpoint, {
      ...f.trust, revokedKeyIds: [f.keyId],
    })).rejects.toThrow("signing key is revoked");
  });
});
