import { describe, expect, it } from "vitest";
import { DEFAULT_LOCAL_BERSA_MODEL, LOCAL_BERSA_MODELS } from "./browser-engine";

describe("BERSA AI local model profiles", () => {
  it("offers a lightweight model and a balanced model", () => {
    expect(LOCAL_BERSA_MODELS.map((model) => model.id)).toEqual([
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    ]);
  });

  it("keeps the lightweight 0.5B model as the default for compatible mobile devices", () => {
    expect(LOCAL_BERSA_MODELS.some((model) => model.id === DEFAULT_LOCAL_BERSA_MODEL)).toBe(true);
    expect(DEFAULT_LOCAL_BERSA_MODEL).toBe("Qwen2.5-0.5B-Instruct-q4f16_1-MLC");
  });

  it("provides an estimated download size and guidance for each model", () => {
    for (const model of LOCAL_BERSA_MODELS) {
      expect(model.estimatedMemory.length).toBeGreaterThan(0);
      expect(model.description.length).toBeGreaterThan(0);
    }
  });
});