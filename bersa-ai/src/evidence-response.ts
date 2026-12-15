import type { ResearchSource } from "./public-web-research";

type EvidenceResearchSource = ResearchSource & { collectedAt?: number };

const STOP_WORDS = new Set([
  "avec", "dans", "pour", "sans", "sous", "entre", "chez", "depuis", "vers",
  "comment", "pourquoi", "quelle", "quelles", "quel", "quels", "est", "sont",
  "être", "avoir", "faire", "plus", "moins", "cette", "cela", "ceci", "leur",
  "leurs", "les", "des", "une", "uns", "aux", "sur", "par", "qui", "que",
  "quoi", "dont", "donc", "mais", "ou", "et", "car", "the", "and", "for",
  "with", "from", "what", "when", "where", "which", "who",
]);

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function clean(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
}

function queryTerms(question: string): string[] {
  return [...new Set(normalize(question).split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word)))].slice(0, 18);
}

function scoreText(value: string, terms: readonly string[]): number {
  const normalized = normalize(value);
  return terms.reduce((score, term) => score + (normalized.includes(term) ? 1 : 0), 0);
}

type SourceClass = "académique" | "encyclopédique" | "institutionnelle à vérifier" | "actualité" | "générale";

function classifySource(source: ResearchSource): SourceClass {
  if (["Crossref", "OpenAlex", "Europe PMC", "arXiv", "Crossref Members", "OpenAlex Publishers", "OpenAlex Sources"].includes(source.provider)) {
    return "académique";
  }
  if (["Wikimedia", "Open Library"].includes(source.provider)) return "encyclopédique";
  if (["Google News", "GDELT"].includes(source.provider)) return "actualité";
  try {
    const host = new URL(source.url).hostname.toLowerCase();
    if (/\.(gov|gouv|edu|ac|int)(\.[a-z]{2})?$/i.test(host) || /(^|\.)gov\.[a-z]{2}$/i.test(host)) {
      return "institutionnelle à vérifier";
    }
  } catch { /* Invalid URLs are excluded before classification. */ }
  return "générale";
}

function selectRelevantExcerpt(question: string, excerpt: string): string {
  const cleaned = clean(excerpt);
  if (!cleaned) return "";
  const terms = queryTerms(question);
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 2 || terms.length === 0) return cleaned.slice(0, 520);
  const ranked = sentences.map((sentence, index) => ({
    sentence, index, score: scoreText(sentence, terms),
  })).filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index);
  return (ranked.length ? ranked.map((item) => item.sentence).join(" ") : cleaned).slice(0, 520);
}

/**
 * Evidence-led fallback for deployments without an inference model.
 * This ranks and extracts source passages; it does not claim to be a trained language model.
 */
export function buildEvidenceBasedReply(
  question: string,
  sources: readonly EvidenceResearchSource[],
  savedKnowledge = "",
  dataContext = "",
): string {
  const terms = queryTerms(question);
  const usable = sources
    .filter((source) => clean(source.title) && clean(source.excerpt) && /^https?:\/\//i.test(source.url))
    .map((source) => ({
      source,
      score: scoreText(source.title + " " + source.excerpt, terms),
    }))
    .filter((item) => item.score > 0 || terms.length === 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const sections: string[] = [];
  if (usable.length) {
    sections.push("Résultats documentaires les plus pertinents pour votre question :");
    sections.push(...usable.map(({ source }, index) => {
      const excerpt = selectRelevantExcerpt(question, source.excerpt);
      const date = source.publishedAt ? " · " + source.publishedAt : "";
      const collectedAt = source.collectedAt;
      const collectionDate = collectedAt ? " · mémorisée localement : " + new Date(collectedAt).toLocaleDateString("fr-FR") : "";
      return (index + 1) + ". **" + clean(source.title) + "** (" + source.provider + " · catégorie : " + classifySource(source) + date + collectionDate + ")\n" +
        excerpt + "\nSource : " + source.url;
    }));
    sections.push("Ces passages sont des éléments extraits des résultats disponibles. Ils ne suffisent pas toujours à établir une conclusion définitive : vérifiez les documents originaux, leur date et leur contexte, surtout pour les décisions juridiques, les chiffres et les sujets sensibles.");
  } else {
    sections.push("Je n’ai pas trouvé de passage suffisamment pertinent dans les sources consultées. BERSA ne va pas inventer une réponse. Essayez de préciser la question ou de fournir un document de référence.");
  }

  if (savedKnowledge.trim()) {
    sections.push("Informations déjà enregistrées dans BERSA :\n" + clean(savedKnowledge).slice(0, 1200));
  }
  if (dataContext.trim()) {
    sections.push("Données locales disponibles :\n" + clean(dataContext).slice(0, 800));
  }
  sections.push("Question : " + clean(question));
  sections.push("Statut : réponse documentaire déterministe. Le moteur linguistique propre à BERSA reste à développer et à entraîner.");
  return sections.join("\n\n");
}
