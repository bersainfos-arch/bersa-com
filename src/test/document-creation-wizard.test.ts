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
    ["note_de_service", "administratif", "Autorité émettrice et service"],
    ["convocation_reunion", "administratif", "Autorité convocatrice et invités"],
    ["attestation_travail", "administratif", "Organisme émetteur et signataire habilité"],
    ["circulaire_interne", "administratif", "Autorité émettrice"],
    ["proces_verbal_reunion", "administratif", "Réunion et organe concerné"],
    ["contrat_travail", "juridique", "Parties et capacité de signature"],
    ["mise_en_demeure", "juridique", "Créancier et débiteur"],
    ["statuts_societe", "juridique", "Forme, dénomination et siège"],
    ["requete_civile", "juridique", "Juridiction et procédure"],
    ["proces_verbal_ag", "juridique", "Assemblée et organe compétent"],
    ["business_plan", "personnalises", "Entreprise, activité et localisation"],
    ["support_pedagogique", "personnalises", "Public apprenant et prérequis"],
    ["cv_classique", "cv", "Poste et objectif professionnel"],
    ["affiche_recrutement", "affiches", "Employeur et poste à pourvoir"],
    ["affiche_conf", "affiches", "Thème et organisateur"],
    ["affiche_pub", "affiches", "Produit, service et marque"],
    ["flyer_commercial", "flyers", "Organisation et offre présentée"],
    ["depliant_3_volets", "flyers", "Organisation et offre présentée"],
    ["invitation_soutenance", "invitations", "Hôte et nature de l'événement"],
    ["invitation_officielle", "invitations", "Hôte et nature de l'événement"],
    ["carte_visite", "autres", "Nom et fonction"],
    ["certificat_reussite", "autres", "Organisme émetteur et signataire habilité"],
    ["cv_moderne", "cv", "Poste et objectif professionnel"],
    ["cv_academique", "cv", "Poste et objectif professionnel"],
    ["cv_creatif", "cv", "Poste et objectif professionnel"],
    ["art_scientifique", "personnalises", "Type d'article et question"],
    ["dissertation_acad", "personnalises", "Établissement, faculté et filière"],
    ["roman_fiction", "personnalises", "Genre et promesse éditoriale"],
    ["compte_rendu", "personnalises", "Commanditaire et destinataire"],
    ["projet_recherche", "personnalises", "Problématique et objectifs"],
    ["expose_acad", "personnalises", "Public apprenant et prérequis"],
    ["rapport_activite", "personnalises", "Commanditaire et destinataire"],
    ["projet_pro", "personnalises", "Entreprise, activité et localisation"],
    ["autres_docs", "personnalises", "Destinataire ou public visé"],
    ["contrat_bail", "juridique", "Parties et capacité de signature"],
    ["contrat_prestation", "juridique", "Parties et capacité de signature"],
    ["statuts_association", "juridique", "Forme, dénomination et siège"],
    ["lettre_motivation", "administratif", "Émetteur et fonction"],
    ["lettre_demande_stage", "administratif", "Émetteur et fonction"],
    ["lettre_demission", "administratif", "Émetteur et fonction"],
    ["invitation_mariage", "invitations", "Hôte et nature de l'événement"],
    ["affiche_formation", "affiches", "Thème et organisateur"],
    ["affiche_pub", "affiches", "Produit, service et marque"],
  ];

  it.each(cases)("fournit des champs adaptés à %s", (id, category, expectedLabel) => {
    const fields = specializedFields(model(id, category));
    expect(fields).toHaveLength(4);
    expect(fields[0]?.label).toBe(expectedLabel);
    expect(fields.every(field => field.placeholder.length > 12)).toBe(true);
  });
});
