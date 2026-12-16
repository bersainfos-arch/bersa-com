import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";
import { sampleBalancedBersaExamplesFromAsyncStream } from "./streaming-durable-training";

const config: BersaModelConfig = {
  name: "balanced-sampling-test", architecture: "decoder-only-transformer",
  vocabularySize: 16, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 8, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function example(id: string, dossierId: string, language: string): BersaTrainingExample {
  return {
    recordId: id, dossierId, language,
    inputTokenIds: [1, 2], targetTokenIds: [2, 3],
  };
}

function source(items: readonly BersaTrainingExample[]) {
  return async function* () {
    for (const item of items) yield item;
  };
}

describe("BERSA stratified streaming sampler", () => {
  it("allocates the bounded epoch cap across dossier/language groups", async () => {
    const items = [
      ...Array.from({ length: 8 }, (_, index) => example("science-fr-" + index, "science", "fr")),
      ...Array.from({ length: 2 }, (_, index) => example("general-ln-" + index, "general", "ln")),
    ];
    const sampled = await sampleBalancedBersaExamplesFromAsyncStream(source(items), 4, 17, config);
    expect(sampled.seen).toBe(10);
    expect(sampled.examples).toHaveLength(4);
    expect(sampled.examples.filter((item) => item.dossierId === "science")).toHaveLength(2);
    expect(sampled.examples.filter((item) => item.dossierId === "general")).toHaveLength(2);
  });

  it("does not starve a small language group when another group is much larger", async () => {
    const items = [
      ...Array.from({ length: 12 }, (_, index) => example("science-fr-" + index, "science", "fr")),
      example("science-ln-only", "science", "ln"),
    ];
    const sampled = await sampleBalancedBersaExamplesFromAsyncStream(source(items), 5, 9, config);
    expect(sampled.examples.filter((item) => item.language === "ln")).toHaveLength(1);
    expect(sampled.examples.filter((item) => item.language === "fr")).toHaveLength(4);
  });

  it("refuses a cap too small to represent every observed group", async () => {
    const items = [
      example("general-fr", "general", "fr"),
      example("general-ln", "general", "ln"),
      example("science-fr", "science", "fr"),
    ];
    await expect(sampleBalancedBersaExamplesFromAsyncStream(source(items), 2, 1, config))
      .rejects.toThrow("smaller than the number of dossier/language groups");
  });

  it("rejects invalid token IDs and malformed language metadata", async () => {
    await expect(sampleBalancedBersaExamplesFromAsyncStream(source([
      { ...example("bad-token", "general", "fr"), inputTokenIds: [1, 16] },
    ]), 1, 1, config)).rejects.toThrow("outside the BERSA vocabulary");
    await expect(sampleBalancedBersaExamplesFromAsyncStream(source([
      { ...example("bad-language", "general", "French") },
    ]), 1, 1, config)).rejects.toThrow("incompatible with the BERSA model context or metadata");
  });

  it("is deterministic for the same stream and seed", async () => {
    const items = [
      ...Array.from({ length: 7 }, (_, index) => example("science-fr-" + index, "science", "fr")),
      ...Array.from({ length: 4 }, (_, index) => example("general-ln-" + index, "general", "ln")),
    ];
    const first = await sampleBalancedBersaExamplesFromAsyncStream(source(items), 6, 123, config);
    const second = await sampleBalancedBersaExamplesFromAsyncStream(source(items), 6, 123, config);
    expect(first.examples.map((item) => item.recordId)).toEqual(second.examples.map((item) => item.recordId));
  });

  it("detects a non-repeatable source that changes between passes", async () => {
    let pass = 0;
    const changing = async function* () {
      pass += 1;
      yield example("same-id", "general", pass === 1 ? "fr" : "ln");
    };
    await expect(sampleBalancedBersaExamplesFromAsyncStream(changing, 1, 2, config))
      .rejects.toThrow("changed between balanced sampling passes");
  });
});
