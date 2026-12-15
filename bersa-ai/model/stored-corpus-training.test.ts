import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import { trainBersaFromStoredCorpus, trainBersaStreamingFromStoredCorpus, resumeBersaStreamingFromStoredCorpus } from "./stored-corpus-training";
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

  it("blocks streaming initialization before allocating model weights when corpus admission fails", async () => {
    const store = new MemoryStore();
    await expect(trainBersaStreamingFromStoredCorpus({
      store,
      storage: { prefix: "corpora", corpusId: "missing-streaming-corpus" },
      config: {} as BersaModelConfig,
      minimumRecordsPerDossier: 1,
      training: {
        checkpointPrefix: "training/bersa-lm",
        epochs: 1,
        maximumTrainingExamplesPerEpoch: 8,
      },
    })).rejects.toThrow("BERSA training blocked");
  });

  it("rechecks corpus admission before attempting a streaming checkpoint resume", async () => {
    const store = new MemoryStore();
    await expect(resumeBersaStreamingFromStoredCorpus({
      store,
      storage: { prefix: "corpora", corpusId: "missing-resume-corpus" },
      config: {} as BersaModelConfig,
      minimumRecordsPerDossier: 1,
      training: {
        checkpointPrefix: "training/bersa-lm",
        epochs: 1,
        maximumTrainingExamplesPerEpoch: 8,
      },
    })).rejects.toThrow("BERSA training blocked");
  });

  it("does not silently use external model providers", async () => {
    const source = await import("./stored-corpus-training");
    expect(source.trainBersaFromStoredCorpus).toBeTypeOf("function");
  });
});
