/**
 * BERSA-LM source discovery for its ten scientific dossiers.
 * Discovery returns bibliographic candidates only; it never treats a search
 * result as a licensed training document or persists it into the corpus.
 */
import { searchPublicWeb, type ResearchSource } from "../src/public-web-research";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";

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
  readonly discoveryStatus: "candidate_only";
  readonly rightsStatus: "not_assessed";
  readonly fullTextStatus: "not_retrieved";
  readonly trainingEligible: false;
}

const PROFILES: Readonly<Record<string, readonly string[]>> = {
  general: ["français langue corpus linguistique dialogue raisonnement", "Swahili Lingala Kikongo corpus linguistique ressources ouvertes"],
  education: ["éducation pédagogie alphabétisation RDC Afrique étude", "didactique apprentissage sciences éducation open access"],
  science: ["sciences fondamentales physique chimie biologie Afrique article open access", "biodiversité sciences de la terre Afrique recherche"],
  mathematics: ["mathématiques statistiques enseignement Afrique recherche", "probabilités algèbre géométrie ressources éducatives ouvertes"],
  "law-governance": ["droit congolais RDC textes officiels Journal officiel", "OHADA gouvernance administration publique Afrique recherche juridique"],
  "history-culture": ["histoire Afrique centrale RDC patrimoine cultures", "langues cultures orales Afrique centrale recherche"],
  technology: ["informatique intelligence artificielle ingénierie Afrique recherche", "programmation logiciels données science open access"],
  "economy-development": ["économie développement RDC agriculture finances publiques recherche", "entrepreneuriat pauvreté développement Afrique données"],
  health: ["santé publique RDC Afrique revue scientifique open access", "sciences biomédicales Afrique recherche Europe PMC"],
  environment: ["environnement biodiversité climat bassin du Congo recherche", "agriculture durable ressources naturelles Afrique centrale"],
};

export const BERSA_DOSSIER_SEARCH_PROFILES: readonly BersaDossierSearchProfile[] =
  BERSA_TRAINING_DOSSIERS.map((dossier) => ({
    dossierId: dossier.id,
    queries: PROFILES[dossier.id] ?? [dossier.title],
  }));

function canonicalHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

/**
 * Search existing public bibliographic/search providers for one dossier.
 * Results are leads for human verification, not ready-to-train corpus entries.
 */
export async function discoverBersaDossierSources(
  dossierId: string,
  options: { readonly signal?: AbortSignal; readonly maximumCandidates?: number } = {},
): Promise<{ dossierId: string; candidates: readonly BersaSourceCandidate[]; warnings: readonly string[] }> {
  const profile = BERSA_DOSSIER_SEARCH_PROFILES.find((item) => item.dossierId === dossierId);
  if (!profile) throw new Error("Unknown BERSA training dossier: " + dossierId);
  const maximum = options.maximumCandidates ?? 30;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100) {
    throw new Error("maximumCandidates must be between 1 and 100.");
  }

  const results = await Promise.all(profile.queries.map(async (query) => {
    try { return await searchPublicWeb(query, options.signal); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      return { sources: [], warnings: [error instanceof Error ? error.message : "Source de recherche indisponible."] };
    }
  }));
  const unique = new Map<string, BersaSourceCandidate>();
  for (const result of results) {
    for (const source of result.sources) {
      const url = canonicalHttpUrl(source.url);
      if (!url || unique.has(url)) continue;
      unique.set(url, {
        dossierId,
        title: source.title.slice(0, 300),
        url,
        provider: source.provider,
        excerpt: source.excerpt.slice(0, 2000),
        ...(source.publishedAt ? { publishedAt: source.publishedAt } : {}),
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
    warnings: [...new Set(results.flatMap((result) => result.warnings))],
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
