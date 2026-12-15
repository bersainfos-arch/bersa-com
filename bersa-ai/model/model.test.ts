import { describe, expect, it } from "vitest";
import {
  bersaForward, bersaNextTokenLogits, bersaStep, createBersaModelKVCache,
  selectGreedyToken, type BersaModelWeights,
} from "./model";
import { matrix } from "./tensor";
import type { BersaModelConfig } from "./architecture";
import type { BersaTransformerBlockWeights } from "./transformer-block";

function zeroBlock(hidden: number, feedForward: number): BersaTransformerBlockWeights {
  const zeros = (size: number) => new Float32Array(size);
  return {
    attentionNormScale: new Float32Array(hidden).fill(1),
    attentionNormBias: zeros(hidden),
    queryWeights: matrix(hidden, hidden), queryBias: zeros(hidden),
    keyWeights: matrix(hidden, hidden), keyBias: zeros(hidden),
    valueWeights: matrix(hidden, hidden), valueBias: zeros(hidden),
    attentionOutputWeights: matrix(hidden, hidden), attentionOutputBias: zeros(hidden),
    feedForwardNormScale: new Float32Array(hidden).fill(1),
    feedForwardNormBias: zeros(hidden),
    feedForwardUpWeights: matrix(hidden, feedForward), feedForwardUpBias: zeros(feedForward),
    feedForwardDownWeights: matrix(feedForward, hidden), feedForwardDownBias: zeros(hidden),
  };
}

const config: BersaModelConfig = {
  name: "test", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function smallWeights(): BersaModelWeights {
  return {
    tokenEmbeddings: matrix(4, 2, new Float32Array([1, 0, 0, 1, 1, 1, -1, 0])),
    positionEmbeddings: matrix(4, 2),
    blocks: [zeroBlock(2, 3)],
    finalNormScale: new Float32Array([1, 1]),
    finalNormBias: new Float32Array(2),
  };
}

describe("BERSA native language model forward pass", () => {
  it("runs token embedding, decoder, normalization and tied vocabulary projection", () => {
    const result = bersaForward([0, 1], config, smallWeights());
    expect(result.hiddenStates.rows).toBe(2);
    expect(result.logits.rows).toBe(2);
    expect(result.logits.columns).toBe(4);
    expect(result.nextTokenId).toBeGreaterThanOrEqual(0);
    expect(result.nextTokenId).toBeLessThan(4);
  });

  it("returns only final-position logits equal to the full forward pass", () => {
    const weights = smallWeights();
    const full = bersaForward([0, 1, 2], config, weights);
    const last = bersaNextTokenLogits([0, 1, 2], config, weights);
    expect(last.length).toBe(config.vocabularySize);
    expect(Array.from(last)).toEqual(
      Array.from(full.logits.data.slice(2 * config.vocabularySize, 3 * config.vocabularySize)),
    );
  });

  it("matches full-prefix logits at every position while reusing the KV cache", () => {
    const weights = smallWeights();
    const tokens = [0, 1, 2, 3];
    const cache = createBersaModelKVCache(config);
    for (let position = 0; position < tokens.length; position += 1) {
      const cached = bersaStep(tokens[position]!, position, config, weights, cache);
      const reference = bersaNextTokenLogits(tokens.slice(0, position + 1), config, weights);
      for (let token = 0; token < cached.length; token += 1) {
        expect(cached[token]).toBeCloseTo(reference[token]!, 5);
      }
    }
    expect(cache.length).toBe(tokens.length);
    expect(cache.layers[0]!.length).toBe(tokens.length);
  });

  it("rejects out-of-order KV cache positions", () => {
    const cache = createBersaModelKVCache(config);
    expect(() => bersaStep(0, 1, config, smallWeights(), cache)).toThrow("position is invalid");
  });


  it("rejects a cache whose layer lengths are out of sync before writing", () => {
    const weights = smallWeights();
    const cache = createBersaModelKVCache(config);
    cache.layers[0]!.length = 1;
    expect(() => bersaStep(0, 0, config, weights, cache)).toThrow("inconsistent or corrupted");
    expect(cache.length).toBe(0);
    expect(cache.layers[0]!.length).toBe(1);
  });

  it("rejects cache configuration with a hidden size not divisible by heads", () => {
    expect(() => createBersaModelKVCache({ ...config, attentionHeadCount: 3 }))
      .toThrow("hiddenSize must be divisible");
  });

  it("rejects token IDs outside the configured vocabulary", () => {
    expect(() => bersaForward([4], config, smallWeights())).toThrow("outside the vocabulary");
  });

  it("rejects sequences longer than the configured context", () => {
    expect(() => bersaForward([0, 1, 2, 3, 0], config, smallWeights())).toThrow("exceeds the configured context");
  });

  it("selects the highest-scoring token deterministically", () => {
    expect(selectGreedyToken(matrix(1, 3, new Float32Array([0.1, 0.9, 0.2])))).toBe(1);
  });
});
