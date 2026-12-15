import { describe, expect, it } from "vitest";
import { trainBersaTokenizer } from "./tokenizer";
import { decodeBersaTokenizer, encodeBersaTokenizer } from "./tokenizer-checkpoint";

describe("BERSA tokenizer artifacts", () => {
  it("restores identical token IDs, merges and multilingual text behavior", () => {
    const original = trainBersaTokenizer([
      "Le savoir, c'est le pouvoir.",
      "La recherche scientifique construit le savoir.",
      "L'intelligence artificielle aide la recherche.",
    ], 128);
    const restored = decodeBersaTokenizer(encodeBersaTokenizer(original));
    const source = "Le savoir, c'est le pouvoir.";
    expect(restored.tokens).toEqual(original.tokens);
    expect(restored.merges).toEqual(original.merges);
    expect(restored.encode(source)).toEqual(original.encode(source));
    expect(restored.decode(restored.encode(source))).toBe(source);
  });

  it("rejects malformed merge tables", () => {
    const original = trainBersaTokenizer(["abc abc"], 32);
    const bytes = encodeBersaTokenizer(original);
    const snapshot = JSON.parse(new TextDecoder().decode(bytes));
    snapshot.merges[0].result = "invalid";
    const corrupted = new TextEncoder().encode(JSON.stringify(snapshot));
    expect(() => decodeBersaTokenizer(corrupted)).toThrow("merge table");
  });
});
