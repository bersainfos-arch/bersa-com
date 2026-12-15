import { describe, expect, it } from "vitest";
import {
  appendBersaImageCorpusLedgerEvent,
  verifyBersaImageCorpusLedger,
} from "./corpus-ledger";
import {
  registerBersaImageCandidate,
  reviewBersaImageCandidate,
} from "./corpus-registry";
import type { BersaImageCorpusCandidate } from "./corpus-admission";

const candidate: BersaImageCorpusCandidate = {
  candidateId: "asset-ledger-01",
  sourceUri: "https://example.org/image",
  origin: "public-corpus",
  assetSha256: "c".repeat(64),
  caption: "Landscape",
  creator: "Creator",
  rightsHolder: "Holder",
  rightsBasis: "open-license",
  licenseOrPermissionId: "CC-BY-4.0",
  evidenceReference: "https://example.org/license",
  trainingScopeConfirmed: true,
  privacy: "public",
  explicitTrainingConsent: false,
  attributionRequired: true,
  attributionText: "Creator, CC BY 4.0",
};

describe("BERSA Image append-only corpus ledger", () => {
  it("creates and verifies a linked registration and review history", () => {
    const pending = registerBersaImageCandidate(candidate);
    const registered = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    const approved = reviewBersaImageCandidate(pending, "approved", {
      reviewerId: "reviewer-02",
      note: "Evidence reviewed.",
      reviewedAt: "2026-12-15T11:00:00.000Z",
    });
    const reviewed = appendBersaImageCorpusLedgerEvent([registered], {
      eventType: "candidate-reviewed",
      entry: approved,
      occurredAt: "2026-12-15T11:00:00.000Z",
    });
    expect(verifyBersaImageCorpusLedger([registered, reviewed])).toBe(true);
    expect(reviewed.previousHash).toBe(registered.eventHash);
    expect(reviewed.sequence).toBe(2);
  });

  it("detects modified events and broken chain links", () => {
    const pending = registerBersaImageCandidate(candidate);
    const first = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    expect(verifyBersaImageCorpusLedger([{ ...first, candidateId: "tampered" }])).toBe(false);
    expect(verifyBersaImageCorpusLedger([{ ...first, previousHash: "f".repeat(64) }])).toBe(false);
  });

  it("rejects malformed event objects without throwing", () => {
    expect(verifyBersaImageCorpusLedger([null as unknown as ReturnType<typeof appendBersaImageCorpusLedgerEvent>])).toBe(false);
    expect(verifyBersaImageCorpusLedger([{
      sequence: 1,
      eventType: "candidate-registered",
      candidateId: "candidate",
      reviewStatus: "approved",
      reviewerId: null,
      occurredAt: "2026-12-15T10:00:00.000Z",
      previousHash: "0".repeat(64),
      eventHash: "0".repeat(64),
    } as unknown as ReturnType<typeof appendBersaImageCorpusLedgerEvent>])).toBe(false);
    expect(verifyBersaImageCorpusLedger({} as unknown as ReturnType<typeof appendBersaImageCorpusLedgerEvent>[])).toBe(false);
  });

  it("refuses review events without a recorded reviewer decision", () => {
    const pending = registerBersaImageCandidate(candidate);
    expect(() => appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-reviewed",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    })).toThrow("Review events require a final decision and reviewer.");
  });

  it("refuses to append to a corrupted history", () => {
    const pending = registerBersaImageCandidate(candidate);
    const first = appendBersaImageCorpusLedgerEvent([], {
      eventType: "candidate-registered",
      entry: pending,
      occurredAt: "2026-12-15T10:00:00.000Z",
    });
    expect(() => appendBersaImageCorpusLedgerEvent(
      [{ ...first, eventHash: "f".repeat(64) }],
      { eventType: "candidate-registered", entry: pending, occurredAt: "2026-12-15T12:00:00.000Z" },
    )).toThrow("BERSA Image corpus ledger integrity check failed.");
  });
});
