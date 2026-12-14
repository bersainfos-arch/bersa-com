import { describe, expect, it } from "vitest";
import {
  buildPlanGenerationPrompt,
  createDraftCheckpoint,
  getWritingProgress,
  parseGeneratedPlan,
} from "./workflow";

describe("BERSA AI local writing workflow", () => {
  it("parses a structured JSON plan and preserves hierarchy", () => {
    const plan = parseGeneratedPlan(JSON.stringify({
      sections: [
        { title: "Introduction générale", level: 1 },
        { title: "Cadre conceptuel", level: 1 },
        { title: "Définitions", level: 2 },
        { title: "Conclusion générale", level: 1 },
      ],
    }));

    expect(plan).toHaveLength(4);
    expect(plan[2]?.level).toBe(2);
    expect(plan.map((section) => section.order)).toEqual([0, 1, 2, 3]);
  });

  it("falls back to Markdown headings when JSON is unavailable", () => {
    const plan = parseGeneratedPlan("## Introduction\n### Définition\n## Conclusion");
    expect(plan.map((section) => section.title)).toEqual([
      "Introduction",
      "Définition",
      "Conclusion",
    ]);
    expect(plan[1]?.level).toBe(3);
  });

  it("rejects an empty or unusably short plan", () => {
    expect(() => parseGeneratedPlan('{"sections":[]}')).toThrow();
    expect(() => parseGeneratedPlan("Une réponse sans titres")).toThrow();
  });

  it("creates a checkpoint and reports exact progress from saved sections", () => {
    const plan = parseGeneratedPlan(JSON.stringify({
      sections: [
        { title: "Introduction", level: 1 },
        { title: "Développement", level: 1 },
      ],
    }));
    const checkpoint = createDraftCheckpoint("test-document", plan, 1000);
    expect(getWritingProgress(checkpoint)).toMatchObject({
      totalSections: 2,
      completedSections: 0,
      remainingSections: 2,
      totalWords: 0,
      targetWords: 1000,
      completion: 0,
      text: "",
    });
  });

  it("includes the exact subject and target in the plan prompt", () => {
    const prompt = buildPlanGenerationPrompt({
      subject: "La responsabilité pénale",
      kind: "memoire",
      targetWords: 4200,
    });
    expect(prompt).toContain("La responsabilité pénale");
    expect(prompt).toContain("4200 mots");
  });
});
