import { describe, expect, it } from "vitest";
import { calculateExplicitRequest } from "./calculator";

describe("BERSA AI local calculator", () => {
  it("calculates basic operations and decimal commas", () => {
    expect(calculateExplicitRequest("Calcule 12 + 8 × 2")).toContain("12 + 8 × 2 = 28");
    expect(calculateExplicitRequest("Calcule 2,5 + 1,25")).toContain("2,5 + 1,25 = 3,75");
  });

  it("respects parentheses, powers and unary signs", () => {
    expect(calculateExplicitRequest("Calcule (2 + 3)^2")).toContain("= 25");
    expect(calculateExplicitRequest("Calcule -4 * 3")).toContain("= -12");
  });

  it("does not interpret ordinary questions as calculations", () => {
    expect(calculateExplicitRequest("Explique-moi les mathématiques")).toBeNull();
    expect(calculateExplicitRequest("2 + 2")).toBeNull();
  });

  it("rejects unsupported syntax and reports division by zero", () => {
    expect(calculateExplicitRequest("Calcule 2 / 0")).toContain("division par zéro");
    expect(calculateExplicitRequest("Calcule 2 + alert(1)")).toBeNull();
  });
});
