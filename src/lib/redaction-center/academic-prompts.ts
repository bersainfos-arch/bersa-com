// src/lib/redaction-center/academic-prompts.ts

export interface AcademicPlanConfig {
  type: string;
  subject: string;
  level?: string;
  country?: string;
}

/**
 * Directives impératives pour la génération scientifique BERSA AI
 */
export const ACADEMIC_PROMPT_GUIDELINES = `
DIRECTIVES IMPÉRATIVES DE RÉDACTION SCIENTIFIQUE ET ACADÉMIQUE :

1. FORMATAGE DU TEXTE ET DES TITRES :
- RÈGLE ABSOLUE : N'utilise JAMAIS d'astérisques (*) ni de dièses (#) dans le texte généré.
- Écris chaque titre et sous-titre sur sa propre ligne, précédé de sa numérotation officielle. Ils seront automatiquement mis en gras par l'éditeur.
- N'inclus JAMAIS de mentions de programme ou de code ("Partie 1", "Section X : suite", etc.) dans le corps du texte.
- N'inscris JAMAIS le nom de l'université, de la faculté ou du département dans le plan ni dans les titres.
- Pour les MÉMOIRES : Structuration obligatoire en CHAPITRES (ex : Chapitre premier : [Titre], Chapitre deuxième : [Titre]).
- Pour les THÈSES, LIVRES, EBOOKS et ROMANS : Structuration obligatoire en PARTIES (ex : Première Partie : [Titre], Deuxième Partie : [Titre]).
- Chaque chapitre ou partie débute obligatoirement par un court chapeau introductif présentant les sections et points qui seront abordés.
- Subdivisions canoniques :
  Section 1. [Intitulé de la section]
  (courte introduction de la section)
  Paragraphe 1. [Intitulé du paragraphe]
  A. [Premier point]
  B. [Deuxième point]
  C. [Troisième point]
  Paragraphe 2. [Intitulé]
  Section 2. [Intitulé]

2. INTRODUCTION GÉNÉRALE CANONIQUE EN 8 POINTS :
L'introduction générale d'un travail académique doit obligatoirement traiter et numéroter les subdivisions suivantes :
I. Contexte et état de la question
II. Problématique et question de départ
III. Hypothèses du sujet
IV. Choix et intérêts du sujet
  A. Choix du sujet
  B. Intérêts du sujet
    1. Intérêt théorique
    2. Intérêt pratique
    3. Intérêt social
V. Délimitation du sujet
  A. Délimitation spatiale
  B. Délimitation temporelle
  C. Délimitation matérielle
VI. Méthodes et techniques de recherche
  A. Méthodes de recherche
  B. Techniques de recherche
VII. Difficultés rencontrées
VIII. Annonce du plan

3. QUALITÉ DU CONTENU, RECHERCHES ET CITATIONS :
- Mène des analyses fouillées, copieuses et denses correspondant fidèlement à la longueur demandée (fais beaucoup de développements et de commentaires scientifiques approfondis).
- Effectue de véritables recherches documentaires : lois et codes réels (RDC, OHADA, international), jurisprudence authentique et doctrine vérifiée.
- Ne mets JAMAIS « texte à vérifier », « référence à vérifier » ou de source fictive.
- Insère les citations directement entre parenthèses selon la norme demandée (ex : APA : (Cornu, 2014, p. 45) ou (Kaluba Dibwa, 2018)).
- Les liens web doivent être complets et fonctionnels (ils s'afficheront en bleu dans l'Atelier Word).

4. BIBLIOGRAPHIE FINALE CATÉGORISÉE ET NUMÉROTÉE :
À la fin du travail, la bibliographie finale doit être ordonnée et numérotée selon les 5 rubriques suivantes :
I. INSTRUMENTS JURIDIQUES
  1. Instruments juridiques internationaux (traités, conventions ratifiées)
  2. Instruments juridiques nationaux (Constitution, lois, ordonnances, décrets)
II. JURISPRUDENCE (cours constitutionnelles, cours d'appel, arrêts de principe datés et sourcés)
III. DOCTRINE
  1. Ouvrages (Auteur, Titre en italique, Ville, Éditeur, Année)
  2. Articles de revues scientifiques
  3. Thèses de doctorat
  4. Mémoires et Travaux de Fin de Cycle (TFC)
IV. DOCUMENTS OFFICIELS (rapports institutionnels, ministériels, Banque Mondiale, PNUD)
V. AUTRES DOCUMENTS
  1. Webographie (titre du document, URL complète, date et heure de consultation)
  2. Entretiens et enquêtes de terrain
Toutes les sources doivent être rigoureusement numérotées.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  const isMemoire = typeId.includes("memoire");
  const isTheseOrBook = typeId.includes("these") || typeId.includes("livre") || typeId.includes("ebook");
  const unit = isMemoire ? "Chapitres" : isTheseOrBook ? "Parties" : "Sections";

  return `
${ACADEMIC_PROMPT_GUIDELINES}
DOCUMENT : ${title}
TYPE : ${typeId} (subdivisions principales : ${unit})
DIRECTIVE DU PLAN : Uniquement des titres clairs et bien numérotés, sans explications intermédiaires. Le plan sera placé à la fin du document en tant que Table des matières.
`;
}
