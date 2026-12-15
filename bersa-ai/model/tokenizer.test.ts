import { describe, expect, it } from "vitest";
import { trainBersaTokenizer, trainBersaTokenizerFromSource, trainBersaTokenizerFromAsyncSource, type BersaTokenizerTrainingCheckpoint, type BersaTokenizerCheckpointAdapter } from "./tokenizer";

describe("BERSA deterministic BPE tokenizer", () => {
  it("round-trips French text, accents, punctuation and whitespace", () => {
    const tokenizer = trainBersaTokenizer([
      "Le savoir, c'est le pouvoir.",
      "Le savoir construit le pouvoir.",
      "L'intelligence artificielle aide la recherche scientifique.",
    ], 128);
    const source = "Le savoir, c'est le pouvoir.";
    expect(tokenizer.decode(tokenizer.encode(source))).toBe(source.normalize("NFC"));
  });

  it("adds BOS and EOS tokens when requested", () => {
    const tokenizer = trainBersaTokenizer(["BERSA apprend."], 64);
    const ids = tokenizer.encode("BERSA", true);
    expect(tokenizer.decode(ids)).toBe("BERSA");
    expect(ids.length).toBeGreaterThan(2);
  });

  it("is deterministic for the same corpus", () => {
    const corpus = ["bonjour bonjour", "science et savoir", "bonjour science"];
    const first = trainBersaTokenizer(corpus, 80);
    const second = trainBersaTokenizer(corpus, 80);
    expect(first.tokens).toEqual(second.tokens);
    expect(first.merges).toEqual(second.merges);
    expect(first.encode("bonjour science")).toEqual(second.encode("bonjour science"));
  });

  it("respects vocabulary limits and unknown symbols", () => {
    const tokenizer = trainBersaTokenizer(["abc abc abc"], 8);
    expect(tokenizer.tokens.length).toBeLessThanOrEqual(8);
    expect(tokenizer.encode("🧬")).toEqual([tokenizer.unknownTokenId]);
  });

  it("rejects invalid token IDs on decode", () => {
    const tokenizer = trainBersaTokenizer(["test"], 32);
    expect(() => tokenizer.decode([999])).toThrow("outside the BERSA tokenizer vocabulary");
  });
  it("trains from a re-readable source with identical deterministic merges", () => {
    const corpus = ["bonjour bonjour", "science et savoir", "bonjour science"];
    let passes = 0;
    const streamed = trainBersaTokenizerFromSource(() => {
      passes += 1;
      return (function* () { for (const text of corpus) yield text; })();
    }, 80);
    const inMemory = trainBersaTokenizer(corpus, 80);
    expect(streamed.tokens).toEqual(inMemory.tokens);
    expect(streamed.merges).toEqual(inMemory.merges);
    expect(streamed.encode("bonjour science")).toEqual(inMemory.encode("bonjour science"));
    expect(passes).toBeGreaterThan(1);
  });

  it("rejects a tokenizer pair-statistics memory overflow", () => {
    expect(() => trainBersaTokenizerFromSource(
      () => ["abcdefghijklmno abcdefghijklmno"],
      64,
      1,
    )).toThrow("pair statistics exceeded");
  });

});

describe("BERSA asynchronous streaming BPE tokenizer", () => {
  it("matches synchronous BPE while reading the corpus only once", async () => {
    const corpus = ["bonjour bonjour", "science et savoir", "bonjour science"];
    let passes = 0;
    const streamed = await trainBersaTokenizerFromAsyncSource(async function* () {
      passes += 1;
      for (const text of corpus) yield text;
    }, 80);
    const expected = trainBersaTokenizer(corpus, 80);
    expect(streamed.tokens).toEqual(expected.tokens);
    expect(streamed.merges).toEqual(expected.merges);
    expect(streamed.encode("bonjour science")).toEqual(expected.encode("bonjour science"));
    expect(passes).toBe(1);
  });

  it("rejects empty async sources and bounded-statistics overflow", async () => {
    await expect(trainBersaTokenizerFromAsyncSource(async function* () {}, 32))
      .rejects.toThrow("at least one text symbol");
    await expect(trainBersaTokenizerFromAsyncSource(
      async function* () { yield "abcdefghijklmno abcdefghijklmno"; },
      64,
      1,
    )).rejects.toThrow("pair statistics exceeded");
  });
});

describe("BERSA frequency-compressed tokenizer", () => {
  it("compresses repeated segments without changing deterministic BPE merges", async () => {
    const corpus = ["science science science", "savoir science", "science et savoir"];
    const compressed = await trainBersaTokenizerFromAsyncSource(async function* () {
      for (const text of corpus) yield text;
    }, 96, 250_000, 100);
    const expected = trainBersaTokenizer(corpus, 96);
    expect(compressed.tokens).toEqual(expected.tokens);
    expect(compressed.merges).toEqual(expected.merges);
    expect(compressed.encode("science et savoir")).toEqual(expected.encode("science et savoir"));
  });

  it("fails closed when the unique-segment memory ceiling is reached", async () => {
    await expect(trainBersaTokenizerFromAsyncSource(async function* () {
      yield "alpha beta gamma";
    }, 64, 250_000, 1)).rejects.toThrow("unique-segment statistics exceeded");
  });
});

describe("BERSA durable tokenizer resume", () => {
  it("saves merge progress and resumes against the same corpus", async () => {
    const corpus = ["science science science", "savoir science", "science et savoir"];
    let saved: BersaTokenizerTrainingCheckpoint | null = null;
    const adapter: BersaTokenizerCheckpointAdapter = {
      async load() { return saved; },
      async save(checkpoint) { saved = checkpoint; },
    };
    const first = await trainBersaTokenizerFromAsyncSource(async function* () {
      for (const text of corpus) yield text;
    }, 96, 250_000, 100, adapter);
    expect(saved).not.toBeNull();
    const resumed = await trainBersaTokenizerFromAsyncSource(async function* () {
      for (const text of corpus) yield text;
    }, 96, 250_000, 100, adapter);
    expect(resumed.tokens).toEqual(first.tokens);
    expect(resumed.merges).toEqual(first.merges);
  });


  it("reuses durable segment statistics without rereading the corpus", async () => {
    const corpus = ["science science science", "savoir science", "science et savoir"];
    const fingerprint = "0123456789abcdef";
    let saved: BersaTokenizerTrainingCheckpoint | null = null;
    let statistics: Array<{ segment: string; frequency: number }> | null = null;
    const adapter: BersaTokenizerCheckpointAdapter = {
      async load() { return saved; },
      async save(checkpoint) { saved = checkpoint; },
      async loadStatistics(value) { return value === fingerprint ? statistics : null; },
      async saveStatistics(value, entries) { if (value === fingerprint) statistics = [...entries]; },
    };
    const original = await trainBersaTokenizerFromAsyncSource(async function* () {
      for (const text of corpus) yield text;
    }, 96, 250_000, 100, adapter, fingerprint);
    expect(statistics).not.toBeNull();
    const resumed = await trainBersaTokenizerFromAsyncSource(async function* () {
      throw new Error("The corpus should not be reread when statistics are cached.");
    }, 96, 250_000, 100, adapter, fingerprint);
    expect(resumed.tokens).toEqual(original.tokens);
    expect(resumed.merges).toEqual(original.merges);
  });
  it("rejects a saved tokenizer checkpoint for a different corpus", async () => {
    let saved: BersaTokenizerTrainingCheckpoint | null = null;
    const adapter: BersaTokenizerCheckpointAdapter = {
      async load() { return saved; },
      async save(checkpoint) { saved = checkpoint; },
    };
    await trainBersaTokenizerFromAsyncSource(async function* () { yield "science science"; }, 64, 250_000, 100, adapter);
    await expect(trainBersaTokenizerFromAsyncSource(async function* () {
      yield "different corpus content";
    }, 64, 250_000, 100, adapter)).rejects.toThrow("does not match the current approved training corpus");
  });
});
