import { describe, expect, it } from "vitest";
import { runToolLoop, type BersaTool } from "./tool-orchestrator";

describe("BERSA bounded tool orchestrator", () => {
  const lookup: BersaTool<{ term: string }> = {
    name: "knowledge_lookup",
    description: "Recherche dans la base de connaissances locale.",
    validate: (value): value is { term: string } =>
      !!value && typeof value === "object" &&
      typeof (value as { term?: unknown }).term === "string" &&
      (value as { term: string }).term.length <= 120,
    execute: async ({ term }) => ({ found: true, term }),
  };

  it("calls only a registered tool then returns the final answer", async () => {
    let step = 0;
    const result = await runToolLoop({
      question: "Que sait-on de la séparation des pouvoirs ?",
      systemPrompt: "Tu es BERSA.",
      tools: [lookup],
      generate: async (messages) => {
        step += 1;
        if (step === 1) return JSON.stringify({
          type: "tool_call", name: "knowledge_lookup", input: { term: "séparation des pouvoirs" },
        });
        expect(messages.some((message) => message.role === "tool")).toBe(true);
        return JSON.stringify({ type: "final", answer: "La séparation des pouvoirs..." });
      },
    });
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]?.name).toBe("knowledge_lookup");
    expect(result.answer).toContain("séparation");
  });

  it("never executes an unknown tool", async () => {
    let executions = 0;
    const result = await runToolLoop({
      question: "Question de test",
      systemPrompt: "Tu es BERSA.",
      tools: [lookup],
      generate: async (_messages) => {
        if (executions === 0) {
          executions += 1;
          return JSON.stringify({ type: "tool_call", name: "arbitrary_url_fetch", input: {} });
        }
        return JSON.stringify({ type: "final", answer: "Réponse sans outil inconnu." });
      },
    });
    expect(result.calls).toHaveLength(0);
    expect(result.answer).toContain("sans outil inconnu");
  });

  it("rejects invalid tool arguments without execution", async () => {
    let invoked = false;
    const result = await runToolLoop({
      question: "Question",
      systemPrompt: "Tu es BERSA.",
      tools: [lookup],
      generate: async (messages) => messages.some((message) => message.content.includes("paramètres"))
        ? JSON.stringify({ type: "final", answer: "Paramètres invalides, réponse prudente." })
        : JSON.stringify({ type: "tool_call", name: "knowledge_lookup", input: { term: 42 } }),
    });
    expect(invoked).toBe(false);
    expect(result.calls).toHaveLength(0);
  });

  it("converts tool failures into bounded evidence instead of aborting the whole turn", async () => {
    let step = 0;
    const failingTool: BersaTool<{ term: string }> = {
      ...lookup,
      execute: async () => { throw new Error("internal provider detail must stay hidden"); },
    };
    const result = await runToolLoop({
      question: "Recherche de test",
      systemPrompt: "Tu es BERSA.",
      tools: [failingTool],
      generate: async (messages) => {
        step += 1;
        if (step === 1) return JSON.stringify({
          type: "tool_call", name: "knowledge_lookup", input: { term: "test" },
        });
        expect(messages.some((message) =>
          message.role === "tool" && message.content.includes("momentanément indisponible")
        )).toBe(true);
        return JSON.stringify({ type: "final", answer: "La recherche est indisponible ; voici les limites." });
      },
    });
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]?.result).not.toContain("internal provider detail");
    expect(result.answer).toContain("indisponible");
  });

  it("honors cancellation before model execution", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runToolLoop({
      question: "Question",
      systemPrompt: "Tu es BERSA.",
      tools: [],
      signal: controller.signal,
      generate: async () => JSON.stringify({ type: "final", answer: "Non." }),
    })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("caps rounds and requires a final answer", async () => {
    await expect(runToolLoop({
      question: "Question",
      systemPrompt: "Tu es BERSA.",
      tools: [],
      maxRounds: 1,
      generate: async () => JSON.stringify({ type: "tool_call", name: "missing_tool", input: {} }),
    })).rejects.toThrow("réponse finale");
  });
});
