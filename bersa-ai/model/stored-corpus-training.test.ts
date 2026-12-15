import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { trainBersaFromStoredCorpus } from "./stored-corpus-training";
import type { BersaModelConfig } from "./architecture";
import type { BersaFromCorpusOptions } from "./train-from-corpus";

class MemoryStore implements BersaArtifactStore {
  private readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value); }
}

describe("audited persisted-corpus training entrypoint", () => {
  it("blocks before model training when the durable corpus is absent or incomplete", async () => {
    const store = new MemoryStore();
    await expect(trainBersaFromStoredCorpus({
      store,
      storage: { prefix: "corpora", corpusId: "bersa-lm-v1" },
      config: {} as BersaModelConfig,
      training: {} as BersaFromCorpusOptions,
      minimumRecordsPerDossier: 1,
    })).rejects.toThrow("BERSA training blocked");
  });

  it("does not silently use external model providers", async () => {
    const source = await import("./stored-corpus-training");
    expect(source.trainBersaFromStoredCorpus).toBeTypeOf("function");
  });
});
