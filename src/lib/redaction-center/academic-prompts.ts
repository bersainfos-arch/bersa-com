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
  if (/memoire|protocole|rapport/.test(typeId)) structure = `INTRODUCTION avec I. Contexte, II. Problématique, III. Hypothèses,
IV. Choix et intérêts (A. Choix, B. Intérêt : 1. Théorique, 2. Pratique, 3. Social),
V. Délimitations (A. Spatiale, B. Temporelle, C. Matérielle), VI. Méthodes et techniques (A. Méthodes, B. Techniques),
VII. Difficultés, VIII. Annonce du plan. Puis CHAPITRES > Sections > Paragraphes > A. B. C.
CONCLUSION, BIBLIOGRAPHIE, TABLE DES MATIÈRES.`;
  else if (/these|livre|ebook|roman/.test(typeId)) structure = `INTRODUCTION puis PARTIES > Titres > Chapitres > Sections > Paragraphes > A. B. C.
CONCLUSION, BIBLIOGRAPHIE, TABLE DES MATIÈRES. Adapte les intitulés au genre, notamment à la fiction.`;
  else if (/dissertation/.test(typeId)) structure = 'Uniquement INTRODUCTION, DÉVELOPPEMENT, CONCLUSION.';
  else if (/article/.test(typeId)) structure = 'Uniquement INTRODUCTION, DISCUSSION, CONCLUSION.';
  else if (/revue_litterature/.test(typeId)) structure = 'Une synthèse continue longue confrontant les avis sourcés des auteurs sur la question, sans chapitres artificiels.';
  else if (/travail_pratique|travaux_pratiques|^tp/.test(typeId)) structure = 'INTRODUCTION, CHAPITRES > Sections > Paragraphes, CONCLUSION.';
  return `Document : ${title}. Type : ${typeId}.\n${structure}\nPLAN SEUL : uniquement intitulés numérotés, jamais développement ni explication.
Aucune université, faculté ou département dans le plan. Conserve un plan fourni, corrige seulement ses fautes.
Adapte les intitulés au sujet : n'invente pas de résultats ni de faits personnels.`;
}
