import { describe, expect, it } from "vitest";
import { buildExperimentalBersaAnswer, createExperimentalBersaStreamResponse } from "./experimental-answer-engine";
describe("BERSA experimental answer engine", () => {
  it("answers greetings transparently", () => {
    const result = buildExperimentalBersaAnswer([{ role: "user", content: "Bonjour BERSA" }]);
    expect(result.mode).toBe("conversation");
    expect(result.text).toContain("Que souhaitez-vous explorer");
  });
  it("synthesizes relevant evidence without exposing source labels", () => {
    const context = [
      "DOCUMENT 1", "Titre : Gouvernance publique et administration",
      "Nature du contenu : extrait récupéré directement sur la page publique (lecture partielle)",
      "Contenu disponible : La gouvernance publique repose sur la transparence et la responsabilité des institutions. La participation citoyenne contribue au contrôle de l'action publique et à la qualité des décisions. Les politiques publiques doivent être évaluées selon des objectifs mesurables.",
    ].join("\n");
    const result = buildExperimentalBersaAnswer([{ role: "user", content: "Explique la gouvernance publique et la responsabilité des institutions." }], context);
    expect(result.mode).toBe("evidence-synthesis");
    expect(result.text).toContain("transparence");
    expect(result.text).not.toContain("[1]");
    expect(result.text).toContain("transparence");
    expect(result.text).toContain("Voici l’essentiel");
    expect(result.text).not.toContain("- La gouvernance");
  });

  it("uses the user's private BERSA library without mislabeling it as a web source", () => {
    const context = [
      "CONTEXTE DOCUMENTAIRE PERSONNEL BERSA:",
      "La responsabilité civile suppose un dommage, un fait générateur et un lien de causalité.",
    ].join("\\n");
    const result = buildExperimentalBersaAnswer([
      { role: "user", content: "Quels sont les éléments de la responsabilité civile ?" },
    ], context);
    expect(result.mode).toBe("evidence-synthesis");
    expect(result.text).toContain("responsabilité civile");
    expect(result.text).not.toContain("[Espace BERSA]");
  });

  it("resolves a short follow-up against the preceding user question", () => {
    const result = buildExperimentalBersaAnswer([
      { role: "user", content: "Explique les causes de la responsabilité civile." },
      { role: "assistant", content: "Voici les éléments principaux." },
      { role: "user", content: "Pourquoi ?" },
    ], [
      "DOCUMENT 1",
      "Titre : Responsabilité civile",
      "Contenu disponible : La responsabilité civile vise à réparer les conséquences d'un dommage causé à autrui par un fait générateur et un lien de causalité.",
    ].join("\\n"));
    expect(result.mode).toBe("evidence-synthesis");
    expect(result.text).not.toContain("[1]");
    expect(result.text).toContain("responsabilité civile");
  });

  it("uses local analysis as a distinct evidence category", () => {
    const result = buildExperimentalBersaAnswer([
      { role: "user", content: "Quel est le total des montants ?" },
    ], "ANALYSE LOCALE DES DONNÉES:\nLe total calculé des montants enregistrés dans le tableau est égal à 125.");
    expect(result.mode).toBe("evidence-synthesis");
    expect(result.text).not.toContain("[Analyse locale]");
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
