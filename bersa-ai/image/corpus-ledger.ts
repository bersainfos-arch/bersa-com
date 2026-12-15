import { createHash } from "node:crypto";
import type { BersaImageCorpusRegistryEntry } from "./corpus-registry";

export interface BersaImageCorpusLedgerEvent {
  readonly sequence: number;
  readonly eventType: "candidate-registered" | "candidate-reviewed";
  readonly candidateId: string;
  readonly reviewStatus: BersaImageCorpusRegistryEntry["reviewStatus"];
  readonly reviewerId: string | null;
  readonly occurredAt: string;
  readonly previousHash: string;
  readonly eventHash: string;
}

export interface BersaImageCorpusLedgerInput {
  readonly eventType: BersaImageCorpusLedgerEvent["eventType"];
  readonly entry: BersaImageCorpusRegistryEntry;
  readonly occurredAt: string;
}

const GENESIS_HASH = "0".repeat(64);

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function canonicalEvent(
  event: Omit<BersaImageCorpusLedgerEvent, "eventHash">,
): string {
  return JSON.stringify({
    sequence: event.sequence,
    eventType: event.eventType,
    candidateId: event.candidateId,
    reviewStatus: event.reviewStatus,
    reviewerId: event.reviewerId,
    occurredAt: event.occurredAt,
    previousHash: event.previousHash,
  });
}

/** Creates a hash-chained, append-only event suitable for durable storage. */
export function appendBersaImageCorpusLedgerEvent(
  existing: readonly BersaImageCorpusLedgerEvent[],
  input: BersaImageCorpusLedgerInput,
): BersaImageCorpusLedgerEvent {
  if (!verifyBersaImageCorpusLedger(existing)) {
    throw new Error("BERSA Image corpus ledger integrity check failed.");
  }
  if (!input.entry.candidate.candidateId.trim()) {
    throw new Error("Ledger event requires a candidate identifier.");
  }
  const occurredAt = new Date(input.occurredAt);
  if (!Number.isFinite(occurredAt.getTime())) {
    throw new Error("Ledger event requires a valid timestamp.");
  }
  if (input.eventType === "candidate-registered"
    && input.entry.reviewStatus !== "pending") {
    throw new Error("Registration events must record a pending candidate.");
  }
  if (input.eventType === "candidate-reviewed"
    && (input.entry.reviewStatus === "pending" || !input.entry.reviewerId?.trim())) {
    throw new Error("Review events require a final decision and reviewer.");
  }

  const unsigned = {
    sequence: existing.length + 1,
    eventType: input.eventType,
    candidateId: input.entry.candidate.candidateId,
    reviewStatus: input.entry.reviewStatus,
    reviewerId: input.entry.reviewerId ?? null,
    occurredAt: occurredAt.toISOString(),
    previousHash: existing.at(-1)?.eventHash ?? GENESIS_HASH,
  };
  return Object.freeze({ ...unsigned, eventHash: sha256(canonicalEvent(unsigned)) });
}

/** Verifies ordering, linkage and event hashes before a ledger is trusted. */
export function verifyBersaImageCorpusLedger(
  events: readonly BersaImageCorpusLedgerEvent[],
): boolean {
  let previousHash = GENESIS_HASH;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event) return false;
    if (event.sequence !== index + 1 || event.previousHash !== previousHash) return false;
    if (!Number.isFinite(new Date(event.occurredAt).getTime())) return false;
    if (!/^[a-f0-9]{64}$/.test(event.eventHash)) return false;
    const { eventHash: _eventHash, ...unsigned } = event;
    if (sha256(canonicalEvent(unsigned)) !== event.eventHash) return false;
    previousHash = event.eventHash;
  }
  return true;
}
