import { describe, expect, it } from "vitest";
import { buildVocabulary, encodeLinguisticText, normalizeLinguisticToken, tokenizeLinguisticText } from "./linguistic-core";

describe("BERSA linguistic preprocessing core", () => {
  it("normalizes accents and apostrophe variants", () => {
    expect(normalizeLinguisticToken("ÉTAT D’AFRIQUE")).toBe("etat d'afrique");
  });

  it("tokenizes French words, numbers and punctuation with source offsets", () => {
    const tokens = tokenizeLinguisticText("L’État évolue en 2026.");
    expect(tokens.map((token) => token.kind)).toEqual(["word", "word", "word", "number", "punctuation"]);
    expect(tokens[3]).toMatchObject({ text: "2026", start: 17, end: 21 });
  });

  it("builds a deterministic frequency vocabulary with reserved identifiers", () => {
    const first = buildVocabulary(["savoir science savoir", "science"]);
    const second = buildVocabulary(["savoir science savoir", "science"]);
    expect(first).toEqual(second);
    expect(first.entries.slice(0, 4).map((entry) => entry.token)).toEqual(["<pad>", "<unk>", "<bos>", "<eos>"]);
    expect(first.entries[4]).toMatchObject({ token: "savoir", frequency: 2, id: 4 });
  });

  it("bounds vocabulary size and maps unseen words to unknown", () => {
    const vocabulary = buildVocabulary(["alpha beta gamma"], 5);
    expect(vocabulary.entries).toHaveLength(5);
    expect(encodeLinguisticText("alpha inconnu", vocabulary)).toEqual([4, 1]);
  });

  it("keeps punctuation out of model token ids", () => {
    const vocabulary = buildVocabulary(["Bonjour, monde !"]);
    expect(encodeLinguisticText("Bonjour, monde !", vocabulary)).toHaveLength(2);
  });
});
