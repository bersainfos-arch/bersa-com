/**
 * BERSA Recherche — synthèse extractive sans modèle génératif externe.
 * Les phrases affichées proviennent des éléments réellement retrouvés.
 * Aucun fait, lien, auteur ou raisonnement manquant n'est inventé.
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

function scoreText(questionTerms: readonly string[], value: string): number {
  const haystack = new Set(terms(value));
  return questionTerms.reduce((score, term) => score + (haystack.has(term) ? 1 : 0), 0);
}

function cleanExcerpt(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 900);
}

function splitEvidenceSentences(value: string): string[] {
  const cleaned = cleanExcerpt(value);
  if (!cleaned) return [];
  const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [cleaned];
  return sentences.map((sentence) => sentence.trim()).filter((sentence) => sentence.length >= 24);
}

/**
 * Builds a transparent extractive synthesis from public excerpts and private user material.
 * It ranks and deduplicates evidence; it does not paraphrase it as if a trained model had
 * reasoned over the documents.
 */
export function buildBersaResearchAnswer(input: BersaResearchAnswerInput): string {
  const question = input.question.trim();
  if (!question) return "Écrivez votre question pour commencer.";

  const greeting = /^(bonjour|bonsoir|salut|coucou|merci|ok|d'accord|bonne nuit|au revoir)[.!?\s]*$/i;
  if (greeting.test(question)) {
    return "Bonjour ! Je suis BERSA Recherche. Je peux retrouver des documents, classer les passages pertinents et présenter les références disponibles. Le moteur génératif indépendant BERSA-LM est encore en préparation.";
  }

  const questionTerms = terms(question);
  const rankedSources = (input.sources ?? [])
    .filter((source) => source.title.trim() && source.url.trim() && source.excerpt.trim())
    .map((source) => ({ source, score: scoreText(questionTerms, source.title + " " + source.excerpt) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.source.excerpt.length - a.source.excerpt.length)
    .slice(0, 5);

  const sections: string[] = [
    "BERSA RECHERCHE — réponse documentaire",
    "",
    "Votre question : " + question,
  ];

  if (rankedSources.length) {
    const selectedSentences: Array<{ text: string; sourceIndex: number; score: number }> = [];
    const seen = new Set<string>();
    rankedSources.forEach(({ source }, sourceIndex) => {
      const sentences = splitEvidenceSentences(source.excerpt)
        .map((text) => ({ text, score: scoreText(questionTerms, text) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || b.text.length - a.text.length)
        .slice(0, 2);
      for (const sentence of sentences) {
        const key = normalize(sentence.text).replace(/[^a-z0-9]+/g, " ").trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        selectedSentences.push({ text: sentence.text, sourceIndex, score: sentence.score });
      }
    });
    selectedSentences.sort((a, b) => b.score - a.score || a.sourceIndex - b.sourceIndex);
    const conciseEvidence = selectedSentences.slice(0, 7);

    sections.push("", "Passages qui répondent le plus directement à la question");
    if (conciseEvidence.length) {
      conciseEvidence.forEach((item) => {
        sections.push("- " + item.text + " [" + (item.sourceIndex + 1) + "]");
      });
    } else {
      sections.push("Les sources repérées contiennent des termes liés à la question, mais aucun passage autonome suffisamment précis n'a pu être isolé. Consultez les extraits et documents originaux ci-dessous.");
    }

    sections.push("", "Sources consultées");
    rankedSources.forEach(({ source }, index) => {
      sections.push(
        "[" + (index + 1) + "] " + source.title.trim().slice(0, 220),
        "Source : " + (source.provider?.trim().slice(0, 80) || "source publique") +
          (source.publishedAt ? " · Date : " + source.publishedAt : ""),
      );
    });
    sections.push(
      "",
      "Lecture prudente",
      "Les passages ci-dessus sont des extraits sélectionnés, non une conclusion juridique ou scientifique générée. Ils peuvent être incomplets ou sortis de leur contexte. Ouvrez chaque référence pour vérifier le texte original, sa date, ses auteurs et les éventuelles réserves.",
    );
  } else if (!input.knowledgeContext?.trim() && !input.dataAnalysisContext?.trim()) {
    sections.push(
      "",
      "Aucun élément suffisamment pertinent n’a été retrouvé dans les sources consultées et votre espace documentaire.",
      "Je ne vais pas inventer une réponse ni présenter une supposition comme un fait. Reformulez la question avec un sujet, un pays, une période ou un document précis, puis relancez la recherche.",
    );
  }

  if (input.dataAnalysisContext?.trim()) {
    sections.push("", "Données calculées ou analysées", input.dataAnalysisContext.trim().slice(0, 1800));
  }

  if (input.knowledgeContext?.trim()) {
    sections.push("", "Éléments retrouvés dans votre espace BERSA", input.knowledgeContext.trim().slice(0, 2200));
  }

  if (!rankedSources.length && (input.knowledgeContext?.trim() || input.dataAnalysisContext?.trim())) {
    sections.push(
      "",
      "Limite de vérification",
      "Les éléments ci-dessus proviennent de votre espace BERSA ou d'une analyse locale. Aucune source externe suffisamment pertinente n’a été retrouvée pour les confirmer indépendamment.",
    );
  }

  sections.push(
    "",
    "Transparence : ce mode fonctionne sans API d’IA externe. Il classe et extrait les informations effectivement retrouvées ; il ne constitue pas encore une génération de texte par le futur modèle BERSA-LM.",
  );
  return sections.join("\n");
}
