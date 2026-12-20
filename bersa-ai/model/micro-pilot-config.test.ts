import { describe, expect, it } from "vitest";
import { BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER, parseBersaMicroPilotConfig } from "./micro-pilot-config";

const valid = {
  corpusId: "bersa-general-20261216",
  versionId: "micro-pilot-v1",
  epochs: 1,
  maximumTrainingExamplesPerEpoch: 128,
  maximumTokenizerArtifactBytes: 8 * 1024 * 1024,
};

describe("parseBersaMicroPilotConfig", () => {
  it("keeps the one-document pilot gate at one real example per dossier", () => {
    expect(BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER).toBe(1);
  });

  it("accepts the bounded default pilot configuration", () => {
    expect(parseBersaMicroPilotConfig(valid)).toEqual(valid);
  });

  it("rejects excessive epochs, examples and tokenizer sizes", () => {
    expect(() => parseBersaMicroPilotConfig({ ...valid, epochs: 4 })).toThrow(/BERSA_TRAINING_EPOCHS/);
    expect(() => parseBersaMicroPilotConfig({ ...valid, maximumTrainingExamplesPerEpoch: 513 }))
      .toThrow(/BERSA_TRAINING_MAX_EXAMPLES/);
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
