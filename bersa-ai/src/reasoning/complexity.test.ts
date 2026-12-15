import { describe, expect, it } from "vitest";
import { requiresDeepReasoning } from "./complexity";

describe("complex request routing", () => {
  it("keeps ordinary short questions on the fast path", () => {
    expect(requiresDeepReasoning("Quelle est la capitale de la RDC ?")).toBe(false);
    expect(requiresDeepReasoning("Traduis cette phrase en anglais.")).toBe(false);
  });

  it("routes explicit analytical and design requests to deeper reasoning", () => {
    expect(requiresDeepReasoning("Fais une analyse approfondie de cette réforme.")).toBe(true);
    expect(requiresDeepReasoning("Conçois une stratégie complète de lutte contre l'illettrisme.")).toBe(true);
  });

  it("detects long multi-part requests without relying on keywords", () => {
    expect(requiresDeepReasoning("Explique ce sujet. ".repeat(45))).toBe(true);
    expect(requiresDeepReasoning("Question un ? Question deux ? Question trois ?")).toBe(true);
  });

  it("does not classify an empty request as complex", () => {
    expect(requiresDeepReasoning("  ")).toBe(false);
  });
});
