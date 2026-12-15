import { describe, expect, it, vi } from "vitest";
import type { BersaModelConfig } from "../model/architecture";
import type { BersaModelRuntime, BersaRuntimeGenerationOptions } from "../model/runtime";
import { createNativeBersaProvider } from "./native-provider";
import type { BersaTokenizer } from "../model/tokenizer";

const config: BersaModelConfig = {
  name: "BERSA-test",
  architecture: "decoder-only-transformer",
  vocabularySize: 8,
  hiddenSize: 4,
  layerCount: 1,
  attentionHeadCount: 1,
  feedForwardSize: 8,
  maximumSequenceLength: 128,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

const tokenizer: BersaTokenizer = {
  tokens: ["<pad>", "<unk>", "<bos>", "<eos>", "B", "E", "R", "S"],
  merges: [],
  unknownTokenId: 1,
  encode: (value) => Array.from(value).map((character) => {
    const id = ["<pad>", "<unk>", "<bos>", "<eos>", "B", "E", "R", "S"].indexOf(character);
    return id < 0 ? 1 : id;
  }),
  decode: (ids) => ids.map((id) => ["<pad>", "<unk>", "<bos>", "<eos>", "B", "E", "R", "S"][id] ?? "").join(""),
};

function fakeRuntime() {
  const generate = vi.fn((_promptTokenIds: readonly number[], _options: BersaRuntimeGenerationOptions) => ({
    promptTokenIds: [2],
    generatedTokenIds: [4, 5],
    allTokenIds: [2, 4, 5],
    stopReason: "length" as const,
  }));
  const stream = vi.fn(async function* () {
    yield { tokenId: 4, generatedTokenIds: [4], allTokenIds: [2, 4] };
    yield { tokenId: 5, generatedTokenIds: [4, 5], allTokenIds: [2, 4, 5] };
    return {
      promptTokenIds: [2],
      generatedTokenIds: [4, 5],
      allTokenIds: [2, 4, 5],
      stopReason: "length" as const,
    };
  });
  const runtime = {
    config,
    generate,
    stream,
    status: () => ({
      loaded: true,
      modelName: config.name,
      parameterCount: 1,
      estimatedWeightBytes: 4,
      maximumWeightBytes: 1024,
      maximumNewTokens: 64,
      activeRequests: 0,
      completedRequests: 0,
      rejectedRequests: 0,
    }),
  } as unknown as BersaModelRuntime;
  return { runtime, generate, stream };
}

describe("native BERSA provider adapter", () => {
  it("generates text using the supplied native runtime without network calls", async () => {
    const { runtime, generate } = fakeRuntime();
    const provider = createNativeBersaProvider({ runtime, tokenizer });
    await expect(provider.generate({
      messages: [{ role: "user", content: "BERSA" }],
      maxTokens: 20,
    })).resolves.toBe("BE");
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.calls[0]?.[1]).toMatchObject({
      maxNewTokens: 20,
      temperature: 0.4,
      eosTokenId: 3,
    });
  });

  it("streams decoded native tokens progressively", async () => {
    const { runtime, stream } = fakeRuntime();
    const provider = createNativeBersaProvider({ runtime, tokenizer });
    const chunks: string[] = [];
    for await (const chunk of provider.stream({
      messages: [{ role: "user", content: "BERSA" }],
    })) chunks.push(chunk);
    expect(chunks).toEqual(["B", "E"]);
    expect(stream).toHaveBeenCalledOnce();
  });

  it("rejects a tokenizer whose vocabulary does not match the model", () => {
    const { runtime } = fakeRuntime();
    expect(() => createNativeBersaProvider({
      runtime,
      tokenizer: { ...tokenizer, tokens: tokenizer.tokens.slice(0, 7) },
    })).toThrow("Native BERSA tokenizer does not match");
  });

  it("rejects generation when the native runtime is not loaded", async () => {
    const { runtime } = fakeRuntime();
    const unavailableRuntime = {
      ...runtime,
      status: () => ({ ...runtime.status(), loaded: false }),
    } as unknown as BersaModelRuntime;
    const provider = createNativeBersaProvider({ runtime: unavailableRuntime, tokenizer });
    await expect(provider.health()).resolves.toBe(false);
  });
});
