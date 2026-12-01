export const ACADEMIC_PROMPT_GUIDELINES = `
Règles BERSA : titres numérotés sur leur propre ligne, paragraphes séparés par une ligne vide.
Aucun commentaire système, Markdown ou HTML dans le document. Respecte le format demandé.
Ne jamais inventer une source, un auteur, une page, des données d'enquête ou une consultation de site.
Cite seulement les références fournies et réellement pertinentes selon la norme demandée.
Sans preuve, omets la citation plutôt que d'écrire « référence à vérifier ».
Bibliographie : seulement les sources citées, sans doublon, classées par auteur et catégorie pertinente.
N'applique pas une structure juridique à une œuvre littéraire ou à un autre domaine.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  let structure = 'Structure adaptée au type et au sujet.';
  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    structure = `INTRODUCTION :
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

CHAPITRES DU DÉVELOPPEMENT :
Chapitre premier : [Intitulé adapté au sujet]
Section 1 : [Intitulé]
Paragraphe 1 : [Intitulé]
A. [Intitulé]
B. [Intitulé]
C. [Intitulé]
Section 2 : [Intitulé]
Chapitre deuxième : [Intitulé adapté au sujet]
Section 1 : [Intitulé]
Section 2 : [Intitulé]

CONCLUSION
BIBLIOGRAPHIE`;
  } else if (/these|livre|ebook|roman/.test(typeId)) {
    structure = `INTRODUCTION
PREMIÈRE PARTIE : [Intitulé de la première partie]
Titre I : [Intitulé]
Chapitre premier : [Intitulé]
Section 1 : [Intitulé]
Paragraphe 1 : [Intitulé]
A. [Intitulé]
B. [Intitulé]
DEUXIÈME PARTIE : [Intitulé de la deuxième partie]
Titre I : [Intitulé]
Chapitre premier : [Intitulé]
CONCLUSION
BIBLIOGRAPHIE`;
  } else if (/dissertation/.test(typeId)) {
    structure = `INTRODUCTION
DÉVELOPPEMENT :
I. [Première partie]
A. [Sous-partie]
B. [Sous-partie]
II. [Deuxième partie]
A. [Sous-partie]
B. [Sous-partie]
CONCLUSION`;
  } else if (/article/.test(typeId)) {
    structure = `INTRODUCTION
I. Matériel et méthodes
II. Résultats
DISCUSSION
CONCLUSION
BIBLIOGRAPHIE`;
  } else if (/revue_litterature/.test(typeId)) {
    structure = `INTRODUCTION
I. Cadre conceptuel et théorique
II. Synthèse critique des avis des auteurs
III. Perspectives et controverses
CONCLUSION
BIBLIOGRAPHIE`;
  } else if (/travail_pratique|travaux_pratiques|^tp/.test(typeId)) {
    structure = `INTRODUCTION
Chapitre premier : [Intitulé]
Section 1 : [Intitulé]
Section 2 : [Intitulé]
Chapitre deuxième : [Intitulé]
CONCLUSION`;
  }

  return `Document : ${title}. Type : ${typeId}.
${structure}

RÈGLES STRICTES DU PLAN :
- Uniquement les intitulés numérotés, un par ligne.
- STRICTEMENT AUCUN DÉVELOPPEMENT, AUCUNE EXPLICATION, AUCUN DÉTAIL, AUCUN PARAGRAPHE.
- JAMAIS DE NUMÉROTATION 1.1, 1.2 DANS L'INTRODUCTION. L'introduction doit OBLIGATOIREMENT porter les chiffres romains I, II, III, IV, V, VI, VII, VIII.
- NE PAS GÉNÉRER LE TRAVAIL AU MOMENT DU PLAN.
- AUCUNE TABLE DES MATIÈRES DANS LE PLAN.
- Aucune mention d'université, de faculté ou de département dans le plan.`;
}
