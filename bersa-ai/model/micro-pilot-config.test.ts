import { describe, expect, it } from "vitest";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, parseBersaMicroPilotConfig } from "./micro-pilot-config";

const valid = {
  corpusId: "bersa-general-20261216",
  versionId: "micro-pilot-v1",
  epochs: 1,
  maximumTokenizerArtifactBytes: 8 * 1024 * 1024,
};

describe("parseBersaMicroPilotConfig", () => {
  it("requires at least one thousand real training examples per dossier", () => {
    expect(BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER).toBe(1_000);
  });

  it("accepts the complete-corpus pilot configuration", () => {
    expect(parseBersaMicroPilotConfig(valid)).toEqual(valid);
  });

  it("rejects excessive epochs and tokenizer sizes", () => {
    expect(() => parseBersaMicroPilotConfig({ ...valid, epochs: 4 })).toThrow(/BERSA_TRAINING_EPOCHS/);
    expect(() => parseBersaMicroPilotConfig({
      ...valid, maximumTokenizerArtifactBytes: 16 * 1024 * 1024 + 1,
    })).toThrow(/BERSA_TRAINING_MAX_TOKENIZER_BYTES/);
  });

  it("rejects unsafe corpus and version identifiers", () => {
    expect(() => parseBersaMicroPilotConfig({ ...valid, corpusId: "../outside" }))
      .toThrow(/BERSA_TRAINING_CORPUS_ID/);
    expect(() => parseBersaMicroPilotConfig({ ...valid, versionId: "x" }))
      .toThrow(/BERSA_TRAINING_VERSION_ID/);
  });

  it("rejects zero, fractions, strings and non-finite numeric inputs", () => {
    for (const value of [0, 1.5, "2", Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => parseBersaMicroPilotConfig({ ...valid, epochs: value })).toThrow();
    }
  });
});
