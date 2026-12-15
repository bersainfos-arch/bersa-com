import { describe, expect, it } from "vitest";
import { appendContinuationText, buildContinuationMessages } from "./continuation";

describe("BERSA response continuation", () => {
  it("appends new text without repeating an exact overlap at the boundary", () => {
    expect(appendContinuationText("La première phrase se termine ici.", "ici. La suite commence."))
      .toBe("La première phrase se termine ici. La suite commence.");
  });

  it("preserves the existing answer when no continuation has arrived", () => {
    expect(appendContinuationText("Texte déjà reçu.", "")).toBe("Texte déjà reçu.");
  });

  it("separates continuation text when the model starts without whitespace", () => {
    expect(appendContinuationText("Dernier mot", "Suite")).toBe("Dernier mot\nSuite");
  });

  it("does not alter a continuation that already begins with whitespace", () => {
    expect(appendContinuationText("Dernier mot", " et la suite")).toBe("Dernier mot et la suite");
  });

  it("builds a continuation request with the original prompt and partial answer in order", () => {
    const messages = buildContinuationMessages([
      { role: "user", content: "Explique le sujet initial." },
      { role: "assistant", content: "Première partie conservée." },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toEqual({ role: "user", content: "Explique le sujet initial." });
    expect(messages[1]).toEqual({ role: "assistant", content: "Première partie conservée." });
    expect(messages[2]?.role).toBe("user");
    expect(messages[2]?.content).toContain("Poursuis directement");
    expect(messages[2]?.content).toContain("\n");
    expect(messages[2]?.content).toContain("Ne répète ni ne résume");
  });
});
