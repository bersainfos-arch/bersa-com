import { describe, expect, it } from "vitest";
import { generateBersaTokens, streamBersaTokens } from "./generation";
import type { BersaModelConfig } from "./architecture";
import type { BersaModelWeights } from "./model";
import { matrix } from "./tensor";
import type { BersaTransformerBlockWeights } from "./transformer-block";

const config: BersaModelConfig = {
  name: "tiny-generation", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

function zeroBlock(): BersaTransformerBlockWeights {
  const zeros = (size: number) => new Float32Array(size);
  return {
    attentionNormScale: new Float32Array([1, 1]), attentionNormBias: zeros(2),
    queryWeights: matrix(2, 2), queryBias: zeros(2),
    keyWeights: matrix(2, 2), keyBias: zeros(2),
    valueWeights: matrix(2, 2), valueBias: zeros(2),
    attentionOutputWeights: matrix(2, 2), attentionOutputBias: zeros(2),
    feedForwardNormScale: new Float32Array([1, 1]), feedForwardNormBias: zeros(2),
    feedForwardUpWeights: matrix(2, 3), feedForwardUpBias: zeros(3),
    feedForwardDownWeights: matrix(3, 2), feedForwardDownBias: zeros(2),
  };
}

function weights(): BersaModelWeights {
  return {
    tokenEmbeddings: matrix(4, 2, new Float32Array([1, 0, 0, 1, 1, 1, -1, 0])),
    positionEmbeddings: matrix(4, 2),
    blocks: [zeroBlock()],
    finalNormScale: new Float32Array([1, 1]),
    finalNormBias: new Float32Array(2),
  };
}

describe("BERSA autoregressive generation", () => {
  it("generates the requested number of tokens using greedy decoding", () => {
    const result = generateBersaTokens([0], config, weights(), { maxNewTokens: 3 });
    expect(result.generatedTokenIds).toHaveLength(3);
    expect(result.allTokenIds).toHaveLength(4);
    expect(result.stopReason).toBe("length");
  });

  it("stops when the configured EOS token is generated", () => {
    const result = generateBersaTokens([0], config, weights(), {
      maxNewTokens: 4, eosTokenId: 0,
    });
    expect(result.generatedTokenIds).toEqual([0]);
    expect(result.stopReason).toBe("eos");
  });

  it("samples deterministically with a fixed seed and top-k", () => {
    const options = { maxNewTokens: 4, temperature: 0.8, topK: 2, seed: 42 };
    const first = generateBersaTokens([0], config, weights(), options);
    const second = generateBersaTokens([0], config, weights(), options);
    expect(first.generatedTokenIds).toEqual(second.generatedTokenIds);
  });

  it("continues generation beyond the context window by rebuilding a sliding cache", () => {
    const result = generateBersaTokens([0, 1, 2, 0], config, weights(), { maxNewTokens: 6 });
    expect(result.generatedTokenIds).toHaveLength(6);
    expect(result.allTokenIds).toHaveLength(10);
    expect(result.stopReason).toBe("length");
  });

  it("rejects prompts longer than the configured context", () => {
    expect(() => generateBersaTokens([0, 1, 2, 3, 0], config, weights(), { maxNewTokens: 1 }))
      .toThrow("Prompt exceeds");
  });


  it("emits each generated token progressively, including the EOS token", () => {
    const events: Array<{ token: number; generated: number[] }> = [];
    const result = generateBersaTokens([0], config, weights(), {
      maxNewTokens: 4,
      eosTokenId: 1,
      onToken: (tokenId, generatedTokenIds) => {
        events.push({ token: tokenId, generated: [...generatedTokenIds] });
      },
    });
    expect(events).toHaveLength(result.generatedTokenIds.length);
    expect(events.map((event) => event.token)).toEqual(result.generatedTokenIds);
    expect(events.at(-1)?.generated).toEqual(result.generatedTokenIds);
  });


  it("streams tokens asynchronously and yields between model steps", async () => {
    const events: number[] = [];
    let yields = 0;
    const stream = streamBersaTokens([0], config, weights(), {
      maxNewTokens: 3,
      eosTokenId: 3,
      yieldControl: async () => { yields += 1; },
    });
    for await (const event of stream) events.push(event.tokenId);
    expect(events).toHaveLength(3);
    expect(yields).toBe(2);
  });

  it("stops computing when the consumer cancels iteration", async () => {
    const stream = streamBersaTokens([0], config, weights(), {
      maxNewTokens: 3,
      eosTokenId: 0,
      yieldControl: async () => {},
    });
    const first = await stream.next();
    expect(first.done).toBe(false);
    await stream.return({ promptTokenIds: [0], generatedTokenIds: [], allTokenIds: [0], stopReason: "length" });
    expect((await stream.next()).done).toBe(true);
  });


  it("honors an already-aborted signal before running the model", async () => {
    const controller = new AbortController();
    controller.abort();
    const stream = streamBersaTokens([0], config, weights(), {
      maxNewTokens: 2, signal: controller.signal,
    });
    await expect(stream.next()).rejects.toMatchObject({ name: "AbortError" });
  });

  it("honors cancellation between generated tokens", async () => {
    const controller = new AbortController();
    const stream = streamBersaTokens([0], config, weights(), {
      maxNewTokens: 3,
      signal: controller.signal,
      yieldControl: async () => { controller.abort(); },
    });
    expect((await stream.next()).done).toBe(false);
    await expect(stream.next()).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects prompt token IDs outside the model vocabulary before inference", () => {
    expect(() => generateBersaTokens([0, 4], config, weights(), { maxNewTokens: 1 }))
      .toThrow("outside the BERSA model vocabulary");
    expect(() => generateBersaTokens([-1], config, weights(), { maxNewTokens: 1 }))
      .toThrow("outside the BERSA model vocabulary");
  });

  it("stops generation when model logits contain non-finite values", () => {
    const corrupted = weights();
    corrupted.tokenEmbeddings.data[0] = Number.NaN;
    expect(() => generateBersaTokens([0], config, corrupted, { maxNewTokens: 1 }))
      .toThrow("non-finite logits");
  });

  it("rejects prompt token IDs outside the model vocabulary before inference", () => {
    expect(() => generateBersaTokens([0, 4], config, weights(), { maxNewTokens: 1 }))
      .toThrow("outside the BERSA model vocabulary");
    expect(() => generateBersaTokens([-1], config, weights(), { maxNewTokens: 1 }))
      .toThrow("outside the BERSA model vocabulary");
  });

  it("stops generation when model logits contain non-finite values", () => {
    const corrupted = weights();
    corrupted.tokenEmbeddings.data[0] = Number.NaN;
    expect(() => generateBersaTokens([0], config, corrupted, { maxNewTokens: 1 }))
      .toThrow("non-finite logits");
  });


  it("never samples banned reserved tokens during greedy decoding", () => {
    const result = generateBersaTokens([0], config, weights(), {
      maxNewTokens: 1,
      eosTokenId: 3,
      bannedTokenIds: [0, 1, 2],
    });
    expect(result.generatedTokenIds).toEqual([3]);
    expect(result.stopReason).toBe("eos");
  });

  it("never samples banned reserved tokens during temperature sampling", () => {
    const result = generateBersaTokens([0], config, weights(), {
      maxNewTokens: 8,
      temperature: 0.8,
      topK: 4,
      eosTokenId: 3,
      bannedTokenIds: [0, 1, 2],
      seed: 42,
    });
    expect(result.generatedTokenIds.every((tokenId) => tokenId === 3)).toBe(true);
  });

  it("applies reserved-token filtering to streamed generation", async () => {
    const stream = streamBersaTokens([0], config, weights(), {
      maxNewTokens: 2,
      eosTokenId: 3,
      bannedTokenIds: [0, 1, 2],
      yieldControl: async () => undefined,
    });
    const first = await stream.next();
    if (first.done) throw new Error("Expected a streamed token event.");
    expect(first.value.tokenId).toBe(3);
    expect(first.value.generatedTokenIds).toEqual([3]);
  });

  it("rejects banned token IDs outside the vocabulary", () => {
    expect(() => generateBersaTokens([0], config, weights(), {
      maxNewTokens: 1, bannedTokenIds: [config.vocabularySize],
    })).toThrow("banned token ID is outside");
  });

  it("rejects an invalid top-k", () => {
    expect(() => generateBersaTokens([0], config, weights(), { maxNewTokens: 1, topK: 5 }))
      .toThrow("Top-k");
  });
});
