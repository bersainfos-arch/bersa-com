/**
 * BERSA AI public web research — multi-engine, read-only retrieval.
 * Uses DuckDuckGo, Bing, Wikimedia and Crossref public endpoints; network access is required.
 */
import { rankResearchSources } from "./research/research-engine";
export interface ResearchSource {
  title: string;
  url: string;
  excerpt: string;
  provider: "Wikimedia" | "Crossref" | "DuckDuckGo" | "Bing";
}

export interface ResearchResult {
  context: string;
  sources: ResearchSource[];
  warnings: string[];
  googleSearchUrl?: string;
}

type WikiResponse = {
  query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
};
type CrossrefResponse = {
  message?: { items?: Array<{
    title?: string[];
    URL?: string;
    DOI?: string;
    abstract?: string;
    published?: { "date-parts"?: number[][] };
    author?: Array<{ family?: string; given?: string }>;
  }> };
};

function cleanText(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
}

async function searchWikipedia(query: string, signal?: AbortSignal): Promise<ResearchSource[]> {
  const url = new URL("https://fr.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query", list: "search", srsearch: query, srlimit: "5",
    format: "json", origin: "*",
  }).toString();
  const response = await fetch(url, { ...(signal ? { signal } : {}), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Wikimedia HTTP " + response.status);
  const data = await response.json() as WikiResponse;
  return (data.query?.search ?? []).map((item) => ({
    title: item.title,
    url: "https://fr.wikipedia.org/?curid=" + item.pageid,
    excerpt: cleanText(item.snippet).slice(0, 700),
    provider: "Wikimedia" as const,
  }));
}

async function searchCrossref(query: string, signal?: AbortSignal): Promise<ResearchSource[]> {
  const url = new URL("https://api.crossref.org/works");
  url.search = new URLSearchParams({ query, rows: "5", select: "title,URL,DOI,abstract,published,author" }).toString();
  const response = await fetch(url, { ...(signal ? { signal } : {}), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Crossref HTTP " + response.status);
  const data = await response.json() as CrossrefResponse;
  return (data.message?.items ?? []).flatMap((item) => {
    const title = item.title?.[0]?.trim();
    const link = item.URL || (item.DOI ? "https://doi.org/" + item.DOI : "");
    if (!title || !link) return [];
    const authors = (item.author ?? []).slice(0, 3).map((author) => [author.given, author.family].filter(Boolean).join(" ")).join(", ");
    const year = item.published?.["date-parts"]?.[0]?.[0];
    const excerpt = [authors, year ? String(year) : "", item.abstract ? cleanText(item.abstract).slice(0, 650) : ""].filter(Boolean).join(" · ");
    return [{ title, url: link, excerpt, provider: "Crossref" as const }];
  });
}

type WorkerSearchResponse = { sources?: ResearchSource[]; warnings?: string[]; googleSearchUrl?: string };

async function searchGeneralWeb(query: string, signal?: AbortSignal): Promise<WorkerSearchResponse> {
  const response = await fetch("/api/bersa-ai/research", {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query }), ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error("Recherche Web HTTP " + response.status);
  return await response.json() as WorkerSearchResponse;
}
export async function searchPublicWeb(query: string, signal?: AbortSignal): Promise<ResearchResult> {
  const normalized = query.trim().slice(0, 240);
  if (normalized.length < 3) return { context: "", sources: [], warnings: ["La recherche nécessite au moins trois caractères."] };
  const settled = await Promise.allSettled([
    searchGeneralWeb(normalized, signal),
    searchWikipedia(normalized, signal),
    searchCrossref(normalized, signal),
  ]);
  if (signal?.aborted) throw new DOMException("Recherche annulée", "AbortError");
  const webResult = settled[0]?.status === "fulfilled" ? settled[0].value : null;
  const sources = [
    ...(webResult?.sources ?? []),
    ...(settled[1]?.status === "fulfilled" ? settled[1].value : []),
    ...(settled[2]?.status === "fulfilled" ? settled[2].value : []),
  ];
  const warnings = [
    ...(webResult?.warnings ?? []),
    ...settled.slice(1).flatMap((result) => result.status === "rejected" ? [result.reason instanceof Error ? result.reason.message : "Une source publique est momentanément indisponible."] : []),
    ...(settled[0]?.status === "rejected" ? ["La recherche Web générale est momentanément indisponible."] : []),
  ];
  const unique = rankResearchSources(sources, normalized, 12);
  const context = unique.length
    ? "\n\nRÉSULTATS DE RECHERCHE INTERNET (extraits de sources publiques, à vérifier) :\n" +
      unique.map((source, index) => `[SOURCE ${index + 1}] ${source.title}\nOrigine : ${source.provider}\nURL : ${source.url}\nExtrait : ${source.excerpt}`).join("\n\n") +
      "\n\nConsignes : utilise uniquement les sources réellement pertinentes, indique les références sous forme [1], [2] dans la réponse. Les URL exactes seront ajoutées automatiquement à la fin de la réponse. Distingue les extraits consultés de tes connaissances. Si les résultats ne suffisent pas, dis-le clairement."
    : "\n\nLa recherche Internet n'a fourni aucune source exploitable. Ne prétends pas avoir vérifié les faits en ligne.";
  const googleLink = webResult?.googleSearchUrl ? "\nLien de recherche Google complémentaire : " + webResult.googleSearchUrl : "";
  return { context: context + googleLink, sources: unique, warnings, ...(webResult?.googleSearchUrl ? { googleSearchUrl: webResult.googleSearchUrl } : {}) };
}
