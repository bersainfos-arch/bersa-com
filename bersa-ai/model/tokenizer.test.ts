import { describe, expect, it } from "vitest";
import { trainBersaTokenizer } from "./tokenizer";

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
});
