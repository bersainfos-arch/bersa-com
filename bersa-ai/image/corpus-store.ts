import {
  verifyBersaImageCorpusLedger,
  type BersaImageCorpusLedgerEvent,
} from "./corpus-ledger";

export interface BersaImageCorpusLedgerSnapshot {
  readonly version: number;
  readonly lastEventHash: string;
  readonly events: readonly BersaImageCorpusLedgerEvent[];
}

/**
 * Contract for a durable append-only ledger adapter.
 *
 * Implementations must commit the append atomically and compare the expected
 * last hash inside the same transaction. No update/delete operation is exposed.
 */
export interface BersaImageCorpusLedgerStore {
  read(): Promise<BersaImageCorpusLedgerSnapshot>;
  append(
    event: BersaImageCorpusLedgerEvent,
    expectedLastEventHash: string,
  ): Promise<BersaImageCorpusLedgerSnapshot>;
}

const GENESIS_HASH = "0".repeat(64);

function immutableSnapshot(
  version: number,
  events: readonly BersaImageCorpusLedgerEvent[],
): BersaImageCorpusLedgerSnapshot {
  const copied = events.map((event) => Object.freeze({ ...event }));
  return Object.freeze({
    version,
    lastEventHash: copied.at(-1)?.eventHash ?? GENESIS_HASH,
    events: Object.freeze(copied),
  });
}

/**
 * Reference implementation for tests and local logic only.
 * It is process-memory storage, not durable or shared across instances.
 */
export class InMemoryBersaImageCorpusLedgerStore
implements BersaImageCorpusLedgerStore {
  private events: readonly BersaImageCorpusLedgerEvent[] = Object.freeze([]);

  async read(): Promise<BersaImageCorpusLedgerSnapshot> {
    if (!verifyBersaImageCorpusLedger(this.events)) {
      throw new Error("BERSA Image corpus ledger integrity check failed.");
    }
    return immutableSnapshot(this.events.length, this.events);
  }

  async append(
    event: BersaImageCorpusLedgerEvent,
    expectedLastEventHash: string,
  ): Promise<BersaImageCorpusLedgerSnapshot> {
    if (!verifyBersaImageCorpusLedger(this.events)) {
      throw new Error("BERSA Image corpus ledger integrity check failed.");
    }
    const actualLastHash = this.events.at(-1)?.eventHash ?? GENESIS_HASH;
    if (expectedLastEventHash !== actualLastHash) {
      throw new Error("BERSA Image ledger write conflict: refresh the snapshot.");
    }
    const next = [...this.events, Object.freeze({ ...event })];
    if (!verifyBersaImageCorpusLedger(next)) {
      throw new Error("BERSA Image appended event is invalid or out of sequence.");
    }
    this.events = Object.freeze(next);
    return immutableSnapshot(this.events.length, this.events);
  }
}
