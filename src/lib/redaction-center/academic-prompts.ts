// src/lib/redaction-center/academic-prompts.ts

export const ACADEMIC_PROMPT_GUIDELINES = `
DIRECTIVES STRICTES DE RÉDACTION ACADÉMIQUE BERSA :
1. TYPOGRAPHIE ET MISE EN FORME :
   - TOUS les titres et sous-titres doivent être impérativement en GRAS.
   - Séparez chaque idée par un paragraphe distinct avec un retour à la ligne aéré.
   - Bannissez TOUS les astérisques (*), dièses (#) et balises Markdown parasites.
   - Les liens web officiels doivent être indiqués en clair avec protocole https://.

2. STRUCTURE DU PLAN SCIENTIFIQUE :
   - AUCUNE littérature superflue ou bavardage dans le plan : uniquement les titres numérotés exacts.
   - Ne mentionnez JAMAIS le nom de l'université, faculté ou département dans le corps du plan.
   - Pour les Mémoires : division en CHAPITRES (Chapitre I, Chapitre II, etc.).
   - Pour les Thèses, Livres, Ebooks et Romans : division en PARTIES (Première Partie, premier titre, premier chpitre, etc.).
   - Introduction obligatoire pour chaque chapitre présentant les sections à développer.
   - Hiérarchie obligatoire : Section 1 -> Paragraphe 1 -> A. B. C.

3. STRUCTURE OBLIGATOIRE DE L'INTRODUCTION GÉNÉRALE :
   I. Contexte et état de la question
   II. Problématique et question de départ
   III. Hypothèses du travail
   IV. Choix et intérêt du sujet (A. Choix, B. Intérêt : 1. Théorique, 2. Pratique, 3. Social)
   V. Délimitation du travail (A. Spatiale, B. Temporelle, C. Matérielle)
   VI. Méthodes et techniques de recherche (A. Méthodes, B. Techniques)
   VII. Difficultés rencontrées
   VIII. Annonce du plan sommaire

4. CITATIONS ET RÉFÉRENCES AUTHENTIQUES :
   - Format parentétique APA rigoureux : (Auteur, Année, p. X).
   - Ne jamais inscrire "[référence à vérifier]" ni "[texte à compléter]". Citez des ouvrages, articles et lois existants.

5. BIBLIOGRAPHIE CATÉGORISÉE ET NUMÉROTÉE :
   I. INSTRUMENTS JURIDIQUES (1. Internationaux, 2. Nationaux)
   II. JURISPRUDENCE
   III. DOCTRINE (1. Ouvrages, 2. Articles, 3. Mémoires et Thèses)
   IV. DOCUMENTS OFFICIELS (Rapports gouvernementaux et institutionnels)
   V. AUTRES DOCUMENTS (1. Webographie avec date et heure, 2. Entretiens)
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  const isMemoire = typeId.includes('memoire');
  const isTheseOrBook = typeId.includes('these') || typeId.includes('livre') || typeId.includes('ebook') || typeId.includes('roman');

  return `
Consigne pour le document : "${title}".
Format : ${isMemoire ? 'Mémoire universitaire (structuré en Chapitres)' : isTheseOrBook ? 'Ouvrage de recherche / Thèse (structuré en Grandes Parties)' : 'Document académique professionnel'}.
Respectez scrupuleusement la structure numérotée, sans commentaire préliminaire.
`;
}
