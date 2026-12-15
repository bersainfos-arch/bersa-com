import { describe, expect, it } from "vitest";
import { appendContinuationText } from "./continuation";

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
});
