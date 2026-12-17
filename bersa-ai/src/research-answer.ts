/**
 * BERSA Recherche — réponse extractive sans modèle génératif externe.
 * Les formulations restent strictement limitées aux éléments réellement disponibles.
 */
export interface BersaResearchEvidence {
  title: string;
  url: string;
  excerpt: string;
  provider?: string;
  publishedAt?: string;
}

export interface BersaResearchAnswerInput {
  question: string;
  sources?: readonly BersaResearchEvidence[];
  knowledgeContext?: string;
  dataAnalysisContext?: string;
}

const STOP_WORDS = new Set([
  "alors","avec","avoir","comment","dans","depuis","donc","elle","elles","encore","entre",
  "est","faire","fait","faut","leur","leurs","mais","meme","même","moins","notre","nous",
  "pour","pourquoi","quand","quel","quelle","quelles","quels","sans","sera","sont","sous",
  "sur","tous","tout","toute","toutes","tres","très","votre","vous","cette","cela","ceci",
  "that","this","with","from","have","what","when","where","which","will","would","about",
]);

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function terms(value: string): string[] {
  return normalize(value).split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function scoreEvidence(questionTerms: readonly string[], source: BersaResearchEvidence): number {
  const haystack = new Set(terms(source.title + " " + source.excerpt));
  return questionTerms.reduce((score, term) => score + (haystack.has(term) ? 1 : 0), 0);
}

function cleanExcerpt(value: string): string {
  return value.replace(/\s+/g, " ").replace(/<[^>]*>/g, "").trim().slice(0, 900);
}

/**
 * Builds a transparent answer from excerpts and the user's own indexed material.
 * It does not pretend to reason like a trained language model or invent missing facts.
 */
export function buildBersaResearchAnswer(input: BersaResearchAnswerInput): string {
  const question = input.question.trim();
  if (!question) return "Écrivez votre question pour commencer.";

  const greeting = /^(bonjour|bonsoir|salut|coucou|merci|ok|d'accord|bonne nuit|au revoir)[.!?\s]*$/i;
  if (greeting.test(question)) {
    return "Bonjour ! Je suis BERSA Recherche. Je peux retrouver des documents, rapprocher des extraits et présenter les références disponibles. Le moteur génératif indépendant BERSA-LM est encore en préparation.";
  }

  const questionTerms = terms(question);
  const ranked = (input.sources ?? [])
    .filter((source) => source.title.trim() && source.url.trim() && source.excerpt.trim())
    .map((source) => ({ source, score: scoreEvidence(questionTerms, source) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.source.excerpt.length - a.source.excerpt.length)
    .slice(0, 5);

  const sections: string[] = [
    "BERSA RECHERCHE — réponse documentaire",
    "",
    "Votre question : " + question,
  ];

  if (input.dataAnalysisContext?.trim()) {
    sections.push("", "Éléments d’analyse disponibles", input.dataAnalysisContext.trim().slice(0, 1800));
  }

  if (input.knowledgeContext?.trim()) {
    sections.push("", "Éléments retrouvés dans votre espace BERSA", input.knowledgeContext.trim().slice(0, 2200));
  }

  if (ranked.length) {
    sections.push("", "Éléments documentaires pertinents");
    ranked.forEach(({ source }, index) => {
      const excerpt = cleanExcerpt(source.excerpt);
      sections.push(
        "",
        "[" + (index + 1) + "] " + source.title.trim().slice(0, 220),
        excerpt,
        "Source : " + (source.provider?.trim().slice(0, 80) || "source publique") + (source.publishedAt ? " · Date : " + source.publishedAt : ""),
      );
    });
    sections.push(
      "",
      "Lecture prudente",
      "Ces éléments sont des extraits et notices récupérés, pas nécessairement les textes intégraux. Ils permettent d’orienter la recherche, mais ne suffisent pas toujours à établir une conclusion. Ouvrez les références pour vérifier le contexte, la date et le document original.",
    );
  } else if (!input.knowledgeContext?.trim() && !input.dataAnalysisContext?.trim()) {
    sections.push(
      "",
      "Aucun élément suffisamment pertinent n’a été retrouvé dans les sources consultées et votre espace documentaire.",
      "Je ne vais pas inventer une réponse ni présenter une supposition comme un fait. Reformulez la question avec un sujet, un pays, une période ou un document précis, puis relancez la recherche.",
    );
  } else {
    sections.push(
      "",
      "Limite de vérification",
      "Les éléments ci-dessus proviennent de votre espace BERSA. Aucune source externe suffisamment pertinente n’a été retrouvée pour confirmer indépendamment ces informations.",
    );
  }

  sections.push(
    "",
    "Transparence : ce mode fonctionne sans API d’IA externe. Il organise les informations effectivement retrouvées ; il ne constitue pas encore une génération de texte par le futur modèle BERSA-LM.",
  );
  return sections.join("\n");
}
