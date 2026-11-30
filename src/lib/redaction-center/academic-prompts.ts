// src/lib/redaction-center/academic-prompts.ts

export interface AcademicPlanConfig {
  type: string;
  subject: string;
  level?: string;
  country?: string;
}

/**
 * Directives impératives pour la génération scientifique BERSA
 */
export const ACADEMIC_PROMPT_GUIDELINES = `
CONSIGNES STRICTES DE RÉDACTION ET DE STRUCTURATION ACADÉMIQUE :

1. TITRES ET SUBDIVISIONS :
- TOUS les titres et sous-titres doivent être impérativement en GRAS (ex: **I. Contexte et état de la question** ou <strong>...</strong>).
- Ne JAMAIS inscrire le nom de l'université, de la faculté ou du département dans le plan ni dans les titres.
- Pour les MÉMOIRES : Structuration obligatoire en CHAPITRES (ex: **Chapitre premier : ...**, **Chapitre deuxième : ...**).
- Pour les THÈSES, LIVRES, EBOOKS et ROMANS : Structuration obligatoire en PARTIES par défaut (ex: **Première Partie : ...**, **Deuxième Partie : ...**).
- Chaque chapitre/partie commence OBLIGATOIREMENT par un petit chapeau introductif présentant les points et sections qui seront développés.
- Subdivisions canoniques :
  **Section 1. [Intitulé]**
  (courte introduction de la section)
  **Paragraphe 1. [Intitulé]**
  **A. [Sous-point]**
  **B. [Sous-point]**
  **C. [Sous-point]**
  **Paragraphe 2. [Intitulé]**
  **Section 2. [Intitulé]**

2. STRUCTURE IMPÉRATIVE DE L'INTRODUCTION GÉNÉRALE :
L'introduction doit comporter et traiter expressément les subdivisions numérotées suivantes en gras :
**I. Contexte et état de la question**
**II. Problématique et question de départ**
**III. Hypothèses du sujet**
**IV. Choix et intérêt du sujet**
  **A. Choix du sujet**
  **B. Intérêts du sujet**
    **1. Intérêt théorique**
    **2. Intérêt pratique**
    **3. Intérêt social**
**V. Délimitation du sujet**
  **A. Délimitation spatiale**
  **B. Délimitation temporelle**
  **C. Délimitation matérielle**
**VI. Méthodes et techniques de recherche**
  **A. Méthodes de recherche**
  **B. Techniques de recherche**
**VII. Difficultés rencontrées**
**VIII. Annonce du plan**

3. CITATIONS ET RÉFÉRENCES SCIENTIFIQUES :
- Ne JAMAIS écrire « référence à vérifier » ou de mention fictive.
- Citer de VRAIS auteurs, lois, jurisprudences et doctrines vérifiées (notamment droit congolais RDC, OHADA, international, économie, sciences sociales, médecine).
- Format de citation : citations parentétiques directes selon la norme APA (ex: (Cornu, 2014, p. 45) ou (Kaluba Dibwa, 2018)).

4. BIBLIOGRAPHIE CATÉGORISÉE ET NUMÉROTÉE :
À la fin du document, la bibliographie finale doit obligatoirement être ordonnée et numérotée selon la taxonomie suivante :
**I. INSTRUMENTS JURIDIQUES**
  **1. Instruments juridiques internationaux** (traités, conventions ratifiées)
  **2. Instruments juridiques nationaux** (Constitution, lois organiques, décrets, arrêtés)
**II. JURISPRUDENCE** (arrêts et jugements avec date, juridiction et numéro)
**III. DOCTRINE**
  **1. Ouvrages** (Auteur, Titre en italique, Éditeur, Ville, Année)
  **2. Articles de revues**
  **3. Thèses de doctorat**
  **4. Mémoires et Travaux de Fin de Cycle (TFC)**
**IV. DOCUMENTS OFFICIELS** (rapports institutionnels, ministériels, Banque Mondiale, PNUD)
**V. AUTRES DOCUMENTS**
  **1. Webographie** (titre précis du document, URL accessible, date et heure exacte de consultation)
  **2. Entretiens et enquêtes**
Toutes les sources doivent être rigoureusement numérotées de façon continue.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  const isMemoire = typeId.includes("memoire");
  const isTheseOrBook = typeId.includes("these") || typeId.includes("livre") || typeId.includes("ebook");

  const subdivisionUnit = isMemoire ? "Chapitres" : isTheseOrBook ? "Parties" : "Sections";

  return `
${ACADEMIC_PROMPT_GUIDELINES}
DOCUMENT : ${title}
TYPE : ${typeId} (subdivisions principales en : ${subdivisionUnit})
IMPORTANT : Les titres doivent tous être numérotés et mis en gras. Rédige un travail scientifique complet, approfondi et directement exploitable.
`;
}
