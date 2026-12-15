import type { ResearchSource } from "./public-web-research";

function clean(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Deterministic, evidence-led response for deployments without an inference model.
 * This is deliberately not presented as free-form AI reasoning.
 */
export function buildEvidenceBasedReply(
  question: string,
  sources: readonly ResearchSource[],
  savedKnowledge = "",
  dataContext = "",
): string {
  const usable = sources.filter((source) => clean(source.title) && clean(source.excerpt)).slice(0, 8);
  const sections: string[] = [
    "Voici les éléments que BERSA a pu réunir pour répondre à votre question.",
  ];

  if (usable.length) {
    sections.push(
      "Éléments documentaires :",
      ...usable.map((source, index) => {
        const excerpt = clean(source.excerpt).slice(0, 650);
        const date = source.publishedAt ? " — " + source.publishedAt : "";
        return (index + 1) + ". " + clean(source.title) + " (" + source.provider + date + ")\n" +
          excerpt + "\nSource : " + source.url;
      }),
      "Synthèse prudente : les extraits ci-dessus constituent les informations effectivement retournées par les sources. Ils permettent d'orienter la réponse, mais ne remplacent pas la lecture intégrale des documents. Pour une conclusion solide, il faut confronter les sources primaires et vérifier leur date, leur contexte et leur pertinence par rapport à la question."
    );
  } else {
    sections.push(
      "La recherche documentaire n'a retourné aucun extrait exploitable pour cette demande. BERSA ne va donc pas inventer de faits ni prétendre avoir vérifié la réponse sur Internet."
    );
  }

  if (savedKnowledge.trim()) {
    sections.push("Connaissances déjà enregistrées dans BERSA :\n" + clean(savedKnowledge).slice(0, 1800));
  }
  if (dataContext.trim()) {
    sections.push("Données locales pertinentes :\n" + clean(dataContext).slice(0, 1200));
  }

  sections.push("Question traitée : " + clean(question));
  sections.push("Limite actuelle : cette réponse documentaire est construite par le système de collecte et de structuration de BERSA. Elle n'est pas encore produite par un modèle linguistique propre entraîné par BERSA.");
  return sections.join("\n\n");
}
