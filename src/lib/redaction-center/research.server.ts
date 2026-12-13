// Public scholarly metadata from Crossref; metadata is not proof that the full text was consulted.
export interface ResearchSource {
  title: string;
  authors: string;
  year: string;
  url: string;
  publisher: string;
  journal?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  type?: string;
  origin?: 'crossref' | 'google' | 'google-query';
  domain?: string;
}

type CrossrefItem = {
  DOI?: string;
  title?: string[];
  author?: { given?: string; family?: string }[];
  published?: { "date-parts"?: number[][] };
  publisher?: string;
  "container-title"?: string[];
  volume?: string;
  issue?: string;
  page?: string;
  type?: string;
};

export async function researchSources(query: string, signal: AbortSignal): Promise<ResearchSource[]> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    const url = new URL("https://api.crossref.org/works");
    url.searchParams.set("query.bibliographic", query.slice(0, 500));
    url.searchParams.set("rows", "8");
    url.searchParams.set("select", "DOI,title,author,published,publisher,container-title,volume,issue,page,type");

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "BERSA-AcademicWriter/1.0 (mailto:contact@bersa.com)",
      },
    });
    if (!response.ok) return [];

    const data = (await response.json()) as { message?: { items?: CrossrefItem[] } };
    return (data.message?.items ?? [])
      .filter((item) => item.DOI && item.title?.[0])
      .map((item) => ({
        title: item.title?.[0] ?? "",
        authors: (item.author ?? [])
          .map((author) => [author.given, author.family].filter(Boolean).join(" "))
          .filter(Boolean)
          .join(", "),
        year: String(item.published?.["date-parts"]?.[0]?.[0] ?? ""),
        url: `https://doi.org/${encodeURIComponent(item.DOI ?? "")}`,
        publisher: item.publisher ?? "",
        journal: item["container-title"]?.[0] ?? "",
        volume: item.volume ?? "",
        issue: item.issue ?? "",
        pages: item.page ?? "",
        doi: item.DOI ?? "",
        type: item.type ?? "",
        origin: "crossref",
      }));
  } catch {
    // La recherche reste facultative : aucune indisponibilité ne bloque le plan ou la rédaction.
    return [];
  } finally {
    clearTimeout(timeoutId);
    signal.removeEventListener("abort", onAbort);
  }
}
