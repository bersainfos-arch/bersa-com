/** Search-query planning and source ranking shared by BERSA AI research routes. */
export type ResearchProvider = "DuckDuckGo" | "Bing";
export interface RankedResearchSource {
  title: string;
  url: string;
  excerpt: string;
  provider: ResearchProvider | "Wikimedia" | "Crossref";
}
const LEGAL_TERMS = /droit|jurid|loi|code|constitution|jurisprudence|tribunal|cour|cpi|ohada|rdc|congo|décret|arrêté|ordonnance|législation/i;
const SCIENTIFIC_TERMS = /étude|recherche|scientifique|mémoire|thèse|article|publication|revue|statistique|donnée|santé|économie|climat|intelligence artificielle|science/i;

/** Creates a small set of complementary searches instead of repeating the same query. */
export function buildResearchQueries(query: string): string[] {
  const normalized = query.trim().replace(/\\s+/g, " ").slice(0, 240);
  if (!normalized) return [];
  const primary = normalized;
  if (LEGAL_TERMS.test(normalized)) {
    return [
      primary,
      primary + " texte officiel loi décision jurisprudence source primaire",
      primary + " RDC Journal officiel doctrine universitaire commentaire",
    ];
  }
  if (SCIENTIFIC_TERMS.test(normalized)) {
    return [
      primary,
      primary + " revue scientifique article recherche DOI",
      primary + " rapport institutionnel données étude systématique",
    ];
  }
  return [
    primary,
    primary + " source officielle rapport institutionnel",
    primary + " analyse recherche étude données fiables",
  ];
}

function domainOf(rawUrl: string): string {
  try { return new URL(rawUrl).hostname.toLowerCase().replace(/^www\\./, ""); }
  catch { return ""; }
}
function isDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith("." + domain);
}

/** Higher scores are reserved for identifiable primary authorities, not generic TLDs. */
function authorityScore(host: string, query: string): number {
  if (!host) return 0;
  const legal = LEGAL_TERMS.test(query);
  const scientific = SCIENTIFIC_TERMS.test(query);

  const primaryLegalAuthorities = [
    "icc-cpi.int", "icj-cij.org", "echr.coe.int", "curia.europa.eu",
    "courconstitutionnelle.cd", "justice.gouv.cd", "presidence.cd",
    "assemblee-nationale.cd", "senat.cd", "journalofficiel.cd",
    "ohada.org", "african-court.org", "achpr.au.int",
  ];
  if (primaryLegalAuthorities.some((domain) => isDomain(host, domain))) return 10;
  if (["un.org", "treaties.un.org", "ohchr.org", "au.int"].some((domain) => isDomain(host, domain))) return legal ? 10 : 9;

  if (["pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov", "who.int"].some((domain) => isDomain(host, domain))) return scientific ? 10 : 9;
  if (["doi.org", "crossref.org"].some((domain) => isDomain(host, domain))) return scientific ? 9 : 8;
  if (["worldbank.org", "oecd.org", "imf.org", "afdb.org", "europa.eu"].some((domain) => isDomain(host, domain))) return 9;

  // Legal repositories can be useful for discovery, but are not automatically
  // treated as the issuing authority or as proof of an official publication.
  if (isDomain(host, "leganet.cd")) return legal ? 8 : 7;
  if (isDomain(host, "journalofficiel.cd")) return 10;
  if (isDomain(host, "droitcongolais.info")) return legal ? 7 : 6;

  if (/\\.gov$|\\.gov\\.|\\.gouv\\.|\\.go\\.[a-z]{2,}$|\\.gov\\.[a-z]{2,}$/.test(host)) return 9;
  if (/\\.edu$|\\.edu\\.|\\.ac\\.[a-z]{2,}$|universit|university/.test(host)) return scientific ? 9 : 8;
  if (isDomain(host, "wikipedia.org")) return 3;
  return 5;
}
function relevanceScore(source: RankedResearchSource, query: string): number {
  const haystack = (source.title + " " + source.excerpt).toLowerCase();
  const terms = query.toLowerCase().split(/[^\\p{L}\\p{N}]+/u).filter((term) => term.length > 3);
  const overlap = terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
  return Math.min(10, overlap);
}

/** Rank credible, relevant sources while preserving domain diversity. */
export function rankResearchSources<T extends RankedResearchSource>(sources: readonly T[], query: string, limit = 12): T[] {
  const unique = new Map<string, T>();
  for (const source of sources) {
    if (!source.url || !/^https?:\\/\\//i.test(source.url)) continue;
    const key = source.url.replace(/#.*$/, "").replace(/\\/$/, "");
    const existing = unique.get(key);
    if (!existing || source.excerpt.length > existing.excerpt.length) unique.set(key, source);
  }
  const ranked = [...unique.values()].map((source) => ({
    source,
    score: authorityScore(domainOf(source.url), query) * 2 + relevanceScore(source, query),
    host: domainOf(source.url),
  })).sort((a, b) => b.score - a.score || b.source.excerpt.length - a.source.excerpt.length);
  const selected: T[] = [];
  const domainCounts = new Map<string, number>();
  for (const item of ranked) {
    if ((domainCounts.get(item.host) ?? 0) >= 2) continue;
    selected.push(item.source);
    domainCounts.set(item.host, (domainCounts.get(item.host) ?? 0) + 1);
    if (selected.length >= Math.max(1, Math.min(20, limit))) break;
  }
  return selected;
}
