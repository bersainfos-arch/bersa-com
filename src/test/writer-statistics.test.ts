import { describe, expect, it } from "vitest";
import { countWriterWords } from "@/lib/writer-statistics";

describe("statistiques de BERSA Writer", () => {
  it("compte les mots accentués, apostrophes et mots composés", () => {
    expect(countWriterWords("L’Afrique, l'édition franco-congolaise — 2026 !")).toBe(4);
  });

  it("ignore les espaces et la ponctuation isolée", () => {
    expect(countWriterWords("  Bonjour\n\tle monde…  ")).toBe(3);
    expect(countWriterWords("   — … ! ")).toBe(0);
  });
});
