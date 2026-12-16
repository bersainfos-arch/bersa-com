import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";
import { initializeBersaModelWeights } from "./initialize";
import { createBersaSupabaseArtifactStore } from "./supabase-artifact-store";
import { resumeBersaTrainingSession, runBersaTrainingSession } from "./training-session-runner";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }
  async put(key: string, value: Uint8Array): Promise<void> {
    this.values.set(key, value.slice());
  }
}

const config: BersaModelConfig = {
  name: "tiny-session-runner", architecture: "decoder-only-transformer",
  vocabularySize: 4, hiddenSize: 2, layerCount: 1, attentionHeadCount: 1,
  feedForwardSize: 3, maximumSequenceLength: 4, tiedTokenEmbeddings: true,
  normalization: "layernorm", positionEncoding: "learned", parameterDtype: "float32",
};
const examples: BersaTrainingExample[] = [{
  recordId: "fr-001", language: "fr", dossierId: "education",
  inputTokenIds: [0, 1], targetTokenIds: [1, 2],
}];

describe("BERSA persistent training session runner", () => {
  it("persists each completed epoch and resumes from the saved epoch", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 19 });
    const first = await runBersaTrainingSession(
      store, examples, examples, config, initialized.weights,
      { sessionId: "runner-fr-01", modelName: config.name, epochs: 1 },
    );
    expect(first.manifest.completedEpoch).toBe(1);
    expect(first.manifest.revision).toBe(1);

    const second = await resumeBersaTrainingSession(
      store, "runner-fr-01", examples, examples, config, { epochs: 1 },
    );
    expect(second.manifest.completedEpoch).toBe(2);
    expect(second.manifest.revision).toBe(2);
    expect(second.history[0]!.epoch).toBe(2);
    expect(second.manifest.optimizerStep).toBe(2);
  });

  it("produces the same weights and AdamW state after pause and resume as uninterrupted training", async () => {
    const uninterruptedStore = new MemoryStore();
    const resumedStore = new MemoryStore();
    const uninterruptedWeights = initializeBersaModelWeights(config, { seed: 73 });
    const splitWeights = initializeBersaModelWeights(config, { seed: 73 });
    const uninterrupted = await runBersaTrainingSession(
      uninterruptedStore, examples, examples, config, uninterruptedWeights.weights,
      { sessionId: "runner-equivalence-full", modelName: config.name, epochs: 2, shuffleSeed: 101 },
    );
    await runBersaTrainingSession(
      resumedStore, examples, examples, config, splitWeights.weights,
      { sessionId: "runner-equivalence-split", modelName: config.name, epochs: 1, shuffleSeed: 101 },
    );
    const resumed = await resumeBersaTrainingSession(
      resumedStore, "runner-equivalence-split", examples, examples, config,
      { epochs: 1, shuffleSeed: 101 },
    );

    expect(resumed.weights).toEqual(uninterrupted.weights);
    expect(resumed.optimizerState.step).toBe(uninterrupted.optimizerState.step);
    expect(resumed.optimizerState.firstMoments).toEqual(uninterrupted.optimizerState.firstMoments);
    expect(resumed.optimizerState.secondMoments).toEqual(uninterrupted.optimizerState.secondMoments);
    expect(resumed.manifest.completedEpoch).toBe(uninterrupted.manifest.completedEpoch);
  });


  it("restores an interrupted training run through the Supabase storage adapter", async () => {
    const objects = new Map<string, Blob>();
    const bucket = {
      async download(key: string) {
        const data = objects.get(key) ?? null;
        return { data, error: data ? null : { message: "Object not found" } };
      },
      async upload(key: string, body: Blob, options?: { upsert?: boolean }) {
        if (objects.has(key) && !options?.upsert) {
          return { data: null, error: { message: "Object already exists" } };
        }
        objects.set(key, body);
        return { data: { path: key }, error: null };
      },
    };
    const durableStore = createBersaSupabaseArtifactStore({ bucket, prefix: "bersa-test" });
    const uninterruptedStore = new MemoryStore();
    const uninterruptedWeights = initializeBersaModelWeights(config, { seed: 97 });
    const interruptedWeights = initializeBersaModelWeights(config, { seed: 97 });
    const uninterrupted = await runBersaTrainingSession(
      uninterruptedStore, examples, examples, config, uninterruptedWeights.weights,
      { sessionId: "supabase-full-run", modelName: config.name, epochs: 2, shuffleSeed: 211 },
    );
    const firstPart = await runBersaTrainingSession(
      durableStore, examples, examples, config, interruptedWeights.weights,
      { sessionId: "supabase-resume-run", modelName: config.name, epochs: 1, shuffleSeed: 211 },
    );
    expect(firstPart.manifest.revision).toBe(1);

    const resumed = await resumeBersaTrainingSession(
      durableStore, "supabase-resume-run", examples, examples, config,
      { epochs: 1, shuffleSeed: 211 },
    );
    expect(resumed.manifest.revision).toBe(2);
    expect(resumed.weights).toEqual(uninterrupted.weights);
    expect(resumed.optimizerState.step).toBe(uninterrupted.optimizerState.step);
    expect(resumed.optimizerState.firstMoments).toEqual(uninterrupted.optimizerState.firstMoments);
    expect(resumed.optimizerState.secondMoments).toEqual(uninterrupted.optimizerState.secondMoments);
    expect(resumed.manifest.completedEpoch).toBe(uninterrupted.manifest.completedEpoch);
  });

  it("refuses resume when manifest progress disagrees with its checkpoint", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 23 });
    await runBersaTrainingSession(
      store, examples, examples, config, initialized.weights,
      { sessionId: "runner-fr-02", modelName: config.name, epochs: 1 },
    );
    const key = "training-sessions/runner-fr-02/session.json";
    const manifest = JSON.parse(new TextDecoder().decode(store.values.get(key)!));
    manifest.optimizerStep += 1;
    store.values.set(key, new TextEncoder().encode(JSON.stringify(manifest)));
    await expect(resumeBersaTrainingSession(
      store, "runner-fr-02", examples, examples, config, { epochs: 1 },
    )).rejects.toThrow("progress do not match");
  });
  it("reuses saved optimizer settings when resuming without an override", async () => {
    const store = new MemoryStore();
    const initialized = initializeBersaModelWeights(config, { seed: 41 });
    const savedOptimizerConfig = {
      learningRate: 0.0007, beta1: 0.85, beta2: 0.995, epsilon: 1e-7,
      weightDecay: 0.02, maxGradientNorm: 0.75,
    };
    await runBersaTrainingSession(
      store, examples, examples, config, initialized.weights,
      { sessionId: "runner-fr-settings", modelName: config.name, epochs: 1,
        optimizerConfig: savedOptimizerConfig },
    );
    await resumeBersaTrainingSession(
      store, "runner-fr-settings", examples, examples, config, { epochs: 1 },
    );
    const saved = await import("./training-session-store").then(({ loadBersaTrainingSession }) =>
      loadBersaTrainingSession(store, "runner-fr-settings"));
    const { decodeBersaTrainingCheckpoint } = await import("./training-checkpoint");
    const { GradientTape } = await import("./autograd");
    const restored = decodeBersaTrainingCheckpoint(saved.checkpointBytes, config, new GradientTape());
    expect(restored.optimizerConfig).toEqual(savedOptimizerConfig);
  });

});