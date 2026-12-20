import { describe, expect, it } from "vitest";
import { OPEN_ACCESS_DISCOVERY_DOMAINS, buildResearchQueries, buildSocialResearchQueries, rankResearchSources } from "./research-engine";

describe("BERSA research engine planning", () => {
  it("builds bounded public social-network searches without implying private access", () => {
    const queries = buildSocialResearchQueries("intelligence artificielle en RDC");
    expect(queries).toHaveLength(3);
    expect(queries[0]).toContain("site:reddit.com");
    expect(queries[0]).toContain("site:youtube.com");
    expect(queries[0]).toContain("site:x.com");
    expect(queries[0]).toContain("site:twitter.com");
    expect(queries[1]).toContain("site:facebook.com");
    expect(queries[1]).toContain("site:instagram.com");
    expect(queries[1]).toContain("site:tiktok.com");
    expect(queries[1]).toContain("site:linkedin.com");
    expect(queries[2]).toContain("site:reddit.com");
    expect(queries[2]).toContain("site:quora.com");
    expect(queries[2]).toContain("site:stackexchange.com");
    expect(buildSocialResearchQueries("IA")).toEqual([]);
  });

  it("creates distinct legal research angles", () => {
    const queries = buildResearchQueries("La responsabilité pénale en RDC");
    expect(queries).toHaveLength(14);
    expect(queries[1]).toContain("jurisprudence");
    expect(queries[2]).toContain("Journal officiel");
    expect(queries[2]).toContain("site:journalofficiel.cd");
    expect(queries[2]).toContain("site:assemblee-nationale.cd");
    expect(queries[3]).toContain("site:icc-cpi.int");
    expect(queries[3]).toContain("analyse comparative");
    expect(queries[4]).toContain(String(new Date().getUTCFullYear()));
  });
  it("creates scientific research angles for academic questions", () => {
    const queries = buildResearchQueries("Étude scientifique sur l'intelligence artificielle");
    expect(queries[1]).toContain("DOI");
    expect(queries[1]).toContain("site:pubmed.ncbi.nlm.nih.gov");
    expect(queries[1]).toContain("site:recol.cd");
    expect(queries[2]).toContain("site:who.int");
    expect(queries[2]).toContain("rapport institutionnel");
    expect(queries[3]).toContain("recherche universitaire");
    expect(queries[3]).toContain("site:csnrdc.net");
    expect(queries[4]).toContain("publication récente");
  });
  it("searches institutional websites and online publications, not only downloadable files", () => {
    const queries = buildResearchQueries("publication scientifique et informations en RDC");
    expect(queries.some((query) => query.includes("site officiel") && query.includes("article en ligne"))).toBe(true);
    expect(queries.some((query) => query.includes("site:journalofficiel.cd") && query.includes("site:radiookapi.net"))).toBe(true);
    expect(queries.some((query) => query.includes("article scientifique") && query.includes("site:ajol.info"))).toBe(true);
    expect(queries.some((query) => query.includes("document PDF"))).toBe(true);
    expect(queries.some((query) => query.includes("site:medium.com") && query.includes("site:radiookapi.net"))).toBe(true);
    expect(queries.some((query) => query.includes("site:reddit.com") && query.includes("site:quora.com"))).toBe(true);
  });

  it("adds the current year to time-sensitive searches", () => {
    const queries = buildResearchQueries("Dernières statistiques de la population en RDC");
    expect(queries.length).toBe(14);
    expect(queries[1]).toContain("site:unstats.un.org");
    expect(queries[2]).toContain("site:ins.gouv.cd");
    expect(queries[2]).toContain("site:nsdp.bcc.cd");
    expect(queries[4]).toContain(String(new Date().getUTCFullYear()));
  });

  it("registers more than fifty public repository domains for open-document discovery", () => {
    expect(OPEN_ACCESS_DISCOVERY_DOMAINS.length).toBeGreaterThan(50);
    const queries = buildResearchQueries("étude scientifique");
    const domainQueries = queries.filter((query) => query.includes("site:"));
    expect(domainQueries.length).toBeGreaterThanOrEqual(6);
    expect(domainQueries.join(" ")).toContain("site:repository.uwc.ac.za");
    expect(domainQueries.join(" ")).toContain("site:wikisource.org");
  });

  it("includes more than ten free repositories and institutional document libraries", () => {
    const queries = buildResearchQueries("étude scientifique");
    const combined = queries.join(" ");
    for (const domain of ["doaj.org", "ajol.info", "hal.science", "openaire.eu", "zenodo.org", "archive.org", "openknowledge.worldbank.org", "documents.worldbank.org", "unesdoc.unesco.org", "iris.who.int", "fao.org", "unicef.org", "digitallibrary.un.org"]) {
      expect(combined).toContain("site:" + domain);
    }
  });

  it("prefers newer evidence for current-events questions without overriding source authority", () => {
    const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const old = new Date(Date.now() - 500 * 86_400_000).toISOString();
    const sources = [
      { title: "Old update", url: "https://example.com/old", excerpt: "actualité situation actuelle", provider: "Bing" as const, publishedAt: old },
      { title: "Recent update", url: "https://example.net/new", excerpt: "actualité situation actuelle", provider: "Bing" as const, publishedAt: recent },
    ];
    const ranked = rankResearchSources(sources, "actualité situation actuelle");
    expect(ranked[0]?.title).toBe("Recent update");
  });
  it("accepts Google News evidence and preserves its publication date", () => {
    const source = {
      title: "Google News report",
      url: "https://news.google.com/rss/articles/example",
      excerpt: "actualité récente en RDC",
      provider: "Google News" as const,
      publishedAt: new Date().toISOString(),
    };
    const ranked = rankResearchSources([source], "actualité récente en RDC");
    expect(ranked[0]?.provider).toBe("Google News");
    expect(ranked[0]?.publishedAt).toBe(source.publishedAt);
  });
  it("returns one result per domain before allowing a second result from the same domain", () => {
    const sources = [
      { title: "Example A", url: "https://same.example/a", excerpt: "information pertinente", provider: "Bing" as const },
      { title: "Example B", url: "https://same.example/b", excerpt: "information pertinente", provider: "Bing" as const },
      { title: "Other", url: "https://other.example/a", excerpt: "information pertinente", provider: "Google" as const },
    ];
    const ranked = rankResearchSources(sources, "information pertinente", 3);
    expect(new URL(ranked[0]!.url).hostname).not.toBe(new URL(ranked[1]!.url).hostname);
    expect(ranked).toHaveLength(3);
  });

  it("reserves result slots for scholarly text, news, Wikipedia and public discussions", () => {
    const sources = [
      ...Array.from({ length: 8 }, (_, index) => ({ title: "Institution " + index, url: "https://agency" + index + ".gov/report", excerpt: "intelligence artificielle recherche", provider: "Google" as const })),
      { title: "Academic abstract", url: "https://openalex.org/W123", excerpt: "intelligence artificielle recherche abstract", provider: "OpenAlex" as const, contentFetched: true },
      { title: "News article", url: "https://radiookapi.net/article", excerpt: "intelligence artificielle recherche", provider: "GDELT" as const },
      { title: "Wikipedia article", url: "https://fr.wikipedia.org/wiki/Intelligence_artificielle", excerpt: "intelligence artificielle recherche", provider: "Wikimedia" as const, contentFetched: true },
      { title: "Public discussion", url: "https://www.reddit.com/r/example/comments/1", excerpt: "intelligence artificielle recherche", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "intelligence artificielle recherche", 12);
    expect(ranked.some((source) => source.url.includes("openalex.org"))).toBe(true);
    expect(ranked.some((source) => source.url.includes("radiookapi.net"))).toBe(true);
    expect(ranked.some((source) => source.url.includes("wikipedia.org"))).toBe(true);
    expect(ranked.some((source) => source.url.includes("reddit.com"))).toBe(true);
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
  it("prioritizes primary Congolese legal institutions over secondary repositories", () => {
    const sources = [
      { title: "Commentaire juridique", url: "https://droitcongolais.info/article", excerpt: "responsabilité pénale RDC", provider: "Bing" as const },
      { title: "Décision constitutionnelle", url: "https://courconstitutionnelle.cd/decision", excerpt: "responsabilité pénale RDC", provider: "Bing" as const },
      { title: "Texte juridique", url: "https://www.leganet.cd/Legislation", excerpt: "responsabilité pénale RDC", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "responsabilité pénale en RDC");
    expect(ranked[0]?.url).toContain("courconstitutionnelle.cd");
  });
  it("prioritizes indexed scientific literature without treating metadata as the full article", () => {
    const sources = [
      { title: "General overview", url: "https://example.com/research", excerpt: "étude scientifique santé", provider: "Bing" as const },
      { title: "Biomedical record", url: "https://pubmed.ncbi.nlm.nih.gov/12345/", excerpt: "étude scientifique santé", provider: "Bing" as const },
      { title: "DOI metadata", url: "https://doi.org/10.1000/example", excerpt: "étude scientifique santé", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "étude scientifique sur la santé");
    expect(ranked[0]?.url).toContain("pubmed.ncbi.nlm.nih.gov");
  });

  it("ranks verified downloadable documents above catalogue-only notices", () => {
    const sources = [
      { title: "Catalogue notice", url: "https://crossref.org/record", excerpt: "Référence bibliographique", provider: "Crossref" as const, downloadable: false },
      { title: "Open PDF", url: "https://zenodo.org/records/123/files/report.pdf", excerpt: "Document intégral", provider: "Zenodo" as const, downloadable: true },
    ];
    const ranked = rankResearchSources(sources, "document recherche scientifique");
    expect(ranked[0]?.title).toBe("Open PDF");
  });

  it("prioritizes substantive Web pages over bare PDF links when authority and relevance are comparable", () => {
    const sources = [
      { title: "Direct PDF", url: "https://example.org/report.pdf", excerpt: "Fichier intégral", provider: "Google Documents" as const, downloadable: true },
      { title: "Full publication page", url: "https://example.net/publication", excerpt: "Texte intégral de la publication avec analyse, contexte, résultats et informations détaillées sur le sujet recherché.", provider: "Google" as const, contentFetched: true },
    ];
    const ranked = rankResearchSources(sources, "publication informations sujet recherché");
    expect(ranked[0]?.title).toBe("Full publication page");
  });

  it("deduplicates equivalent URLs while preserving the richer excerpt", () => {
    const sources = [
      { title: "Short", url: "https://www.example.com/report?utm_source=google#section", excerpt: "Résumé bref", provider: "Bing" as const },
      { title: "Full", url: "https://example.com/report", excerpt: "Résumé beaucoup plus détaillé du document consulté", provider: "Google" as const },
    ];
    const ranked = rankResearchSources(sources, "document consulté");
    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.title).toBe("Full");
  });
  it("preserves a direct document link when a richer duplicate search result exists", () => {
    const sources = [
      { title: "Direct PDF", url: "https://repository.example.org/report.pdf", excerpt: "Fichier PDF direct", provider: "Google Documents" as const, downloadable: true },
      { title: "Richer record", url: "https://repository.example.org/report.pdf?utm_source=search", excerpt: "Notice beaucoup plus détaillée du document", provider: "Bing" as const, downloadable: false },
    ];
    const ranked = rankResearchSources(sources, "rapport document");
    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.downloadable).toBe(true);
    expect(ranked[0]?.provider).toBe("Google Documents");
  });

  it("preserves open-access metadata when a duplicate result has a richer excerpt", () => {
    const sources = [
      { title: "Open record", url: "https://repository.example.org/article", excerpt: "Short", provider: "OpenAlex" as const, downloadable: true, openAccess: true },
      { title: "Richer record", url: "https://repository.example.org/article?utm_source=search", excerpt: "A longer and more detailed bibliographic abstract for the same publication.", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "publication research");
    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.openAccess).toBe(true);
    expect(ranked[0]?.downloadable).toBe(true);
  });

  it("rejects non-web and credential-bearing source URLs", () => {
    const sources = [
      { title: "Local", url: "file:///etc/passwd", excerpt: "information utile", provider: "Bing" as const },
      { title: "Credentials", url: "https://user:pass@example.com/article", excerpt: "information utile", provider: "Bing" as const },
      { title: "Valid", url: "https://example.org/article", excerpt: "information utile", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "information utile");
    expect(ranked.map((source) => source.title)).toEqual(["Valid"]);
  });
  it("keeps publisher directory records behind substantive evidence", () => {
    const sources = [
      { title: "Publisher directory result", url: "https://api.crossref.org/members/123", excerpt: "Organisation membre éditeur scientifique", provider: "Crossref Members" as const },
      { title: "Official research report", url: "https://www.un.org/report", excerpt: "Rapport institutionnel sur le sujet recherché", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "rapport institutionnel sujet recherché");
    expect(ranked[0]?.title).toBe("Official research report");
    expect(ranked.some((source) => source.title === "Publisher directory result")).toBe(true);
  });

  it("prioritizes verified Congolese statistical sources for data questions", () => {
    const sources = [
      { title: "General statistics", url: "https://example.com/data", excerpt: "statistiques population RDC", provider: "Bing" as const },
      { title: "INS official data", url: "https://ins.gouv.cd/portail-statistique", excerpt: "statistiques population RDC", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "statistiques de la population en RDC");
    expect(ranked[0]?.url).toContain("ins.gouv.cd");
  });

  it("keeps public social posts below official and scholarly evidence", () => {
    const sources = [
      { title: "Social discussion", url: "https://www.reddit.com/r/example/comments/1", excerpt: "intelligence artificielle RDC", provider: "Bing" as const },
      { title: "Official report", url: "https://www.un.org/report", excerpt: "intelligence artificielle RDC", provider: "Bing" as const },
    ];
    const ranked = rankResearchSources(sources, "intelligence artificielle RDC");
    expect(ranked[0]?.title).toBe("Official report");
    expect(ranked.some((source) => source.title === "Social discussion")).toBe(true);
  });

  it("can return more than thirty distinct public sources when requested", () => {
    const sources = Array.from({ length: 45 }, (_, index) => ({
      title: "Public source " + index,
      url: "https://repository" + index + ".example.org/document-" + index,
      excerpt: "Open research source with relevant information",
      provider: "Bing" as const,
    }));
    const ranked = rankResearchSources(sources, "research information", 60);
    expect(ranked).toHaveLength(45);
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
