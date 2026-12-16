import { describe, expect, it } from "vitest";
import { decodeBersaCheckpoint, decodeBersaCheckpointChunks, encodeBersaCheckpoint, encodeBersaCheckpointChunks, type BersaCheckpoint } from "./checkpoint";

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

  it("rejects invalid checkpoint timestamps and metadata before serialization", () => {
    expect(() => encodeBersaCheckpoint({ ...sample, createdAt: "not-a-date" }))
      .toThrow("incomplete BERSA checkpoint metadata");
    expect(() => encodeBersaCheckpoint({
      ...sample, metadata: { invalid: Number.NaN },
    })).toThrow("incomplete BERSA checkpoint metadata");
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

  it("rejects non-finite tensor values before standard checkpoint serialization", () => {
    const invalid: BersaCheckpoint = {
      ...sample,
      tensors: [{ name: "invalid", shape: [1], values: new Float32Array([Number.NaN]) }],
    };
    expect(() => encodeBersaCheckpoint(invalid)).toThrow("non-finite value");
  });

  it("rejects non-finite tensor values before chunked checkpoint serialization", () => {
    const invalid: BersaCheckpoint = {
      ...sample,
      tensors: [{ name: "invalid", shape: [1], values: new Float32Array([Number.POSITIVE_INFINITY]) }],
    };
    expect(() => Array.from(encodeBersaCheckpointChunks(invalid))).toThrow("non-finite value");
  });
  it("emits bounded chunks byte-for-byte compatible with the v1 encoder", () => {
    const chunks = Array.from(encodeBersaCheckpointChunks(sample, 8));
    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const streamed = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(8);
      streamed.set(chunk, offset);
      offset += chunk.length;
    }
    expect(Array.from(streamed)).toEqual(Array.from(encodeBersaCheckpoint(sample)));
    expect(decodeBersaCheckpoint(streamed).modelName).toBe(sample.modelName);
  });

  it("rejects an invalid chunk size", () => {
    expect(() => Array.from(encodeBersaCheckpointChunks(sample, 3)))
      .toThrow("between 4 bytes and 16 MiB");
  });

  it("decodes an async chunk stream without rebuilding the serialized checkpoint", async () => {
    const encoded = encodeBersaCheckpoint(sample);
    async function* fragmented() {
      for (let offset = 0; offset < encoded.length; offset += 3) {
        yield encoded.subarray(offset, Math.min(offset + 3, encoded.length));
      }
    }
    const decoded = await decodeBersaCheckpointChunks(fragmented());
    expect(decoded.modelName).toBe(sample.modelName);
    expect(Array.from(decoded.tensors[0]!.values)).toEqual([1, 2, 3, 4]);
    expect(Array.from(decoded.tensors[1]!.values)).toEqual([0.25, -0.5]);
  });

  it("rejects truncated async checkpoint streams", async () => {
    const encoded = encodeBersaCheckpoint(sample).subarray(0, 22);
    async function* truncated() { yield encoded; }
    await expect(decodeBersaCheckpointChunks(truncated())).rejects.toThrow("truncated");
  });

  it("rejects unexpected bytes after the async checkpoint checksum", async () => {
    const encoded = encodeBersaCheckpoint(sample);
    const withTrailingData = new Uint8Array(encoded.length + 1);
    withTrailingData.set(encoded);
    withTrailingData[withTrailingData.length - 1] = 0x7f;
    async function* chunks() {
      for (let offset = 0; offset < withTrailingData.length; offset += 5) {
        yield withTrailingData.subarray(offset, Math.min(offset + 5, withTrailingData.length));
      }
    }
    await expect(decodeBersaCheckpointChunks(chunks())).rejects.toThrow("unexpected trailing data");
  });

  it("accepts fragmented streams containing empty transport chunks", async () => {
    const encoded = encodeBersaCheckpoint(sample);
    async function* chunks() {
      for (let offset = 0; offset < encoded.length; offset += 11) {
        yield encoded.subarray(offset, Math.min(offset + 11, encoded.length));
        yield new Uint8Array(0);
      }
    }
    const decoded = await decodeBersaCheckpointChunks(chunks());
    expect(decoded.modelName).toBe(sample.modelName);
    expect(Array.from(decoded.tensors[0]!.values)).toEqual([1, 2, 3, 4]);
  });

  it("rejects a corrupted async checkpoint stream checksum", async () => {
    const encoded = encodeBersaCheckpoint(sample);
    encoded[encoded.length - 5] = (encoded[encoded.length - 5] ?? 0) ^ 0x01;
    async function* corrupted() {
      for (let offset = 0; offset < encoded.length; offset += 7) {
        yield encoded.subarray(offset, Math.min(offset + 7, encoded.length));
      }
    }
    await expect(decodeBersaCheckpointChunks(corrupted())).rejects.toThrow("checksum mismatch");
  });

});
