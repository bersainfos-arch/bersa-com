import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverAllBersaDossierSources, discoverBersaDossierSources, BERSA_DOSSIER_SEARCH_PROFILES } from "./dossier-source-discovery";

vi.mock("../src/public-web-research", () => ({
  searchPublicWeb: vi.fn(async (query: string) => ({
    sources: [{
      title: "Étude scientifique " + query,
      url: "https://arxiv.org/document?utm_source=test#section",
      excerpt: "Notice bibliographique, contenu intégral non consulté.",
      provider: "OpenAlex",
    }, {
      title: "Étude scientifique dépôt universitaire",
      url: "https://repository.university.edu/research/paper.pdf",
      excerpt: "Recherche scientifique, science et résultats publiés.",
      provider: "OpenAlex",
    }, {
      title: "URL non sécurisée",
      url: "javascript:alert(1)",
      excerpt: "Doit être écartée.",
      provider: "OpenAlex",
    }, {
      title: "Biographie de Dominique Strauss-Kahn",
      url: "https://arxiv.org/unrelated-biography",
      excerpt: "Parcours personnel et biographie d’une personnalité publique.",
      provider: "OpenAlex",
    }],
    warnings: [],
  })),
}));
afterEach(() => vi.clearAllMocks());

describe("BERSA dossier source discovery", () => {
  it("defines a search profile for each of the ten configured dossiers", () => {
    expect(BERSA_DOSSIER_SEARCH_PROFILES).toHaveLength(10);
    expect(BERSA_DOSSIER_SEARCH_PROFILES.every((profile) => profile.queries.length > 0)).toBe(true);
  });

  it("returns candidates without asserting rights or training eligibility", async () => {
    const result = await discoverBersaDossierSources("science");
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toMatchObject({
      dossierId: "science",
      discoveryStatus: "candidate_only",
      rightsStatus: "not_assessed",
      fullTextStatus: "not_retrieved",
      trainingEligible: false,
      url: "https://arxiv.org/document",
    });
    expect(result.candidates.some((candidate) => candidate.url === "https://repository.university.edu/research/paper.pdf")).toBe(true);
  });

  it("canonicalizes tracking parameters, fragments and query ordering", async () => {
    const { searchPublicWeb } = await import("../src/public-web-research");
    vi.mocked(searchPublicWeb).mockResolvedValueOnce({
      context: "Recherche scientifique et résultats.",
      sources: [{
        title: "Étude scientifique",
        url: "https://ARXIV.ORG/paper?z=2&utm_source=mail&a=1#section",
        excerpt: "Recherche scientifique et résultats.",
        provider: "OpenAlex",
      }],
      warnings: [],
    });
    const result = await discoverBersaDossierSources("science");
    expect(result.candidates[0]?.url).toBe("https://arxiv.org/paper?a=1&z=2");
  });

  it("filters notices without topical evidence and reports the count", async () => {
    const result = await discoverBersaDossierSources("economy-development");
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.title).toContain("économie");
    expect(result.warnings.join(" ")).toContain("2 résultat(s) écarté(s)");
  });

  it("matches relevance terms as whole words instead of substrings", async () => {
    const { searchPublicWeb } = await import("../src/public-web-research");
    vi.mocked(searchPublicWeb).mockResolvedValue({
      context: "Analyse documentaire.",
      sources: [{
        title: "Flaw in the system",
        url: "https://arxiv.org/flaw",
        excerpt: "A technical review of system failures.",
        provider: "OpenAlex",
      }, {
        title: "Comparative law in public institutions",
        url: "https://arxiv.org/comparative-law",
        excerpt: "A review of court decisions.",
        provider: "OpenAlex",
      }],
      warnings: [],
    });
    const result = await discoverBersaDossierSources("law-governance");
    expect(result.candidates.map((candidate) => candidate.title))
      .toEqual(["Comparative law in public institutions"]);
  });

  it("uses the exact user query and keeps matching public results available as candidates", async () => {
    const { searchPublicWeb } = await import("../src/public-web-research");
    vi.mocked(searchPublicWeb).mockResolvedValue({ context: "", sources: [], warnings: [] });
    vi.mocked(searchPublicWeb).mockResolvedValueOnce({
      context: "Recherche ciblée.",
      sources: [{
        title: "Quantum robotics research",
        url: "https://arxiv.org/abs/2601.12345",
        excerpt: "A focused research paper about quantum robotics.",
        provider: "OpenAlex",
      }],
      warnings: [],
    });
    const result = await discoverBersaDossierSources("science", { query: "quantum robotics" });
    expect(searchPublicWeb).toHaveBeenCalledWith("quantum robotics", undefined);
    expect(searchPublicWeb).toHaveBeenCalledTimes(4);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      title: "Quantum robotics research",
      discoveryStatus: "candidate_only",
      rightsStatus: "not_assessed",
      trainingEligible: false,
    });
  });



  it("keeps a pasted public HTTPS URL as a direct result", async () => {
    const result = await discoverBersaDossierSources("general", { query: "https://example.org/paper.pdf" });
    expect(result.candidates[0]).toMatchObject({
      url: "https://example.org/paper.pdf",
      provider: "URL directe",
      discoveryStatus: "candidate_only",
      trainingEligible: false,
    });
  });

  it("rejects unknown dossiers and invalid candidate limits", async () => {
    await expect(discoverBersaDossierSources("unknown")).rejects.toThrow("Unknown BERSA");
    await expect(discoverBersaDossierSources("science", { maximumCandidates: 301 })).rejects.toThrow("maximumCandidates");
  });

  it("discovers sources dossier by dossier with bounded concurrency", async () => {
    const results = await discoverAllBersaDossierSources({ maximumCandidatesPerDossier: 2 });
    expect(results).toHaveLength(10);
    expect(results.every((result) => result.candidates.every((candidate) => candidate.trainingEligible === false))).toBe(true);
  });
});


describe("BERSA automatic dossier classification", () => {
  it("classifies legal sources from title and excerpt", async () => {
    const { classifyBersaSourceDossier } = await import("./dossier-source-discovery");
    expect(classifyBersaSourceDossier(
      "Droit congolais : Constitution et jurisprudence",
      "Analyse de la législation et de l'administration publique.",
    )).toBe("law-governance");
  });

  it("classifies mathematics sources", async () => {
    const { classifyBersaSourceDossier } = await import("./dossier-source-discovery");
    expect(classifyBersaSourceDossier(
      "Statistiques et probabilités appliquées",
      "Cours universitaire avec exercices.",
    )).toBe("mathematics");
  });

  it("keeps ambiguous or weakly described results in the general dossier", async () => {
    const { classifyBersaSourceDossier } = await import("./dossier-source-discovery");
    expect(classifyBersaSourceDossier("Rapport annuel 2026", "Publication institutionnelle.")).toBe("general");
  });
});
