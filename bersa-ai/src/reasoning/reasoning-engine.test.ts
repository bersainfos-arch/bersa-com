import { describe, expect, it } from "vitest";
import { runReasoningCycle, type ReasoningStage } from "./reasoning-engine";

describe("BERSA bounded reasoning cycle", () => {
  it("uses plan and draft stages for standard questions", async () => {
    const stages: ReasoningStage[] = [];
    const result = await runReasoningCycle({
      question: "Explique la séparation des pouvoirs.",
      generate: async ({ stage }) => {
        stages.push(stage);
        return stage === "plan"
          ? JSON.stringify({ steps: ["Définir le principe", "Présenter ses effets"] })
          : "La séparation des pouvoirs organise les fonctions de l'État.";
      },
    });
    expect(stages).toEqual(["plan", "draft"]);
    expect(result.stages).toEqual(stages);
    expect(result.plan).toHaveLength(2);
    expect(result.answer).toContain("fonctions de l'État");
  });

  it("reviews and revises deep answers at most once", async () => {
    const stages: ReasoningStage[] = [];
    const result = await runReasoningCycle({
      question: "Analyse une réforme publique.",
      depth: "deep",
      generate: async ({ stage }) => {
        stages.push(stage);
        if (stage === "plan") return JSON.stringify({ steps: ["Contexte", "Effets"] });
        if (stage === "review") return JSON.stringify({ accepted: false, issues: ["Préciser les limites"] });
        if (stage === "revise") return "Réponse corrigée avec les limites.";
        return "Première réponse.";
      },
    });
    expect(stages).toEqual(["plan", "draft", "review", "revise"]);
    expect(result.answer).toBe("Réponse corrigée avec les limites.");
    expect(result.review.accepted).toBe(false);
  });

  it("does not revise when the reviewer accepts the answer", async () => {
    const stages: ReasoningStage[] = [];
    await runReasoningCycle({
      question: "Question simple.",
      depth: "deep",
      generate: async ({ stage }) => {
        stages.push(stage);
        if (stage === "plan") return "not-json";
        if (stage === "review") return JSON.stringify({ accepted: true, issues: [] });
        return "Réponse suffisante.";
      },
    });
    expect(stages).toEqual(["plan", "draft", "review"]);
  });


  it("does not silently accept a malformed quality review", async () => {
    const stages: ReasoningStage[] = [];
    const result = await runReasoningCycle({
      question: "Évalue une politique publique.",
      depth: "deep",
      generate: async ({ stage }) => {
        stages.push(stage);
        if (stage === "plan") return JSON.stringify({ steps: ["Examiner les objectifs", "Évaluer les effets"] });
        if (stage === "review") return "réponse non structurée";
        if (stage === "revise") return "Analyse corrigée avec limites explicites.";
        return "Analyse initiale.";
      },
    });
    expect(stages).toEqual(["plan", "draft", "review", "revise"]);
    expect(result.review.accepted).toBe(false);
    expect(result.review.issues[0]).toContain("vérification automatique");
    expect(result.answer).toContain("Analyse corrigée");
  });

  it("treats contradictory reviewer output as a rejection", async () => {
    const result = await runReasoningCycle({
      question: "Question de contrôle.",
      depth: "deep",
      maxRevisionPasses: 0,
      generate: async ({ stage }) => {
        if (stage === "plan") return JSON.stringify({ steps: ["Vérifier"] });
        if (stage === "review") return JSON.stringify({ accepted: true, issues: ["Une omission demeure."] });
        return "Réponse initiale.";
      },
    });
    expect(result.review.accepted).toBe(false);
    expect(result.review.issues).toEqual(["Une omission demeure."]);
    expect(result.stages).not.toContain("revise");
  });

  it("keeps the original answer if the correction pass is empty", async () => {
    const result = await runReasoningCycle({
      question: "Question complexe.",
      depth: "deep",
      generate: async ({ stage }) => {
        if (stage === "plan") return JSON.stringify({ steps: ["Analyser"] });
        if (stage === "review") return JSON.stringify({ accepted: false, issues: ["Préciser une limite."] });
        if (stage === "revise") return "   ";
        return "Réponse initiale conservée.";
      },
    });
    expect(result.answer).toBe("Réponse initiale conservée.");
    expect(result.review.accepted).toBe(false);
  });

  it("rejects empty questions and honors cancellation", async () => {
    await expect(runReasoningCycle({ question: " ", generate: async () => "" })).rejects.toThrow();
    const controller = new AbortController();
    controller.abort();
    await expect(runReasoningCycle({
      question: "Question",
      signal: controller.signal,
      generate: async () => "unused",
    })).rejects.toMatchObject({ name: "AbortError" });
  });
});
