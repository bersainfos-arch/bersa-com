import { describe, expect, it, vi } from "vitest";

const {
  getStore,
  train,
  encodeCheckpoint,
  exportCandidate,
  registerVersion,
  createReport,
  getRights,
  getRegistry,
} = vi.hoisted(() => ({
  getStore: vi.fn(),
  train: vi.fn(),
  encodeCheckpoint: vi.fn(),
  exportCandidate: vi.fn(),
  registerVersion: vi.fn(),
  createReport: vi.fn(),
  getRights: vi.fn(),
  getRegistry: vi.fn(),
}));

vi.mock("./supabase-artifact-store.server", () => ({
  getBersaServerSupabaseArtifactStore: getStore,
}));
vi.mock("./source-rights-review-registry.server", () => ({
  getServerBersaSourceRightsReviewRegistry: getRights,
}));
vi.mock("./supabase-model-registry.server", () => ({
  getServerBersaModelRegistry: getRegistry,
}));
vi.mock("./stored-corpus-training", () => ({
  trainBersaStreamingFromStoredCorpus: train,
  resumeBersaStreamingFromStoredCorpus: vi.fn(),
}));
vi.mock("./model-checkpoint", () => ({
  encodeDifferentiableBersaModelCheckpoint: encodeCheckpoint,
}));
vi.mock("./candidate-export", () => ({
  exportBersaCandidateArtifacts: exportCandidate,
}));
vi.mock("./model-version-registry", () => ({
  registerBersaModelVersion: registerVersion,
}));
vi.mock("./candidate-training-report", () => ({
  createBersaCandidateTrainingReport: createReport,
}));

import { trainAndRegisterBersaCandidateOnDedicatedStore } from "./stored-corpus-training.server";

describe("Supabase-backed BERSA candidate training entrypoint", () => {
  it("rejects an invalid candidate identifier before reading storage or training", async () => {
    await expect(trainAndRegisterBersaCandidateOnDedicatedStore({
      storage: { prefix: "corpus", corpusId: "pilot" },
      config: { name: "BERSA-MICRO" } as never,
      training: { checkpointPrefix: "training/checkpoints" } as never,
      candidate: { versionId: "../invalid", artifactPrefix: "models/pilot" },
    })).rejects.toThrow("version ID");
    expect(getStore).not.toHaveBeenCalled();
    expect(train).not.toHaveBeenCalled();
  });

  it("rejects an unsafe Supabase artifact prefix before training", async () => {
    await expect(trainAndRegisterBersaCandidateOnDedicatedStore({
      storage: { prefix: "corpus", corpusId: "pilot" },
      config: { name: "BERSA-MICRO" } as never,
      training: { checkpointPrefix: "training/checkpoints" } as never,
      candidate: { versionId: "candidate-001", artifactPrefix: "../escape" },
    })).rejects.toThrow("artifact prefix");
    expect(getStore).not.toHaveBeenCalled();
    expect(train).not.toHaveBeenCalled();
  });
  
  it("requires measured memory and a tokenizer bound before touching Supabase", async () => {
    await expect(trainAndRegisterBersaCandidateOnDedicatedStore({
      storage: { prefix: "corpus", corpusId: "pilot" },
      config: { name: "BERSA-MICRO" } as never,
      training: { checkpointPrefix: "training/checkpoints" } as never,
      candidate: { versionId: "candidate-001", artifactPrefix: "models/pilot" },
    })).rejects.toThrow("live host-memory sampler");
    expect(getStore).not.toHaveBeenCalled();
    expect(train).not.toHaveBeenCalled();
  });
});
