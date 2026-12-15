import { describe, expect, it } from "vitest";
import { GradientTape } from "./autograd";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import type { DifferentiableTransformerBlockWeights } from "./autograd-transformer-block";
import type { BersaTrainingExample } from "./dataset";
import { matrix } from "./tensor";
import { evaluateBersaExamplesByGroup } from "./trainer";

const config: BersaModelConfig = {
  name: "tiny-group-evaluation-test", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function makeWeights(tape: GradientTape): DifferentiableBersaModelWeights {
  const variable = (rows: number, columns: number, values?: number[]) =>
    tape.variable(matrix(rows, columns, values ? new Float32Array(values) : new Float32Array(rows * columns)));
  const zero = (rows: number, columns: number) => variable(rows, columns);
  const one = (rows: number, columns: number) => variable(rows, columns, new Array(rows * columns).fill(1));
  const block: DifferentiableTransformerBlockWeights = {
    attentionNormScale: one(1, 2), attentionNormBias: zero(1, 2),
    queryWeights: zero(2, 2), queryBias: zero(1, 2),
    keyWeights: zero(2, 2), keyBias: zero(1, 2),
    valueWeights: zero(2, 2), valueBias: zero(1, 2),
    attentionOutputWeights: zero(2, 2), attentionOutputBias: zero(1, 2),
    feedForwardNormScale: one(1, 2), feedForwardNormBias: zero(1, 2),
    feedForwardUpWeights: zero(2, 3), feedForwardUpBias: zero(1, 3),
    feedForwardDownWeights: zero(3, 2), feedForwardDownBias: zero(1, 2),
  };
  return {
    tokenEmbeddings: variable(4, 2, [1, 0, 0, 1, 1, 1, -1, 0]),
    positionEmbeddings: zero(4, 2), blocks: [block],
    finalNormScale: one(1, 2), finalNormBias: zero(1, 2),
  };
}

const examples: BersaTrainingExample[] = [
  { recordId: "a", language: "fr", dossierId: "education", inputTokenIds: [0, 1], targetTokenIds: [1, 2] },
  { recordId: "b", language: "en", dossierId: "science", inputTokenIds: [1, 2], targetTokenIds: [2, 3] },
  { recordId: "c", language: "fr", dossierId: "science", inputTokenIds: [2, 3], targetTokenIds: [3, 0] },
];

describe("BERSA grouped evaluation", () => {
  it("reports separate metrics for each language", () => {
    const result = evaluateBersaExamplesByGroup(examples, "language", config, makeWeights(new GradientTape()));
    expect(result.map((group) => group.groupId)).toEqual(["en", "fr"]);
    expect(result.find((group) => group.groupId === "fr")?.examplesEvaluated).toBe(2);
  });

  it("reports separate metrics for each dossier", () => {
    const result = evaluateBersaExamplesByGroup(examples, "dossier", config, makeWeights(new GradientTape()));
    expect(result.map((group) => group.groupId)).toEqual(["education", "science"]);
    expect(result.find((group) => group.groupId === "science")?.examplesEvaluated).toBe(2);
  });

  it("returns no groups for an empty evaluation set", () => {
    expect(evaluateBersaExamplesByGroup([], "language", config, makeWeights(new GradientTape()))).toEqual([]);
  });
});
