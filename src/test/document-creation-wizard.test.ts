import { describe, expect, it } from "vitest";
import { specializedFields } from "@/components/redaction-center/DocumentCreationWizard";
import type { ModelItem } from "@/lib/redaction-center/redaction-types";

function model(id: string, category: ModelItem["category"] = "personnalises"): ModelItem {
  return {
    id,
    category,
    title: id,
    subtitle: "",
    description: "",
    iconName: "FileText",
    colorScheme: "",
  };
}

describe("formulaires spécialisés du centre de rédaction", () => {
  const cases: Array<[string, ModelItem["category"], string]> = [
    ["these_doctorat", "personnalises", "Contribution scientifique originale"],
    ["memoire_fin_etudes", "personnalises", "Établissement, faculté et filière"],
    ["travail_pratique", "personnalises", "Établissement, faculté et filière"],
    ["protocole_recherche", "personnalises", "Problématique et objectifs"],
    ["article_scientifique", "personnalises", "Type d'article et question"],
    ["rapport_stage", "personnalises", "Organisme et service d'accueil"],
    ["rapport_recherche", "personnalises", "Commanditaire et destinataire"],
    ["ebook_livre", "personnalises", "Genre et promesse éditoriale"],
    ["lettre_demande_emploi", "administratif", "Émetteur et fonction"],
    ["contrat_travail", "juridique", "Parties et qualités"],
    ["business_plan", "personnalises", "Entreprise, activité et localisation"],
    ["support_pedagogique", "personnalises", "Public apprenant et prérequis"],
    ["cv_classique", "cv", "Poste et objectif professionnel"],
  ];

  it.each(cases)("fournit des champs adaptés à %s", (id, category, expectedLabel) => {
    const fields = specializedFields(model(id, category));
    expect(fields).toHaveLength(4);
    expect(fields[0]?.label).toBe(expectedLabel);
    expect(fields.every(field => field.placeholder.length > 12)).toBe(true);
  });
});
