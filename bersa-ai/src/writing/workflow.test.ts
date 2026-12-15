import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-bersa-access-token" } },
        error: null,
      }),
    },
  },
}));

afterEach(() => { vi.unstubAllGlobals(); });
import {
  buildPlanGenerationPrompt,
  createDraftCheckpoint,
  draftNextHostedSection,
  generateHostedPlan,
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

  it("continues a section automatically after the private model reaches its output limit", async () => {
    const plan = parseGeneratedPlan(JSON.stringify({
      sections: [
        { title: "Introduction générale", level: 1 },
        { title: "Développement", level: 1 },
      ],
    }));
    const checkpoint = createDraftCheckpoint("continuation-test", plan, 1000);
    const first = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"response":"Premier passage du texte."}\n\n' +
          'data: {"error":"La génération a atteint sa limite de sortie. La section doit être poursuivie avant validation."}\n\n' +
          'data: [DONE]\n\n',
        ));
        controller.close();
      },
    });
    const second = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Suite du texte et fin de la rubrique."}\n\n' + 'data: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(first, { status: 200, headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(new Response(second, { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await draftNextHostedSection(checkpoint, {
      subject: "Étude scientifique BERSA",
      kind: "memoire",
      targetWords: 1000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result?.sectionText).toContain("Premier passage du texte.");
    expect(result?.sectionText).toContain("Suite du texte et fin de la rubrique.");
    expect(result?.checkpoint.completedSectionIds).toContain(plan[0]?.id);
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body)) as {
      messages: Array<{ content: string }>;
    };
    expect(secondBody.messages[0]?.content).toContain("Premier passage du texte.");
    expect(secondBody.messages[0]?.content).toContain("Ne le réécris pas");
  });

  it("resumes a very long saved section with bounded model context without losing its local prefix", async () => {
    const plan = parseGeneratedPlan(JSON.stringify({
      sections: [
        { title: "Introduction générale", level: 1 },
        { title: "Développement", level: 1 },
      ],
    }));
    const checkpoint = createDraftCheckpoint("long-resume-test", plan, 1000);
    const savedPrefix = "MARQUEUR_DEBUT_NE_PAS_TRANSMETTRE_9F2A. " + "Texte antérieur conservé. ".repeat(1200);
    const resumedCheckpoint = {
      ...checkpoint,
      sectionDrafts: { [plan[0]!.id]: savedPrefix },
      activeSectionId: plan[0]!.id,
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"response":"Continuation finale."}\n\n' + 'data: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await draftNextHostedSection(resumedCheckpoint, {
      subject: "Étude scientifique BERSA",
      kind: "memoire",
      targetWords: 1000,
    });

    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as {
      messages: Array<{ content: string }>;
    };
    expect(body.messages[0]?.content.length).toBeLessThan(30_000);
    expect(body.messages[0]?.content).toContain("Le texte complet reste sauvegardé");
    expect(body.messages[0]?.content).not.toContain(savedPrefix.slice(0, 2_000));
    expect(result?.sectionText?.trimEnd()).toContain(savedPrefix.trimEnd());
    expect(result?.sectionText).toContain("Continuation finale.");
  });

  it("scales the plan output budget for the maximum document size", async () => {
    const sections = Array.from({ length: 108 }, (_, index) => ({
      title: index === 0 ? "Introduction générale" : "Rubrique scientifique " + (index + 1),
      level: 1,
    }));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          'data: {"response":' + JSON.stringify(JSON.stringify({ sections })) + '}\n\n' + 'data: [DONE]\n\n',
        ));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const plan = await generateHostedPlan({
      subject: "Recherche scientifique BERSA",
      kind: "these",
      targetWords: 150_000,
    });
    expect(plan).toHaveLength(108);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({ maxTokens: 3456, temperature: 0.25 });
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
