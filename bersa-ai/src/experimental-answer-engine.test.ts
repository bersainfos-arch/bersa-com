import { describe, expect, it } from "vitest";
import { buildExperimentalBersaAnswer, createExperimentalBersaStreamResponse } from "./experimental-answer-engine";
describe("BERSA experimental answer engine", () => {
  it("answers greetings transparently", () => {
    const result = buildExperimentalBersaAnswer([{ role: "user", content: "Bonjour BERSA" }]);
    expect(result.mode).toBe("conversation");
    expect(result.text).toContain("Que souhaitez-vous explorer");
  });
  it("synthesizes relevant evidence with its source number", () => {
    const context = [
      "DOCUMENT 1", "Titre : Gouvernance publique et administration",
      "Nature du contenu : extrait récupéré directement sur la page publique (lecture partielle)",
      "Contenu disponible : La gouvernance publique repose sur la transparence et la responsabilité des institutions. La participation citoyenne contribue au contrôle de l'action publique et à la qualité des décisions. Les politiques publiques doivent être évaluées selon des objectifs mesurables.",
    ].join("\n");
    const result = buildExperimentalBersaAnswer([{ role: "user", content: "Explique la gouvernance publique et la responsabilité des institutions." }], context);
    expect(result.mode).toBe("evidence-synthesis");
    expect(result.text).toContain("transparence");
    expect(result.text).toContain("[1]");
  });
  it("does not invent facts when no relevant passage exists", () => {
    const result = buildExperimentalBersaAnswer([{ role: "user", content: "Quel est le taux exact de croissance de cette province ?" }], "Aucune source exploitable.");
    expect(result.mode).toBe("insufficient-evidence");
    expect(result.text).toContain("ne suffisent pas");
  });
  it("streams through the existing SSE chat contract", async () => {
    const response = createExperimentalBersaStreamResponse([{ role: "user", content: "Bonjour" }]);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const body = await response.text();
    expect(body).toContain('"content"');
    expect(body).toContain("[DONE]");
  });
});
