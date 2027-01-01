import { describe, expect, it } from "vitest";
import { buildPaginationPlan, validatePaginationPlan, type PaginationFragment } from "@/lib/writer-pagination";
import { writerPageGeometry } from "@/lib/writer-viewport";

const fragment = (blockId: string, from: number, to: number, height: number): PaginationFragment => ({
  blockId, from, to, height, kind: "block",
});

describe("validation de la capacité physique des pages", () => {
  it("rejette une page dont plusieurs fragments dépassent ensemble la surface utile", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const capacity = geometry.contentHeight;
    const input = [
      fragment("a", 0, 1, capacity * 0.6),
      fragment("b", 1, 2, capacity * 0.6),
    ];
    const validPlan = buildPaginationPlan(input, { geometry });
    const malformedPlan = {
      ...validPlan,
      pages: [{
        index: 1,
        fragments: input,
        usedHeight: capacity * 1.2,
        overflow: false,
      }],
    };

    const validation = validatePaginationPlan(input, malformedPlan);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("page-capacity-exceeded:1");
  });

  it("rejette une hauteur de fragment modifiée après la mesure", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const input = [fragment("paragraph", 0, 1, 120)];
    const plan = buildPaginationPlan(input, { geometry });
    const alteredPlan = {
      ...plan,
      pages: plan.pages.map(page => ({
        ...page,
        fragments: page.fragments.map(item => ({ ...item, height: 40 })),
        usedHeight: 40,
      })),
    };

    const validation = validatePaginationPlan(input, alteredPlan);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("fragment-measurement-mismatch:0");
  });

  it("rejette un changement de nature du fragment après la mesure", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const input = [fragment("paragraph", 0, 1, 120)];
    const plan = buildPaginationPlan(input, { geometry });
    const alteredPlan = {
      ...plan,
      pages: plan.pages.map(page => ({
        ...page,
        fragments: page.fragments.map(item => ({ ...item, kind: "table-row" as const })),
      })),
    };

    const validation = validatePaginationPlan(input, alteredPlan);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("fragment-measurement-mismatch:0");
  });

  it("exige un indicateur de débordement pour un fragment indivisible trop haut", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const input = [fragment("image", 0, 1, geometry.contentHeight + 20)];
    const validPlan = buildPaginationPlan(input, { geometry });
    const malformedPlan = {
      ...validPlan,
      pages: validPlan.pages.map(page => ({ ...page, overflow: false })),
    };

    const validation = validatePaginationPlan(input, malformedPlan);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("page-overflow-flag-mismatch:1");
  });


  it("ne laisse pas un bloc trop haut masquer le débordement d'autres fragments", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const oversized = fragment("image", 0, 1, geometry.contentHeight + 20);
    const extra = fragment("paragraph", 1, 2, 24);
    const malformedPlan = {
      pages: [{ index: 1, fragments: [oversized, extra], usedHeight: oversized.height + extra.height, overflow: true }],
      totalHeight: oversized.height + extra.height,
      fragmentCount: 2,
      sourceRange: { from: 0, to: 2 },
      geometry,
    };

    const validation = validatePaginationPlan([oversized, extra], malformedPlan);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("page-capacity-exceeded:1");
  });

  it("accepte le débordement explicite d'un seul bloc indivisible trop haut", () => {
    const geometry = writerPageGeometry("A4", "Portrait");
    const input = [fragment("image", 0, 1, geometry.contentHeight + 20)];
    const plan = buildPaginationPlan(input, { geometry });

    expect(plan.pages[0]?.overflow).toBe(true);
    expect(validatePaginationPlan(input, plan).valid).toBe(true);
  });
});
