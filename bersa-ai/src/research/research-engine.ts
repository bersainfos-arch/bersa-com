/** Search-query planning and source ranking shared by BERSA AI research routes. */
export type ResearchProvider = "DuckDuckGo" | "Bing" | "Google" | "Google Documents" | "Google News" | "Wikimedia" | "OpenAlex" | "Crossref" | "GDELT";
export interface RankedResearchSource {
  title: string;
  url: string;
  excerpt: string;
  provider: ResearchProvider | "Wikimedia" | "Crossref" | "URL directe" | "OpenAlex" | "Open Library" | "Europe PMC" | "arXiv" | "GDELT" | "OpenAlex Publishers" | "OpenAlex Sources" | "Crossref Members" | "Internet Archive" | "Zenodo" | "HAL" | "OpenAIRE" | "World Bank Documents";
  publishedAt?: string;
  updatedAt?: string;
  downloadable?: boolean;
  openAccess?: boolean;
  contentFetched?: boolean;
}
const LEGAL_TERMS = /droit|jurid|loi|code|constitution|jurisprudence|tribunal|cour|cpi|ohada|rdc|congo|décret|arrêté|ordonnance|législation|responsabilité|infraction|pénal/i;
const SCIENTIFIC_TERMS = /étude|recherche|scientifique|mémoire|thèse|article|publication|revue|statistique|donnée|santé|économie|climat|intelligence artificielle|science|technologie/i;
const CURRENT_TERMS = /actuel|actualité|aujourd'hui|aujourd’hui|récent|récemment|dernier|dernière|202[5-9]|202[0-9]|cette année|en ce moment|situation actuelle/i;

/** Public repository discovery domains; each file still needs its own rights check. */
export const OPEN_ACCESS_DISCOVERY_DOMAINS = [
"doaj.org","ajol.info","hal.science","zenodo.org","openaire.eu","core.ac.uk","base-search.net","osf.io","figshare.com","datadryad.org",
"dataverse.harvard.edu","dataverse.org","repository.uwc.ac.za","wiredspace.wits.ac.za","repository.up.ac.za","ir.uz.ac.zw","repository.udsm.ac.tz","erepository.uonbi.ac.ke","repository.unam.edu.na","repository.unilus.ac.zm",
"dspace.unza.zm","repository.uneca.org","repository.au.int","digitallibrary.un.org","documents.un.org","unesdoc.unesco.org","iris.who.int","openknowledge.worldbank.org","documents.worldbank.org","afdb.org",
"imf.org","oecd.org","fao.org","unicef.org","ilo.org","unhcr.org","reliefweb.int","data.un.org","ourworldindata.org","ec.europa.eu",
"eprints.lse.ac.uk","eprints.soton.ac.uk","eprints.whiterose.ac.uk","eprints.nottingham.ac.uk","repository.cam.ac.uk","ora.ox.ac.uk","etheses.whiterose.ac.uk","escholarship.org","digitalcommons.unl.edu","scholarworks.umass.edu",
"repository.library.noaa.gov","ntrs.nasa.gov","pubmed.ncbi.nlm.nih.gov","pmc.ncbi.nlm.nih.gov","europepmc.org","arxiv.org","biorxiv.org","medrxiv.org","chemrxiv.org","papers.ssrn.com",
"openlibrary.org","archive.org","gutenberg.org","standardebooks.org","wikisource.org"
] as const;
const OPEN_ACCESS_DOMAIN_BATCHES = [
OPEN_ACCESS_DISCOVERY_DOMAINS.slice(0,15), OPEN_ACCESS_DISCOVERY_DOMAINS.slice(15,30),
OPEN_ACCESS_DISCOVERY_DOMAINS.slice(30,45), OPEN_ACCESS_DISCOVERY_DOMAINS.slice(45)
];

const STATISTICS_TERMS = /statistique|chiffre|taux|population|recensement|indicateur|pourcentage|évolution|données/i;

/** Search public, indexable posts across major social platforms without bypassing login or privacy controls. */
export function buildSocialResearchQueries(query: string): string[] {
  const normalized = query.trim().replace(/\s+/g, " ").slice(0, 200);
  if (normalized.length < 3) return [];
  return [
    normalized + " (site:reddit.com OR site:youtube.com OR site:youtu.be OR site:x.com OR site:twitter.com)",
    normalized + " (site:facebook.com OR site:instagram.com OR site:tiktok.com OR site:linkedin.com)",
    normalized + " discussions opinions experiences forum (site:reddit.com OR site:quora.com OR site:stackexchange.com OR site:stackoverflow.com OR site:medium.com OR site:substack.com)",
  ];
}

/** Build targeted, complementary searches according to the actual question. */
export function buildResearchQueries(query: string): string[] {
  const normalized = query.trim().replace(/\s+/g, " ").slice(0, 240);
  if (!normalized) return [];
  const queries = [normalized];
  if (STATISTICS_TERMS.test(normalized)) {
    queries.push(normalized + " statistiques officielles données récentes (site:worldbank.org OR site:imf.org OR site:afdb.org OR site:unstats.un.org)");
    queries.push(normalized + " rapport institut national statistiques RDC (site:ins.gouv.cd OR site:nsdp.bcc.cd OR site:worldbank.org OR site:un.org)");
    queries.push(normalized + " Banque mondiale ONU données");
  } else if (LEGAL_TERMS.test(normalized)) {
    queries.push(normalized + " texte officiel loi décision jurisprudence source primaire");
    queries.push(normalized + " RDC Journal officiel cour tribunal doctrine universitaire (site:journalofficiel.cd OR site:justice.gouv.cd OR site:courconstitutionnelle.cd OR site:assemblee-nationale.cd OR site:senat.cd OR site:ohada.org)");
    queries.push(normalized + " analyse comparative étude universitaire sources primaires (site:icc-cpi.int OR site:icj-cij.org OR site:curia.europa.eu OR site:un.org)");
  } else if (SCIENTIFIC_TERMS.test(normalized)) {
    queries.push(normalized + " article scientifique revue DOI publication (site:pubmed.ncbi.nlm.nih.gov OR site:openalex.org OR site:arxiv.org OR site:doi.org OR site:recol.cd OR site:ajol.info OR site:doaj.org)");
    queries.push(normalized + " rapport institutionnel étude données (site:who.int OR site:unesco.org OR site:worldbank.org OR site:afdb.org)");
    queries.push(normalized + " recherche universitaire résultats limites RDC (site:recol.cd OR site:csnrdc.net OR site:unikin.ac.cd OR site:rcst.cd OR site:annalesirss.cd OR site:rss-istm.net OR site:revue-aee-unikin.net)");
  } else if (CURRENT_TERMS.test(normalized)) {
    queries.push(normalized + " actualité source officielle communiqué (site:un.org OR site:au.int OR site:presidence.cd OR site:radiookapi.net)");
    queries.push(normalized + " dernières informations rapport institutionnel");
    queries.push(normalized + " analyse médias fiables");
  } else {
    queries.push(normalized + " source officielle institution rapport");
    queries.push(normalized + " étude analyse données expertise");
    queries.push(normalized + " Afrique RDC contexte sources fiables");
  }
  const freshnessSensitive = CURRENT_TERMS.test(normalized) || STATISTICS_TERMS.test(normalized)
    || /prix|taux de change|cours|gouvernement|ministre|président|élection|résultat|conflit|crise|météo|disponibilité|version|mise à jour/i.test(normalized);
  const year = new Date().getUTCFullYear();
  queries.push(freshnessSensitive
    ? normalized + " " + year + " dernières données et mises à jour"
    : normalized + " " + year + " publication récente dernière version");
  // Les pages Web, articles HTML, publications en ligne et sites institutionnels
  // sont des résultats de premier rang : un fichier PDF n'est qu'une voie d'accès
  // complémentaire et ne doit jamais dominer la recherche générale.
  queries.push(normalized + " site officiel article publication informations site institutionnel article en ligne texte intégral (site:journalofficiel.cd OR site:justice.gouv.cd OR site:presidence.cd OR site:assemblee-nationale.cd OR site:senat.cd OR site:un.org OR site:who.int OR site:unesco.org OR site:worldbank.org OR site:afdb.org OR site:radiookapi.net OR site:acp.cd OR site:actualite.cd)");
  queries.push(normalized + " article scientifique publication revue texte intégral (site:ajol.info OR site:doaj.org OR site:pubmed.ncbi.nlm.nih.gov OR site:pmc.ncbi.nlm.nih.gov OR site:recol.cd OR site:unikin.ac.cd OR site:hal.science OR site:zenodo.org OR site:core.ac.uk OR site:arxiv.org OR site:openalex.org)");
  queries.push(normalized + " document PDF dépôt archive bibliothèque numérique open access (site:openknowledge.worldbank.org OR site:documents.worldbank.org OR site:unesdoc.unesco.org OR site:iris.who.int OR site:fao.org OR site:unicef.org OR site:digitallibrary.un.org OR site:doaj.org OR site:ajol.info OR site:hal.science OR site:openaire.eu OR site:zenodo.org OR site:archive.org)");
  // Les éditeurs de textes, médias d'analyse et plateformes de publication sont
  // interrogés séparément pour ne pas laisser les seuls portails institutionnels dominer.
  queries.push(normalized + " article analyse enquête interview texte intégral (site:medium.com OR site:substack.com OR site:theconversation.com OR site:africanarguments.org OR site:radiookapi.net OR site:actualite.cd OR site:mediacongo.net OR site:deskeco.com OR site:zoom-eco.net OR site:7sur7.cd OR site:acp.cd OR site:jeuneafrique.com OR site:france24.com OR site:dw.com OR site:bbc.com)");
  // Discussions publiques, forums et retours d'expérience sont collectés séparément
  // et restent identifiés comme témoignages, non comme preuves institutionnelles.
  queries.push(normalized + " discussion débat forum témoignages expériences opinions (site:reddit.com OR site:quora.com OR site:stackexchange.com OR site:stackoverflow.com OR site:researchgate.net OR site:academia.edu OR site:medium.com OR site:substack.com OR site:wordpress.com OR site:blogspot.com)");
  for (const domains of OPEN_ACCESS_DOMAIN_BATCHES) {
    queries.push(normalized + " (article OR publication OR information OR rapport OR étude OR full text) (" + domains.map((domain) => "site:" + domain).join(" OR ") + ")");
  }
  return [...new Set(queries)];
}

function domainOf(rawUrl: string): string {
  try { return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return ""; }
}
function isDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith("." + domain);
}

function canonicalSourceKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_[a-z0-9_]+|fbclid|gclid|mc_cid|mc_eid|ref_src)$/i.test(key)) url.searchParams.delete(key);
    }
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
    url.pathname = url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
    url.searchParams.sort();
    return url.toString();
  } catch { return ""; }
}

/** Higher scores are reserved for identifiable primary authorities, not generic TLDs. */
function authorityScore(host: string, query: string): number {
  if (!host) return 0;
  const legal = LEGAL_TERMS.test(query);
  const scientific = SCIENTIFIC_TERMS.test(query);

  const primaryLegalAuthorities = [
    "icc-cpi.int", "icj-cij.org", "echr.coe.int", "curia.europa.eu",
    "courconstitutionnelle.cd", "justice.gouv.cd", "presidence.cd", "assemblee-nationale.cd", "senat.cd",
    "assemblee-nationale.cd", "senat.cd", "journalofficiel.cd",
    "ohada.org", "african-court.org", "achpr.au.int",
  ];
  if (primaryLegalAuthorities.some((domain) => isDomain(host, domain))) return 10;
  if (["un.org", "treaties.un.org", "ohchr.org", "au.int"].some((domain) => isDomain(host, domain))) return legal ? 10 : 9;

  if (["pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov", "who.int", "europepmc.org"].some((domain) => isDomain(host, domain))) return scientific ? 10 : 9;
  if (["recol.cd", "csnrdc.net", "unikin.ac.cd", "rcst.cd", "annalesirss.cd", "rss-istm.net", "revue-aee-unikin.net", "ajol.info", "doaj.org"].some((domain) => isDomain(host, domain))) return scientific ? 9 : 7;
  if (isDomain(host, "ins.gouv.cd")) return 10;
  if (["openalex.org", "arxiv.org"].some((domain) => isDomain(host, domain))) return scientific ? 9 : 7;
  if (isDomain(host, "openlibrary.org")) return 7;
  if (isDomain(host, "archive.org")) return 6;
  if (isDomain(host, "zenodo.org")) return 10;
  if (isDomain(host, "hal.science")) return scientific ? 10 : 8;
  if (isDomain(host, "openaire.eu")) return scientific ? 9 : 7;
  if (isDomain(host, "worldbank.org")) return 10;
  if (isDomain(host, "gdeltproject.org")) return 7;
  if (["doi.org", "crossref.org"].some((domain) => isDomain(host, domain))) return scientific ? 9 : 8;
  if (["worldbank.org", "oecd.org", "imf.org", "afdb.org", "europa.eu"].some((domain) => isDomain(host, domain))) return 9;

  // Legal repositories can be useful for discovery, but are not automatically
  // treated as the issuing authority or as proof of an official publication.
  if (isDomain(host, "leganet.cd")) return legal ? 8 : 7;
  if (isDomain(host, "journalofficiel.cd")) return 10;
  if (isDomain(host, "droitcongolais.info")) return legal ? 7 : 6;

  if (/\.gov$|\.gov\.|\.gouv\.|\.go\.[a-z]{2,}$|\.gov\.[a-z]{2,}$/.test(host)) return 9;
  if (/\.edu$|\.edu\.|\.ac\.[a-z]{2,}$|universit|university/.test(host)) return scientific ? 9 : 8;
  // Public social posts help discover reactions but remain secondary evidence.
  if (["reddit.com", "youtube.com", "youtu.be", "x.com", "twitter.com", "facebook.com", "linkedin.com", "instagram.com", "tiktok.com"].some((domain) => isDomain(host, domain))) return 4;
  if (isDomain(host, "wikipedia.org")) return 3;
  return 5;
}
function freshnessScore(source: RankedResearchSource, query: string): number {
  const timeSensitive = CURRENT_TERMS.test(query) || STATISTICS_TERMS.test(query)
    || /prix|taux de change|cours|gouvernement|ministre|président|élection|résultat|conflit|crise|météo|disponibilité|version|mise à jour/i.test(query);
  if (!timeSensitive) return 0;
  const rawDate = source.updatedAt || source.publishedAt;
  if (!rawDate) return -1;
  const timestamp = Date.parse(rawDate);
  if (!Number.isFinite(timestamp) || timestamp > Date.now() + 86_400_000) return -2;
  const ageDays = Math.max(0, (Date.now() - timestamp) / 86_400_000);
  if (ageDays <= 7) return 8;
  if (ageDays <= 30) return 6;
  if (ageDays <= 90) return 4;
  if (ageDays <= 365) return 1;
  return -2;
}

function relevanceScore(source: RankedResearchSource, query: string): number {
  const haystack = (source.title + " " + source.excerpt).toLowerCase();
  const terms = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((term) => term.length > 3);
  const overlap = terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
  return Math.min(10, overlap);
}

/** Rank credible, relevant sources while preserving domain diversity. */
export function rankResearchSources<T extends RankedResearchSource>(sources: readonly T[], query: string, limit = 12): T[] {
  const unique = new Map<string, T>();
  for (const source of sources) {
    const key = canonicalSourceKey(source.url);
    if (!key) continue;
    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, source);
      continue;
    }
    const preferred = source.excerpt.length > existing.excerpt.length ? source : existing;
    const directDocument = source.downloadable === true ? source : existing.downloadable === true ? existing : undefined;
    const openAccessSource = source.openAccess === true ? source : existing.openAccess === true ? existing : undefined;
    unique.set(key, {
      ...preferred,
      ...(directDocument ? { downloadable: true, provider: directDocument.provider } : {}),
      ...(openAccessSource ? { openAccess: true } : {}),
    } as T);
  }
  const ranked = [...unique.values()].map((source) => {
    const directoryRecord = source.provider === "OpenAlex Publishers"
      || source.provider === "OpenAlex Sources"
      || source.provider === "Crossref Members";
    return {
      source,
      // Directory records help locate publishers and catalogues, but must never outrank
      // substantive documents as evidence for the user's factual question.
      score: (directoryRecord ? 0 : authorityScore(domainOf(source.url), query) * 2)
        + relevanceScore(source, query) + (directoryRecord ? 0 : freshnessScore(source, query))
        + (source.url.startsWith("https://") ? 1 : 0)
        // Favor pages whose substantive content was actually retrieved. A direct
        // PDF link is useful, but its file format alone is not evidence of quality.
        + (source.contentFetched === true ? 5 : 0)
        + Math.min(3, Math.floor((source.excerpt?.length || 0) / 500))
        + (source.openAccess === true ? 7 : 0)
        + (source.downloadable === true ? 3 : 0),
      host: domainOf(source.url),
    };
  }).sort((a, b) => b.score - a.score || b.source.excerpt.length - a.source.excerpt.length);
  const selected: T[] = [];
  const selectedKeys = new Set<string>();
  const domainCounts = new Map<string, number>();
  const maxResults = Math.max(1, Math.min(100, limit));
  const category = (item: (typeof ranked)[number]): string => {
    const host = item.host;
    if (["reddit.com", "quora.com", "stackexchange.com", "stackoverflow.com", "youtube.com", "youtu.be", "x.com", "twitter.com", "facebook.com", "instagram.com", "tiktok.com", "linkedin.com", "medium.com", "substack.com", "wordpress.com", "blogspot.com", "researchgate.net", "academia.edu"].some((domain) => isDomain(host, domain))) return "discussion";
    if (isDomain(host, "wikipedia.org") || isDomain(host, "wikisource.org")) return "encyclopedia";
    if (["OpenAlex", "Crossref", "Europe PMC", "arXiv", "HAL", "Zenodo", "OpenAIRE"].includes(item.source.provider)) return "scholarly";
    if (item.source.provider === "Google News" || item.source.provider === "GDELT"
      || ["radiookapi.net", "actualite.cd", "mediacongo.net", "deskeco.com", "zoom-eco.net", "7sur7.cd", "acp.cd", "jeuneafrique.com", "france24.com", "dw.com", "bbc.com"].some((domain) => isDomain(host, domain))) return "news";
    if (host.endsWith(".gov") || host.includes(".gov.") || host.includes(".gouv.") || host.includes(".go.")
      || ["un.org", "who.int", "unesco.org", "worldbank.org", "afdb.org", "imf.org", "oecd.org", "ohchr.org", "au.int", "justice.gouv.cd", "journalofficiel.cd"].some((domain) => isDomain(host, domain))) return "official";
    return "web";
  };
  const categories = ["official", "scholarly", "web", "news", "encyclopedia", "discussion"];
  // Une première passe réserve de la place aux différentes familles de sources.
  // Ainsi Wikipédia et les discussions publiques ne disparaissent pas derrière
  // des dizaines de résultats institutionnels issus des moteurs généralistes.
  for (const name of categories) {
    let count = 0;
    for (const item of ranked) {
      if (category(item) !== name || (domainCounts.get(item.host) ?? 0) !== 0) continue;
      const key = canonicalSourceKey(item.source.url);
      if (selectedKeys.has(key)) continue;
      selected.push(item.source);
      selectedKeys.add(key);
      domainCounts.set(item.host, 1);
      if (++count >= 3 || selected.length >= maxResults) break;
    }
    if (selected.length >= maxResults) return selected;
  }
  // Compléter par pertinence, en privilégiant toujours les nouveaux domaines.
  for (const item of ranked) {
    if ((domainCounts.get(item.host) ?? 0) !== 0) continue;
    const key = canonicalSourceKey(item.source.url);
    if (selectedKeys.has(key)) continue;
    selected.push(item.source);
    selectedKeys.add(key);
    domainCounts.set(item.host, 1);
    if (selected.length >= maxResults) return selected;
  }
  // Deuxième page d'un même domaine uniquement si des domaines nouveaux manquent.
  for (const item of ranked) {
    if ((domainCounts.get(item.host) ?? 0) !== 1) continue;
    const key = canonicalSourceKey(item.source.url);
    if (selectedKeys.has(key)) continue;
    selected.push(item.source);
    selectedKeys.add(key);
    domainCounts.set(item.host, 2);
    if (selected.length >= maxResults) break;
  }
  return selected;
}
