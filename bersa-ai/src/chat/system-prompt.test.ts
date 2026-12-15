import { describe, expect, it } from "vitest";
import { buildChatSystemPrompt } from "./system-prompt";
import { extractExplicitMemoryInstruction } from "../local-knowledge";

describe("BERSA AI conversational instructions", () => {
  it("supports free conversation and practical guidance", () => {
    const prompt = buildChatSystemPrompt();
    expect(prompt).toContain("discuter librement de tous les aspects ordinaires de la vie");
    expect(prompt).toContain("donne des pistes concrètes");
    expect(prompt).toContain("étapes claires");
  });

  it("requires coherent multilingual responses in the user's language", () => {
    const prompt = buildChatSystemPrompt();
    expect(prompt).toContain("réponds dans cette même langue");
    expect(prompt).toContain("transitions fluides");
    expect(prompt).toContain("traductions littérales");
  });

  it("requires a final factual, logical and language-quality review", () => {
    const prompt = buildChatSystemPrompt();
    expect(prompt).toContain("CONTRÔLE QUALITÉ AVANT ENVOI");
    expect(prompt).toContain("les faits importants sont étayés");
    expect(prompt).toContain("la langue est naturelle");
  });

  it("applies logical checks without exposing private chain of thought", () => {
    const prompt = buildChatSystemPrompt();
    expect(prompt).toContain("vérifie les prémisses");
    expect(prompt).toContain("contre-arguments");
    expect(prompt).toContain("Ne révèle pas de raisonnement privé étape par étape");
  });
});

describe("explicit memory requests", () => {
  it("extracts an instruction when the user clearly asks BERSA to remember it", () => {
    expect(extractExplicitMemoryInstruction("Mémorise que je préfère les réponses en français clair.")).toEqual({
      title: "je préfère les réponses en français clair.",
      content: "je préfère les réponses en français clair.",
    });
  });

  it("recognizes remember and retain formulations", () => {
    expect(extractExplicitMemoryInstruction("Retiens que mes textes doivent être bien structurés.")).not.toBeNull();
    expect(extractExplicitMemoryInstruction("Souviens-toi de mon choix de langue : français.")).not.toBeNull();
    expect(extractExplicitMemoryInstruction("Garde en tête que je préfère les explications détaillées.")).not.toBeNull();
    expect(extractExplicitMemoryInstruction("N'oublie jamais que mes réponses doivent être en français.")).not.toBeNull();
  });

  it("does not store ordinary messages or explicit requests not to remember", () => {
    expect(extractExplicitMemoryInstruction("Bonjour, comment vas-tu ?")).toBeNull();
    expect(extractExplicitMemoryInstruction("Ne mémorise pas cette information.")).toBeNull();
    expect(extractExplicitMemoryInstruction("Ne garde en tête jamais cette information.")).toBeNull();
  });
});
