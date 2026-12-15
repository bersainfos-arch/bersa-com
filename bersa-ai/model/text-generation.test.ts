import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { encodeBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint, decodeBersaModelCheckpoint } from "./model-checkpoint";
import { trainBersaSequenceStepWithAdafactor } from "./train-step";
import { createAdafactorState } from "./training";
import { trainBersaTokenizer } from "./tokenizer";
import { decodeBersaTokenizer, encodeBersaTokenizer } from "./tokenizer-checkpoint";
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


  it("trains one real batch, saves the updated model, reloads it and generates text", () => {
    const corpusText = "Le savoir construit le pouvoir. La recherche développe les connaissances.";
    const tokenizer = trainBersaTokenizer([corpusText], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 2026 });
    const optimizerState = createAdafactorState();
    const encoded = tokenizer.encode(corpusText);
    expect(encoded.length).toBeGreaterThan(1);
    // Construct aligned next-token pairs with an explicit context-window bound.
    const inputs = encoded.slice(0, config.maximumSequenceLength);
    const targets = encoded.slice(1, config.maximumSequenceLength + 1);
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.length).toBeLessThanOrEqual(config.maximumSequenceLength);
    expect(targets).toHaveLength(inputs.length);
    const before = Array.from(initialized.weights.tokenEmbeddings.value.data);
    const training = trainBersaSequenceStepWithAdafactor(
      inputs, targets, config, initialized.weights, optimizerState,
    );
    expect(Number.isFinite(training.loss)).toBe(true);
    expect(training.optimizerStep).toBe(1);
    expect(training.tokenCount).toBe(inputs.length);
    expect(Array.from(initialized.weights.tokenEmbeddings.value.data))
      .not.toEqual(before);

    const checkpointTime = "2026-12-15T00:00:00.000Z";
    const modelBytes = encodeDifferentiableBersaModelCheckpoint(config, initialized.weights, checkpointTime);
    const tokenizerBytes = encodeBersaTokenizer(tokenizer);
    const restoredWeights = decodeBersaModelCheckpoint(modelBytes, config);
    const reencodedModelBytes = encodeBersaModelCheckpoint(config, restoredWeights, checkpointTime);
    expect(Array.from(reencodedModelBytes)).toEqual(Array.from(modelBytes));
    const result = generateBersaText(
      "Le savoir", tokenizer, config, restoredWeights, { maxNewTokens: 2 },
    );
    expect(result.generatedTokenIds).toHaveLength(2);
    expect(typeof result.text).toBe("string");
    expect(tokenizerBytes.byteLength).toBeGreaterThan(0);
    expect(decodeBersaTokenizer(tokenizerBytes).encode("Le savoir"))
      .toEqual(tokenizer.encode("Le savoir"));
  });
  it("reduces next-token loss on a fixed tiny training sequence", () => {
    const text = "Le savoir construit le pouvoir.";
    const tokenizer = trainBersaTokenizer([text], 64);
    const initialized = initializeBersaModelWeights(config, { seed: 20261215 });
    const tokens = tokenizer.encode(text);
    const inputs = tokens.slice(0, Math.min(tokens.length - 1, config.maximumSequenceLength));
    const targets = tokens.slice(1, inputs.length + 1);
    expect(inputs.length).toBeGreaterThan(1);
    const state = createAdafactorState();
    const optimizer = { learningRate: 0.01, beta2: 0.999, epsilon: 1e-30, weightDecay: 0, maxGradientNorm: 1 };
    const losses: number[] = [];
    for (let step = 0; step < 40; step += 1) {
      const result = trainBersaSequenceStepWithAdafactor(
        inputs, targets, config, initialized.weights, state, optimizer,
      );
      expect(Number.isFinite(result.loss)).toBe(true);
      losses.push(result.loss);
    }
    expect(state.step).toBe(40);
    expect(losses[losses.length - 1]!).toBeLessThan(losses[0]!);
  });


});
