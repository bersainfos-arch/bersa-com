import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { trainBersaTokenizer } from "./tokenizer";
import { encodeBersaTokenizer } from "./tokenizer-checkpoint";
import { generateBersaText, generateBersaTextFromArtifacts, generateBersaTextFromCheckpoint, streamBersaText } from "./text-generation";

const config: BersaModelConfig = {
  name: "tiny-text-generation", architecture: "decoder-only-transformer",
  vocabularySize: 64, hiddenSize: 4, layerCount: 1, attentionHeadCount: 2,
  feedForwardSize: 8, maximumSequenceLength: 16, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};

describe("BERSA text generation integration", () => {
  it("encodes a text prompt and decodes generated tokens", () => {
    const tokenizer = trainBersaTokenizer(["Le savoir construit le pouvoir."], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 7 });
    const raw = {
      tokenEmbeddings: initialized.weights.tokenEmbeddings.value,
      positionEmbeddings: initialized.weights.positionEmbeddings.value,
      blocks: initialized.weights.blocks.map((block) => ({
        attentionNormScale: block.attentionNormScale.value.data,
        attentionNormBias: block.attentionNormBias.value.data,
        queryWeights: block.queryWeights.value,
        queryBias: block.queryBias.value.data,
        keyWeights: block.keyWeights.value,
        keyBias: block.keyBias.value.data,
        valueWeights: block.valueWeights.value,
        valueBias: block.valueBias.value.data,
        attentionOutputWeights: block.attentionOutputWeights.value,
        attentionOutputBias: block.attentionOutputBias.value.data,
        feedForwardNormScale: block.feedForwardNormScale.value.data,
        feedForwardNormBias: block.feedForwardNormBias.value.data,
        feedForwardUpWeights: block.feedForwardUpWeights.value,
        feedForwardUpBias: block.feedForwardUpBias.value.data,
        feedForwardDownWeights: block.feedForwardDownWeights.value,
        feedForwardDownBias: block.feedForwardDownBias.value.data,
      })),
      finalNormScale: initialized.weights.finalNormScale.value.data,
      finalNormBias: initialized.weights.finalNormBias.value.data,
    };
    const result = generateBersaText("Le savoir", tokenizer, config, raw, { maxNewTokens: 2 });
    expect(result.promptTokenIds[0]).toBe(2);
    expect(result.generatedTokenIds).toHaveLength(2);
    expect(typeof result.text).toBe("string");
  });


  it("streams progressively decoded text from native token generation", async () => {
    const tokenizer = trainBersaTokenizer(["Le savoir construit le pouvoir."], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 17 });
    const raw = {
      tokenEmbeddings: initialized.weights.tokenEmbeddings.value,
      positionEmbeddings: initialized.weights.positionEmbeddings.value,
      blocks: initialized.weights.blocks.map((block) => ({
        attentionNormScale: block.attentionNormScale.value.data,
        attentionNormBias: block.attentionNormBias.value.data,
        queryWeights: block.queryWeights.value, queryBias: block.queryBias.value.data,
        keyWeights: block.keyWeights.value, keyBias: block.keyBias.value.data,
        valueWeights: block.valueWeights.value, valueBias: block.valueBias.value.data,
        attentionOutputWeights: block.attentionOutputWeights.value,
        attentionOutputBias: block.attentionOutputBias.value.data,
        feedForwardNormScale: block.feedForwardNormScale.value.data,
        feedForwardNormBias: block.feedForwardNormBias.value.data,
        feedForwardUpWeights: block.feedForwardUpWeights.value,
        feedForwardUpBias: block.feedForwardUpBias.value.data,
        feedForwardDownWeights: block.feedForwardDownWeights.value,
        feedForwardDownBias: block.feedForwardDownBias.value.data,
      })),
      finalNormScale: initialized.weights.finalNormScale.value.data,
      finalNormBias: initialized.weights.finalNormBias.value.data,
    };
    const pieces: string[] = [];
    const stream = streamBersaText("Le savoir", tokenizer, config, raw, {
      maxNewTokens: 3, eosTokenId: 0, yieldControl: async () => {},
    });
    let finalResult;
    while (true) {
      const item = await stream.next();
      if (item.done) { finalResult = item.value; break; }
      pieces.push(item.value.text);
    }
    expect(pieces).toHaveLength(3);
    expect(finalResult.generatedTokenIds).toHaveLength(3);
    expect(pieces.at(-1)).toBe(finalResult.text);
  });

  it("rejects a tokenizer whose reserved token IDs were altered", () => {
    const tokenizer = trainBersaTokenizer(["Le savoir construit le pouvoir."], 64);
    (tokenizer.tokens as string[])[2] = "<wrong-bos>";
    const initialized = initializeBersaModelWeights(config, { seed: 19 });
    const raw = {
      tokenEmbeddings: initialized.weights.tokenEmbeddings.value,
      positionEmbeddings: initialized.weights.positionEmbeddings.value,
      blocks: initialized.weights.blocks.map((block) => ({
        attentionNormScale: block.attentionNormScale.value.data,
        attentionNormBias: block.attentionNormBias.value.data,
        queryWeights: block.queryWeights.value, queryBias: block.queryBias.value.data,
        keyWeights: block.keyWeights.value, keyBias: block.keyBias.value.data,
        valueWeights: block.valueWeights.value, valueBias: block.valueBias.value.data,
        attentionOutputWeights: block.attentionOutputWeights.value,
        attentionOutputBias: block.attentionOutputBias.value.data,
        feedForwardNormScale: block.feedForwardNormScale.value.data,
        feedForwardNormBias: block.feedForwardNormBias.value.data,
        feedForwardUpWeights: block.feedForwardUpWeights.value,
        feedForwardUpBias: block.feedForwardUpBias.value.data,
        feedForwardDownWeights: block.feedForwardDownWeights.value,
        feedForwardDownBias: block.feedForwardDownBias.value.data,
      })),
      finalNormScale: initialized.weights.finalNormScale.value.data,
      finalNormBias: initialized.weights.finalNormBias.value.data,
    };
    expect(() => generateBersaText("Le savoir", tokenizer, config, raw, { maxNewTokens: 1 }))
      .toThrow("reserved tokens or vocabulary IDs are inconsistent");
  });

  it("generates from a saved BERSA checkpoint", () => {
    const tokenizer = trainBersaTokenizer(["Le savoir construit le pouvoir."], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 9 });
    const bytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const result = generateBersaTextFromCheckpoint("Le savoir", bytes, tokenizer, config, { maxNewTokens: 2 });
    expect(result.generatedTokenIds).toHaveLength(2);
  });

  it("generates using only serialized BERSA model and tokenizer artifacts", () => {
    const tokenizer = trainBersaTokenizer(["Le savoir construit le pouvoir."], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 12 });
    const modelBytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights);
    const tokenizerBytes = encodeBersaTokenizer(tokenizer);
    const result = generateBersaTextFromArtifacts(
      "Le savoir", modelBytes, tokenizerBytes, config, { maxNewTokens: 2 },
    );
    expect(result.generatedTokenIds).toHaveLength(2);
    expect(result.promptTokenIds[0]).toBe(2);
  });

});
