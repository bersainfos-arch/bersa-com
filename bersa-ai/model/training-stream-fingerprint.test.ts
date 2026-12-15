import { describe, expect, it } from "vitest";
import { BERSA_110M_CONFIG } from "./architecture";
import { fingerprintBersaTrainingStream } from "./training-stream-fingerprint";
import type { BersaTrainingExample } from "./dataset";

const example = (recordId: string, token = 1): BersaTrainingExample => ({
  recordId,
  language: "fr",
  dossierId: "general",
  inputTokenIds: [token, token + 1],
  targetTokenIds: [token + 1, token + 2],
});

describe("BERSA streaming corpus fingerprint", () => {
  it("is stable for repeatable source factories", () => {
    const source = () => [example("a"), example("b", 3)];
    const first = fingerprintBersaTrainingStream(source, () => [example("v", 5)], BERSA_110M_CONFIG, 16, 7);
    const second = fingerprintBersaTrainingStream(source, () => [example("v", 5)], BERSA_110M_CONFIG, 16, 7);
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{16}$/);
  });

  it("changes when training or validation content changes", () => {
    const first = fingerprintBersaTrainingStream(
      () => [example("a")], () => [example("v")], BERSA_110M_CONFIG, 16, 7,
    );
    const changedTraining = fingerprintBersaTrainingStream(
      () => [example("a", 9)], () => [example("v")], BERSA_110M_CONFIG, 16, 7,
    );
    const changedValidation = fingerprintBersaTrainingStream(
      () => [example("a")], () => [example("v", 9)], BERSA_110M_CONFIG, 16, 7,
    );
    expect(changedTraining).not.toBe(first);
    expect(changedValidation).not.toBe(first);
    const changedSeed = fingerprintBersaTrainingStream(
      () => [example("a")], () => [example("v")], BERSA_110M_CONFIG, 16, 8,
    );
    expect(changedSeed).not.toBe(first);
  });

  it("rejects an empty training source", () => {
    expect(() => fingerprintBersaTrainingStream(
      () => [], () => [], BERSA_110M_CONFIG, 16, 7,
    )).toThrow("Training split is empty");
  });
});
