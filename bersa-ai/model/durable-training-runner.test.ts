import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelConfig } from "./architecture";
import type { DifferentiableBersaModelWeights } from "./autograd-model";
import { trainBersaModelWithDurableCheckpoints } from "./durable-training-runner";

class EmptyStore implements BersaArtifactStore {
  async get() { return null; }
  async put() { /* test double */ }
}

describe("durable BERSA training runner", () => {
  it("refuses an empty training set before model execution", async () => {
    await expect(trainBersaModelWithDurableCheckpoints(
      [], [], {} as BersaModelConfig, {} as DifferentiableBersaModelWeights,
      { store: new EmptyStore(), checkpointPrefix: "runs/test", epochs: 1 },
    )).rejects.toThrow("Durable training requires training examples");
  });

  it("rejects unsafe checkpoint prefixes", async () => {
    await expect(trainBersaModelWithDurableCheckpoints(
      [{ recordId: "r1", language: "fr", inputTokenIds: [1], targetTokenIds: [2] }],
      [], {} as BersaModelConfig, {} as DifferentiableBersaModelWeights,
      { store: new EmptyStore(), checkpointPrefix: "../escape", epochs: 1 },
    )).rejects.toThrow("Invalid BERSA durable checkpoint prefix");
  });
});
