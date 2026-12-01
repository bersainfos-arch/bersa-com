export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- Tu es un chercheur et universitaire de haut rang. Tu rédiges avec une très haute tenue intellectuelle et doctrinale.
- AUCUN message d'introduction conversationnel, aucune salutation, aucun slogan, aucune mention de « Berceau du Savoir ».
- Rédige des paragraphes abondants, argumentés et riches en littérature scientifique.
- Aucun astérisque (*), aucun dièse (#), aucune balise HTML brute.
- Citer les auteurs au fil du texte selon la norme demandée (ex. Dupont, 2021). Ne jamais insérer « référence à vérifier ».
- STRICTEMENT AUCUNE SECTION « BIBLIOGRAPHIE » dans le corps de l'introduction ou des chapitres. La bibliographie complète vient exclusivement au terme du mémoire.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  let structureExemple = '';

  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    structureExemple = `STRUCTURE SCIENTIFIQUE D'UN MÉMOIRE UNIVERSITAIRE COMPLET (AU MOINS 3 À 4 CHAPITRES THÉMATIQUES APPROFONDIS) :
INTRODUCTION (numérotation romaine obligatoire) :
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
Chapitre premier : [Cadre conceptuel, fondements théoriques et état de l'art doctrinal]
Section 1 : [Premier axe théorique majeur]
Paragraphe 1 : [Approfondissement notionnel et définitions clés]
A. [Élément conceptuel A]
B. [Élément conceptuel B]
C. [Élément conceptuel C]
Paragraphe 2 : [Typologies, catégories et approches doctrinales]
A. [Typologie A]
B. [Typologie B]
C. [Typologie C]
Section 2 : [Confrontation des théories et débats d'auteurs]
Paragraphe 1 : [Analyse comparative des doctrines]
A. [Théorie A]
B. [Théorie B]
C. [Théorie C]

Chapitre deuxième : [Cadre contextuel, institutionnel ou méthodologique]
Section 1 : [Champ d'investigation et environnement empirique]
Paragraphe 1 : [Caractérisation du terrain d'enquête]
A. [Aspect A]
B. [Aspect B]
Paragraphe 2 : [Cadre réglementaire ou contextuel]
A. [Composante A]
B. [Composante B]
Section 2 : [Protocole d'investigation et collecte des données]
Paragraphe 1 : [Échantillonnage, instruments et variables]
A. [Méthode de collecte]
B. [Outils d'enquête]
Paragraphe 2 : [Traitement et fiabilisation des informations]
A. [Critères de validité]
B. [Limites inhérentes]

Chapitre troisième : [Présentation, analyse critique et discussion des résultats]
Section 1 : [Analyse descriptive des données observées]
Paragraphe 1 : [Données empiriques quantitatives ou qualitatives]
A. [Constat A]
B. [Constat B]
Paragraphe 2 : [Interprétation des résultats de terrain]
A. [Déduction A]
B. [Déduction B]
Section 2 : [Discussion doctrinale et confrontation aux hypothèses]
Paragraphe 1 : [Validation ou infirmation des hypothèses initiales]
A. [Confirmation de l'hypothèse 1]
B. [Nuance de l'hypothèse 2]
Paragraphe 2 : [Apports scientifiques et confrontation aux auteurs]
A. [Concordance avec les travaux antérieurs]
B. [Divergences constatées]

Chapitre quatrième : [Perspectives critiques, limites et recommandations opérationnelles]
Section 1 : [Implications pratiques et limites du modèle]
Paragraphe 1 : [Limites méthodologiques et biais observés]
Paragraphe 2 : [Portée pratique pour le secteur étudié]
Section 2 : [Recommandations stratégiques et axes prospectifs]
Paragraphe 1 : [Actions concrètes à court et moyen termes]
A. [Recommandation prioritaire A]
B. [Recommandation prioritaire B]
Paragraphe 2 : [Pistes d'investigations futures]

CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE`;
  } else if (/these|livre|ebook|roman/.test(typeId)) {
    structureExemple = `STRUCTURE EN GRANDES PARTIES :
INTRODUCTION
PREMIÈRE PARTIE : [Cadre fondamental et doctrinal]
Titre I : [Titre fondamental I]
Chapitre premier : [Développement conceptuel]
Section 1 : [Section thématique]
DEUXIÈME PARTIE : [Cadre empirique et analytique]
Titre I : [Titre analytique I]
Chapitre premier : [Développement des données]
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
Conçois un plan universitaire exhaustif, hautement réfléchi, parfaitement conforme aux meilleurs mémoires scientifiques publiés.

${structureExemple}

CONSIGNES ABSOLUES :
- Interdiction formelle de proposer un plan limité à un seul chapitre. Rédige au moins 3 à 4 chapitres consistants.
- Uniquement les intitulés numérotés, ligne par ligne.
- STRICTEMENT AUCUN DÉVELOPPEMENT ni explication pendant l'étape du plan.
- L'introduction commence obligatoirement par les chiffres romains I à VIII.
- Aucune mention d'université, de faculté ni de salutation.
- LA BIBLIOGRAPHIE SE SITUE EXCLUSIVEMENT TOUT À LA FIN DU TRAVAIL, JAMAIS DANS L'INTRODUCTION.`;
}
