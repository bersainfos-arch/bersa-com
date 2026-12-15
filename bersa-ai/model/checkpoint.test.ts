import { describe, expect, it } from "vitest";
import { decodeBersaCheckpoint, encodeBersaCheckpoint, type BersaCheckpoint } from "./checkpoint";

const sample: BersaCheckpoint = {
  formatVersion: 1,
  modelName: "BERSA-LM-test",
  createdAt: "2026-12-15T00:00:00.000Z",
  metadata: { stage: "initialization", vocabularySize: 8, trained: false },
  tensors: [
    { name: "embedding", shape: [2, 2], values: new Float32Array([1, 2, 3, 4]) },
    { name: "bias", shape: [2], values: new Float32Array([0.25, -0.5]) },
  ],
};

describe("BERSA checkpoint codec", () => {
  it("round-trips model metadata and float32 tensors", () => {
    const decoded = decodeBersaCheckpoint(encodeBersaCheckpoint(sample));
    expect(decoded.modelName).toBe(sample.modelName);
    expect(decoded.metadata["trained"]).toBe(false);
    expect(decoded.tensors).toHaveLength(2);
    expect(Array.from(decoded.tensors[0]!.values)).toEqual([1, 2, 3, 4]);
    expect(Array.from(decoded.tensors[1]!.values)).toEqual([0.25, -0.5]);
  });

  it("rejects a corrupted checkpoint", () => {
    const encoded = encodeBersaCheckpoint(sample);
    const corruptionIndex = encoded.length - 6;
    encoded[corruptionIndex] = (encoded[corruptionIndex] ?? 0) ^ 0xff;
    expect(() => decodeBersaCheckpoint(encoded)).toThrow("checksum mismatch");
  });

  it("rejects invalid tensor dimensions", () => {
    const invalid = {
      ...sample,
      tensors: [{ name: "bad", shape: [3], values: new Float32Array([1, 2]) }],
    } as unknown as BersaCheckpoint;
    expect(() => encodeBersaCheckpoint(invalid)).toThrow("shape mismatch");
  });

  it("rejects duplicate tensor names", () => {
    const invalid = {
      ...sample,
      tensors: [sample.tensors[0]!, { ...sample.tensors[1]!, name: "embedding" }],
    };
    expect(() => encodeBersaCheckpoint(invalid)).toThrow("unique");
  });
});
