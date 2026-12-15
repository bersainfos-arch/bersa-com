import { describe, expect, it } from "vitest";
import { buildResearchQueries, rankResearchSources } from "./research-engine";

describe("BERSA research engine planning", () => {
  it("creates distinct legal research angles", () => {
    const queries = buildResearchQueries("La responsabilité pénale en RDC");
    expect(queries).toHaveLength(3);
    expect(queries[1]).toContain("jurisprudence");
    expect(queries[2]).toContain("Journal officiel");
  });
  it("creates scientific research angles for academic questions", () => {
    const queries = buildResearchQueries("Étude scientifique sur l'intelligence artificielle");
    expect(queries[1]).toContain("DOI");
    expect(queries[2]).toContain("rapport institutionnel");
  });
  it("ranks official and scholarly sources above general encyclopedias", () => {
    const sources = [
      { title: "Overview", url: "https://fr.wikipedia.org/wiki/Test", excerpt: "RDC responsabilité pénale", provider: "DuckDuckGo" as const },
      { title: "Official report", url: "https://www.un.org/report", excerpt: "RDC responsabilité pénale", provider: "Bing" as const },
      { title: "Academic article", url: "https://doi.org/10.1000/example", excerpt: "RDC responsabilité pénale", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "responsabilité pénale RDC");
    expect(ranked[0]?.url).toBe("https://www.un.org/report");
    expect(ranked.some((source) => source.url.includes("wikipedia.org"))).toBe(true);
  });
  it("deduplicates URLs and limits duplicate domains", () => {
    const sources = Array.from({ length: 5 }, (_, index) => ({
      title: "Result " + index, url: "https://example.com/page-" + index,
      excerpt: "Useful information", provider: "Bing" as const,
    }));
    const ranked = rankResearchSources([...sources, sources[0]!], "information", 12);
    expect(ranked).toHaveLength(2);
  });
});
