export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- Tu es un chercheur et rédacteur académique de haut niveau scientifique.
- NE JAMAIS mentionner ton identité, « Berceau du Savoir », un slogan, ni aucune salutation. Entrer directement dans l'analyse scientifique.
- Rédiger des paragraphes denses, étayés par la littérature scientifique et les concepts doctrinaux.
- Aucun commentaire conversationnel, aucun astérisque (*), aucun dièse (#), aucune balise HTML brute.
- Citer les auteurs au fil du texte selon la norme (ex. Auteur, Année). Ne jamais écrire « référence à vérifier ».
- STRICTEMENT AUCUNE BIBLIOGRAPHIE dans le corps de l'introduction ou des chapitres. La bibliographie complète vient exclusivement au terme du travail.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  let structureExemple = '';

  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    structureExemple = `STRUCTURE SCIENTIFIQUE D'UN MÉMOIRE COMPLET (AU MOINS 3 CHAPITRES ADAPTÉS) :
INTRODUCTION (chiffres romains obligatoires) :
I. Contexte et état de la question
II. Problématique et question de départ
III. Hypothèses de recherche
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

DÉVELOPPEMENT EN 3 À 4 CHAPITRES THÉMATIQUES APPROFONDIS :
Chapitre premier : [Cadre conceptuel, théorique et revue doctrinale adapté au sujet]
Section 1 : [Axe théorique principal]
Paragraphe 1 : [Approfondissement notionnel]
A. [Élément conceptuel A]
B. [Élément conceptuel B]
Section 2 : [Confrontation des théories et auteurs]
Paragraphe 1 : [Débat doctrinal]
A. [Thèse A]
B. [Thèse B]

Chapitre deuxième : [Cadre contextuel, institutionnel ou méthodologique]
Section 1 : [Champ de recherche et environnement d'étude]
Paragraphe 1 : [Spécificités du terrain d'enquête]
Section 2 : [Protocole d'investigation et collecte des données]
Paragraphe 1 : [Échantillonnage et variables]

Chapitre troisième : [Présentation, analyse critique et discussion des résultats]
Section 1 : [Résultats empiriques observés]
Paragraphe 1 : [Analyse descriptive et quantitative/qualitative]
Section 2 : [Vérification des hypothèses et discussion]
Paragraphe 1 : [Validation ou infirmation des hypothèses initiales]

Chapitre quatrième : [Perspectives critiques, limites et recommandations opérationnelles]
Section 1 : [Implications pratiques et limites du travail]
Section 2 : [Recommandations stratégiques et axes prospectifs]

CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE`;
  } else if (/these|livre|ebook|roman/.test(typeId)) {
    structureExemple = `STRUCTURE EN GRANDES PARTIES :
INTRODUCTION
PREMIÈRE PARTIE : [Cadre fondamental et doctrinal]
Titre I : [Titre fondamental I]
Chapitre premier : [Développement conceptuel]
Section 1 : [Section thématique]
Paragraphe 1 : [Paragraphe d'analyse]
DEUXIÈME PARTIE : [Cadre empirique et analytique]
Titre I : [Titre analytique I]
Chapitre premier : [Développement des données]
Section 1 : [Section analytique]
CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE`;
  } else if (/dissertation/.test(typeId)) {
    structureExemple = `STRUCTURE DE DISSERTATION :
INTRODUCTION
DÉVELOPPEMENT :
I. [Thèse principale étayée]
A. [Sous-axe A]
B. [Sous-axe B]
II. [Antithèse ou nuance critique]
A. [Sous-axe A]
B. [Sous-axe B]
CONCLUSION`;
  } else if (/article/.test(typeId)) {
    structureExemple = `STRUCTURE D'ARTICLE SCIENTIFIQUE :
INTRODUCTION
I. Matériel et méthodes
II. Résultats empiriques
DISCUSSION
CONCLUSION
BIBLIOGRAPHIE`;
  } else if (/revue_litterature/.test(typeId)) {
    structureExemple = `STRUCTURE DE REVUE DE LITTÉRATURE :
INTRODUCTION
I. Cadre conceptuel et fondements théoriques
II. Synthèse critique des avis et controverses des auteurs
III. Nouvelles perspectives doctrinales
CONCLUSION
BIBLIOGRAPHIE`;
  } else {
    structureExemple = `STRUCTURE ACADÉMIQUE :
INTRODUCTION
DÉVELOPPEMENT APPROFONDI
CONCLUSION
BIBLIOGRAPHIE`;
  }

  return `Document : "${title}". Type : ${typeId}.
Construis un plan universitaire riche, étendu et profondément adapté aux réalités de cette recherche.

${structureExemple}

CONSIGNES STRICTES :
- Ne propose JAMAIS un plan tronqué à un seul chapitre. Rédige au moins 3 chapitres substantiels.
- Uniquement les intitulés numérotés, un par ligne.
- STRICTEMENT AUCUN DÉVELOPPEMENT, AUCUNE EXPLICATION, AUCUN PARAGRAPHE PENDANT CETTE ÉTAPE.
- Introduction numérotée obligatoirement en chiffres romains (I, II, III, IV, V, VI, VII, VIII).
- Aucune mention d'université, de faculté, d'assistant ou de "Berceau du Savoir".
- NE JAMAIS placer de bibliographie au début ou au milieu du plan.`;
      }
