/**
 * BERSA-LM source discovery for its ten scientific dossiers.
 * Discovery returns bibliographic candidates only; it never treats a search
 * result as a licensed training document or persists it into the corpus.
 */
import { searchPublicWeb, type ResearchSource } from "../src/public-web-research";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { isSafeBersaPublicHttpsUrl } from "./document-source-url";

export interface BersaDossierSearchProfile {
  readonly dossierId: string;
  readonly queries: readonly string[];
}

export interface BersaSourceCandidate {
  readonly dossierId: string;
  readonly title: string;
  readonly url: string;
  readonly provider: ResearchSource["provider"];
  readonly excerpt: string;
  readonly publishedAt?: string;
  readonly downloadable?: boolean;
  readonly openAccess?: boolean;
  readonly contentFetched?: boolean;
  readonly discoveryStatus: "candidate_only";
  readonly rightsStatus: "not_assessed";
  readonly fullTextStatus: "not_retrieved";
  readonly trainingEligible: false;
}

const RELEVANCE_TERMS: Readonly<Record<string, readonly string[]>> = {
  general: ["langue", "linguistique", "corpus", "français", "lingala", "swahili", "kikongo", "reasoning", "nlp", "language", "grammar", "dialogue", "raisonnement"],
  education: ["éducation", "pédagogie", "didactique", "apprentissage", "learning", "literacy", "alphabétisation", "enseignement", "curriculum", "teacher", "school", "formation"],
  science: ["science", "scientifique", "physique", "chimie", "biologie", "biodiversity", "ecology", "geology", "physics", "chemistry", "biology", "recherche"],
  mathematics: ["mathématique", "mathematics", "algèbre", "algebra", "géométrie", "geometry", "probabilité", "probabilités", "probability", "statistique", "statistiques", "statistics", "calculus", "équation", "theorem"],
  "law-governance": ["droit", "juridique", "loi", "legal", "law", "constitution", "jurisprudence", "ohada", "gouvernance", "administration publique", "legislation", "regulation", "court"],
  "history-culture": ["histoire", "historique", "culture", "patrimoine", "archive", "oral", "anthropology", "ethnography", "heritage", "tradition", "civilization"],
  technology: ["informatique", "computer", "artificial intelligence", "intelligence artificielle", "software", "programmation", "cybersecurity", "data science", "engineering", "logiciel", "algorithm", "réseau"],
  "economy-development": ["économie", "economic", "development", "développement", "finance", "poverty", "pauvreté", "agriculture", "entrepreneurship", "emploi", "labor market", "finances publiques", "marché"],
  health: ["santé", "health", "public health", "biomedical", "epidemiology", "épidémiologie", "medical", "medicine", "clinique", "infectious", "disease"],
  environment: ["environnement", "climate", "climat", "biodiversity", "deforestation", "conservation", "ecosystem", "water", "sustainable", "forest", "bassin du congo", "écologie"],
};

function normalizeForRelevance(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function containsWholeRelevanceTerm(text: string, term: string): boolean {
  const normalizedText = " " + text.replace(/[^a-z0-9]+/g, " ") + " ";
  const normalizedTerm = normalizeForRelevance(term).replace(/[^a-z0-9]+/g, " ").trim();
  return normalizedText.includes(" " + normalizedTerm + " ");
}

export function classifyBersaSourceDossier(title: string, excerpt: string): string {
  const scores = Object.entries(RELEVANCE_TERMS)
    .filter(([dossierId]) => dossierId !== "general")
    .map(([dossierId, terms]) => {
      const normalizedTitle = normalizeForRelevance(title);
      const normalizedExcerpt = normalizeForRelevance(excerpt);
      const score = terms.reduce((total, term) => {
        const titleHit = containsWholeRelevanceTerm(normalizedTitle, term);
        const excerptHit = containsWholeRelevanceTerm(normalizedExcerpt, term);
        return total + (titleHit ? 3 : 0) + (excerptHit ? 1 : 0);
      }, 0);
      return { dossierId, score };
    })
    .sort((a, b) => b.score - a.score);
  const best = scores[0];
  const second = scores[1];
  // Classer seulement lorsque le titre ou plusieurs indices concordent.
  // Les résultats ambigus restent dans le dossier général plutôt que d'être mal rangés.
  if (!best || best.score < 3 || (second && best.score - second.score < 2)) return "general";
  return best.dossierId;
}

function isRelevantToDossier(dossierId: string, title: string, excerpt: string): boolean {
  const terms = RELEVANCE_TERMS[dossierId] ?? [];
  const text = normalizeForRelevance(title + " " + excerpt);
  return terms.some((term) => containsWholeRelevanceTerm(text, term));
}

const PROFILES: Readonly<Record<string, readonly string[]>> = {
  general: ["français langue corpus linguistique dialogue raisonnement", "Swahili Lingala Kikongo corpus linguistique ressources ouvertes", "French language African languages NLP corpus open research", "Lingala Swahili Kikongo grammar dictionaries language documentation open access"],
  education: ["éducation pédagogie alphabétisation RDC Afrique étude", "didactique apprentissage sciences éducation open access", "education learning outcomes literacy Democratic Republic of Congo Africa research", "teacher training curriculum pedagogy open access systematic review"],
  science: ["sciences fondamentales physique chimie biologie Afrique article open access", "biodiversité sciences de la terre Afrique recherche", "physics chemistry biology fundamental sciences open access research Africa", "Congo Basin biodiversity ecology geology scientific research"],
  mathematics: ["mathématiques statistiques enseignement Afrique recherche", "probabilités algèbre géométrie ressources éducatives ouvertes", "mathematics statistics mathematics education Africa research open access", "probability algebra geometry calculus open educational resources"],
  "law-governance": ["droit congolais RDC textes officiels Journal officiel", "OHADA gouvernance administration publique Afrique recherche juridique", "République démocratique du Congo constitution lois jurisprudence droit public", "OHADA uniform acts business law Africa governance legal research"],
  "history-culture": ["histoire Afrique centrale RDC patrimoine cultures", "langues cultures orales Afrique centrale recherche", "Democratic Republic of Congo history archives colonial contemporary cultural heritage", "Central African oral traditions languages anthropology ethnography open access"],
  technology: ["informatique intelligence artificielle ingénierie Afrique recherche", "programmation logiciels données science open access", "computer science artificial intelligence engineering Africa research publications", "software systems cybersecurity data science open access research"],
  "economy-development": ["économie développement RDC agriculture finances publiques recherche", "entrepreneuriat pauvreté développement Afrique données", "Democratic Republic of Congo economic development public finance agriculture studies", "Africa poverty reduction entrepreneurship labor markets development economics research"],
  health: ["santé publique RDC Afrique revue scientifique open access", "sciences biomédicales Afrique recherche Europe PMC", "Democratic Republic of Congo public health epidemiology health systems research", "Africa biomedical sciences infectious diseases systematic reviews open access"],
  environment: ["environnement biodiversité climat bassin du Congo recherche", "agriculture durable ressources naturelles Afrique centrale", "Congo Basin climate change deforestation biodiversity conservation research", "Central Africa sustainable agriculture water resources environmental science"],
};

export const BERSA_DOSSIER_SEARCH_PROFILES: readonly BersaDossierSearchProfile[] =
  BERSA_TRAINING_DOSSIERS.map((dossier) => ({
    dossierId: dossier.id,
    queries: PROFILES[dossier.id] ?? [dossier.title],
  }));

function canonicalHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    return url.toString();
  } catch { return null; }
}

/**
 * Search public bibliographic/search providers for one dossier. Keep any valid public HTTPS result as an openable lead; server-side download remains separately allowlisted.
 * Results are leads for human verification, not ready-to-train corpus entries.
 */
export async function discoverBersaDossierSources(
  dossierId: string,
  options: { readonly signal?: AbortSignal; readonly maximumCandidates?: number; readonly query?: string } = {},
): Promise<{ dossierId: string; candidates: readonly BersaSourceCandidate[]; warnings: readonly string[] }> {
  const profile = BERSA_DOSSIER_SEARCH_PROFILES.find((item) => item.dossierId === dossierId);
  if (!profile) throw new Error("Unknown BERSA training dossier: " + dossierId);
  const maximum = options.maximumCandidates ?? 30;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 300) {
    throw new Error("maximumCandidates must be between 1 and 300.");
  }

  const requestedQuery = typeof options.query === "string" ? options.query.trim().slice(0, 300) : "";
  if (requestedQuery.length > 300) throw new Error("Search query is too long.");
  // Une seule action utilisateur déclenche cette recherche. Pour un domaine spécialisé,
// on conserve d’abord la requête exacte, puis on ajoute une variante thématique
// issue du profil du domaine. Les résultats sont réunis dans la même liste.
  // Une requête libre doit rester identique quel que soit le dossier de destination.
  // Le classement thématique intervient après la recherche, jamais en modifiant les mots saisis.
  const directQueryUrl = requestedQuery ? canonicalHttpUrl(requestedQuery) : null;
  // One user search already fans out across the general engines and
  // specialist repositories. Do not launch four complete multi-provider
  // searches for the same click: that multiplies requests, triggers throttling
  // and can keep the quarantine workflow waiting.
  const searchQueries = directQueryUrl
    ? []
    : requestedQuery.length >= 3
      ? [requestedQuery]
      : profile.queries.slice(0, 2);
  const results = await Promise.all(searchQueries.map(async (query) => {
    try { return await searchPublicWeb(query, options.signal); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      return { sources: [], warnings: [error instanceof Error ? error.message : "Source de recherche indisponible."] };
    }
  }));
  const unique = new Map<string, BersaSourceCandidate>();
  const filteredForRelevance = new Set<string>();
  const directUrl = canonicalHttpUrl(requestedQuery);
  if (directUrl && isSafeBersaPublicHttpsUrl(directUrl)) {
    const hostname = new URL(directUrl).hostname;
    unique.set(directUrl, {
      dossierId,
      title: "Source directe — " + hostname,
      url: directUrl,
      provider: "URL directe",
      excerpt: "Adresse HTTPS fournie directement dans le champ de recherche.",
      discoveryStatus: "candidate_only",
      rightsStatus: "not_assessed",
      fullTextStatus: "not_retrieved",
      trainingEligible: false,
    });
  }
  for (const result of results) {
    for (const source of result.sources) {
      const url = canonicalHttpUrl(source.url);
      if (!url || !isSafeBersaPublicHttpsUrl(url)) continue;
      if (!requestedQuery && !isRelevantToDossier(dossierId, source.title, source.excerpt)) {
        filteredForRelevance.add(url);
        continue;
      }
      if (unique.has(url)) continue;
      unique.set(url, {
        dossierId,
        title: source.title.slice(0, 300),
        url,
        provider: source.provider,
        excerpt: source.excerpt.slice(0, 2000),
        ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
        ...(source.downloadable ? { downloadable: true } : {}),
        ...(source.openAccess ? { openAccess: true } : {}),
        ...(source.contentFetched ? { contentFetched: true } : {}),
        discoveryStatus: "candidate_only",
        rightsStatus: "not_assessed",
        fullTextStatus: "not_retrieved",
        trainingEligible: false,
      });
    }
  }
  return {
    dossierId,
    candidates: [...unique.values()].slice(0, maximum),
    warnings: [...new Set([
      ...results.flatMap((result) => result.warnings),
      ...(filteredForRelevance.size > 0 ? [filteredForRelevance.size + " résultat(s) écarté(s) : titre et extrait sans correspondance thématique suffisante avec le dossier."] : []),
    ])],
  };
}

/** Run discovery independently for all ten dossiers, with bounded concurrency. */
export async function discoverAllBersaDossierSources(options: {
  readonly signal?: AbortSignal;
  readonly maximumCandidatesPerDossier?: number;
} = {}): Promise<readonly {
  dossierId: string;
  candidates: readonly BersaSourceCandidate[];
  warnings: readonly string[];
}[]> {
  const output: Array<{
    dossierId: string;
    candidates: readonly BersaSourceCandidate[];
    warnings: readonly string[];
  }> = [];
  // Two dossiers at a time avoids opening an uncontrolled burst of public API calls.
  for (let index = 0; index < BERSA_DOSSIER_SEARCH_PROFILES.length; index += 2) {
    if (options.signal?.aborted) throw new DOMException("Collecte annulée.", "AbortError");
    const group = BERSA_DOSSIER_SEARCH_PROFILES.slice(index, index + 2);
    const results = await Promise.all(group.map((profile) =>
      discoverBersaDossierSources(profile.dossierId, {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.maximumCandidatesPerDossier !== undefined
          ? { maximumCandidates: options.maximumCandidatesPerDossier } : {}),
      })));
    output.push(...results);
  }
  return output;
}
