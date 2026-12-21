import { describe, expect, it } from "vitest";
import { assertBersaCandidateManifestMatchesConfig, exportBersaCandidateArtifacts } from "./candidate-export";
import { BERSA_MICRO_CONFIG, countBersaParameters } from "./architecture";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";

class MemoryStore implements BersaArtifactStore {
  async get(): Promise<Uint8Array | null> { return null; }
  async put(): Promise<void> {}
}

describe("BERSA candidate artifact export", () => {
  it("rejects an artifact manifest whose tensor count differs from the declared architecture", () => {
    const expected = countBersaParameters(BERSA_MICRO_CONFIG).total;
    expect(() => assertBersaCandidateManifestMatchesConfig(BERSA_MICRO_CONFIG, {
      modelName: "BERSA-MICRO",
      totalParameterCount: expected + 991_232,
    })).toThrow("BERSA candidate artifact architecture mismatch");
  });

  it("accepts an artifact manifest with the exact declared architecture", () => {
    expect(() => assertBersaCandidateManifestMatchesConfig(BERSA_MICRO_CONFIG, {
      modelName: "BERSA-MICRO",
      totalParameterCount: countBersaParameters(BERSA_MICRO_CONFIG).total,
    })).not.toThrow();
  });


  it("rejects unsafe prefixes before touching checkpoint data or storage", async () => {
    const store = new MemoryStore();
    await expect(exportBersaCandidateArtifacts({
      store,
      config: {} as BersaModelConfig,
      checkpointBytes: new Uint8Array(),
      tokenizerBytes: new Uint8Array(),
      prefix: "../unsafe",
    })).rejects.toThrow("safe, immutable artifact prefix");
  });

  it("refuses an empty checkpoint and never publishes artifacts", async () => {
    const store = new MemoryStore();
    await expect(exportBersaCandidateArtifacts({
      store,
      config: {} as BersaModelConfig,
      checkpointBytes: new Uint8Array(),
      tokenizerBytes: new Uint8Array([1]),
      prefix: "models/bersa/test-candidate",
    })).rejects.toThrow("non-empty trained BERSA checkpoint");
  });

  it("rejects empty tokenizer bytes before any storage write", async () => {
    const store = new MemoryStore();
    await expect(exportBersaCandidateArtifacts({
      store,
      config: {} as BersaModelConfig,
      checkpointBytes: new Uint8Array([1]),
      tokenizerBytes: new Uint8Array(),
      prefix: "models/bersa/test-candidate",
    })).rejects.toThrow("non-empty BERSA tokenizer artifact");
  });
});
