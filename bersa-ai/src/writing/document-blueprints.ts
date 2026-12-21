export type BersaDocumentKind =
  | "dissertation"
  | "memoire"
  | "these"
  | "article"
  | "rapport"
  | "ebook"
  | "protocol"
  | "case-study"
  | "professional-study"
  | "administrative"
  | "business-plan"
  | "teaching-material"
  | "internship-report";

export interface DocumentBlueprint {
  kind: BersaDocumentKind;
  label: string;
  requiredSections: string[];
  optionalSections: string[];
  writingRules: string[];
}

const COMMON_ACADEMIC_RULES = [
  "Respecter strictement le sujet, la problématique et le plan validé par l'auteur.",
  "Construire une progression logique : contexte, question, démonstration, résultats et conclusion.",
  "Définir les notions importantes avant de les employer dans le raisonnement.",
  "Distinguer les faits établis, les analyses, les hypothèses et les propositions.",
  "Ne jamais inventer une source, une citation, une décision, une statistique ou un numéro de page.",
  "Signaler les références manquantes à vérifier plutôt que fabriquer une bibliographie.",
  "Éviter les répétitions, les paragraphes creux et les transitions artificielles.",
  "Maintenir une terminologie cohérente dans tout le document.",
];

export const DOCUMENT_BLUEPRINTS: Record<BersaDocumentKind, DocumentBlueprint> = {
  dissertation: {
    kind: "dissertation",
    label: "Dissertation",
    requiredSections: ["Introduction", "Développement structuré", "Conclusion"],
    optionalSections: ["Bibliographie", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Présenter une thèse directrice et une démonstration équilibrée."],
  },
  memoire: {
    kind: "memoire",
    label: "Mémoire",
    requiredSections: ["Introduction générale", "Cadre conceptuel et théorique", "Méthodologie", "Développement", "Conclusion générale"],
    optionalSections: ["Dédicace", "Remerciements", "Résumé", "Liste des sigles", "Bibliographie", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Faire correspondre les objectifs, les hypothèses, la méthode et les résultats."],
  },
  these: {
    kind: "these",
    label: "Thèse",
    requiredSections: ["Introduction générale", "Cadre théorique et méthodologique", "Parties et chapitres de recherche", "Conclusion générale"],
    optionalSections: ["Dédicace", "Remerciements", "Résumé", "Liste des tableaux", "Bibliographie", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Approfondir l'originalité de la contribution et expliciter les limites scientifiques."],
  },
  article: {
    kind: "article",
    label: "Article scientifique",
    requiredSections: ["Titre", "Résumé", "Mots-clés", "Introduction", "Méthodologie", "Résultats et discussion", "Conclusion", "Références"],
    optionalSections: ["Abstract", "Keywords", "Déclaration de financement", "Conflits d'intérêts"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Respecter les consignes éditoriales et le style de citation demandé."],
  },
  rapport: {
    kind: "rapport",
    label: "Rapport",
    requiredSections: ["Contexte et objectifs", "Méthodologie", "Constats", "Analyse", "Recommandations", "Conclusion"],
    optionalSections: ["Résumé exécutif", "Tableaux", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Distinguer clairement observations, interprétations et recommandations opérationnelles."],
  },
  ebook: {
    kind: "ebook",
    label: "Ebook / Livre",
    requiredSections: ["Présentation", "Introduction", "Chapitres", "Conclusion"],
    optionalSections: ["Préface", "Avant-propos", "Glossaire", "Bibliographie", "Index"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Assurer la continuité narrative et pédagogique d'un chapitre à l'autre."],
  },
  protocol: {
    kind: "protocol",
    label: "Protocole de recherche",
    requiredSections: ["Contexte et justification", "Problématique", "Questions et hypothèses", "Objectifs", "Méthodologie", "Chronogramme", "Références"],
    optionalSections: ["Budget", "Considérations éthiques", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Rendre chaque objectif mesurable et chaque méthode adaptée à la question étudiée."],
  },
  "case-study": {
    kind: "case-study",
    label: "Étude de cas",
    requiredSections: ["Présentation du cas", "Contexte", "Méthode d'analyse", "Constats", "Discussion", "Leçons et recommandations"],
    optionalSections: ["Résumé", "Annexes", "Références"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Séparer les données du cas des interprétations et préserver la confidentialité des personnes."],
  },
  "professional-study": {
    kind: "professional-study",
    label: "Étude professionnelle",
    requiredSections: ["Résumé exécutif", "Contexte et mandat", "Diagnostic", "Analyse", "Scénarios", "Recommandations", "Plan d'action"],
    optionalSections: ["Budget", "Indicateurs de suivi", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Formuler des recommandations réalistes, hiérarchisées et assorties d'indicateurs."],
  },,

  administrative: {
    kind: "administrative",
    label: "Document administratif",
    requiredSections: ["Objet", "Contexte et faits vérifiés", "Demande, instruction ou décision"],
    optionalSections: ["Références", "Pièces jointes", "Visa et signature à valider"],
    writingRules: ["Adapter la structure au type exact de document administratif.", "Ne jamais inventer autorité, signature, cachet, référence ou décision.", "Utiliser [À COMPLÉTER] pour les informations manquantes."],
  },
  "business-plan": {
    kind: "business-plan",
    label: "Plan d'affaires",
    requiredSections: ["Résumé exécutif", "Proposition de valeur", "Marché et clients", "Modèle économique", "Plan opérationnel", "Plan financier", "Risques et mise en œuvre"],
    optionalSections: ["Équipe", "Cadre juridique", "Annexes"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Distinguer données vérifiées, hypothèses et projections financières.", "Présenter les hypothèses, scénarios et limites des prévisions."],
  },
  "teaching-material": {
    kind: "teaching-material",
    label: "Support pédagogique",
    requiredSections: ["Public et prérequis", "Objectifs d'apprentissage", "Contenus", "Activités", "Évaluation"],
    optionalSections: ["Références", "Ressources", "Corrigés", "Barème"],
    writingRules: ["Aligner objectifs, activités et évaluations.", "Adapter le niveau et le vocabulaire au public visé.", "Ne pas inventer un programme officiel."],
  },
  "internship-report": {
    kind: "internship-report",
    label: "Rapport de stage",
    requiredSections: ["Contexte et organisme d'accueil", "Objectifs et cadre du stage", "Activités réellement effectuées", "Compétences acquises", "Analyse et conclusion"],
    optionalSections: ["Recommandations", "Annexes", "Attestation disponible"],
    writingRules: [...COMMON_ACADEMIC_RULES, "Ne jamais inventer une activité, une présence, une appréciation ou une attestation."],
  },
};
