import { describe, expect, it } from "vitest";
import { appendBersaImageCorpusLedgerEvent } from "./corpus-ledger";
import { InMemoryBersaImageCorpusLedgerStore } from "./corpus-store";
import { registerBersaImageCandidate } from "./corpus-registry";
import type { BersaImageCorpusCandidate } from "./corpus-admission";

const candidate: BersaImageCorpusCandidate = {
  candidateId: "store-image-01",
  sourceUri: "https://example.org/image",
  origin: "public-corpus",
  assetSha256: "a".repeat(64),
  caption: "Public landscape",
  creator: "Creator",
  rightsHolder: "Rights holder",
  rightsBasis: "open-license",
  licenseOrPermissionId: "CC-BY-4.0",
  evidenceReference: "https://example.org/license",
  trainingScopeConfirmed: true,
  privacy: "public",
  explicitTrainingConsent: false,
  attributionRequired: true,
  attributionText: "Creator, CC BY 4.0",
};

describe("BERSA Image corpus ledger store contract", () => {
  it("appends atomically and returns immutable, versioned snapshots", async () => {
    const store = new InMemoryBersaImageCorpusLedgerStore();
    const pending = registerBersaImageCandidate(candidate);
    const event = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    const snapshot = await store.append(event, "0".repeat(64));
    expect(snapshot.version).toBe(1);
    expect(snapshot.events).toHaveLength(1);
    expect(snapshot.lastEventHash).toBe(event.eventHash);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.events)).toBe(true);
    expect(Object.isFrozen(snapshot.events[0])).toBe(true);
  });

  it("rejects stale writers rather than overwriting newer history", async () => {
    const store = new InMemoryBersaImageCorpusLedgerStore();
    const pending = registerBersaImageCandidate(candidate);
    const event = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    await store.append(event, "0".repeat(64));
    await expect(store.append(event, "0".repeat(64)))
      .rejects.toThrow("write conflict");
    expect((await store.read()).version).toBe(1);
  });

  it("rejects invalid event chains and does not mutate stored history", async () => {
    const store = new InMemoryBersaImageCorpusLedgerStore();
    const pending = registerBersaImageCandidate(candidate);
    const event = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    await expect(store.append({ ...event, candidateId: "forged" }, "0".repeat(64)))
      .rejects.toThrow("invalid or out of sequence");
    expect((await store.read()).version).toBe(0);
  });
});
