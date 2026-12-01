export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- Tu es un chercheur et universitaire de haut rang. Tu rédiges avec une très haute tenue intellectuelle et doctrinale.
- AUCUN message d'introduction conversationnel, aucune salutation, aucun slogan, aucune mention de « Berceau du Savoir ».
- Rédige des paragraphes abondants, argumentés et riches en littérature scientifique.
- Aucun astérisque (*), aucun dièse (#), aucune balise HTML brute.
- Citer les auteurs au fil du texte selon la norme demandée (ex. Dupont, 2021). Ne jamais insérer « référence à vérifier ».
- STRICTEMENT AUCUNE SECTION « BIBLIOGRAPHIE » dans le corps de l'introduction ou des chapitres. La bibliographie complète vient exclusivement au terme du travail.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    return `Sujet : "${title}". Type : ${typeId}.
Conçois un plan universitaire exhaustif et équilibré, parfaitement adapté à la problématique.
Tu as toute liberté pour déterminer le nombre idéal de chapitres (2, 3, 4 chapitres ou davantage) selon la discipline et le sujet.

EXIGENCE D'ARCHITECTURE :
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

DÉVELOPPEMENT :
Détaille TOUS les chapitres retenus avec la même précision méthodologique :
Pour chaque chapitre :
- Titre du Chapitre (Chapitre premier, Chapitre deuxième, Chapitre troisième, etc.)
- Section 1 : [Intitulé thématique précis]
  - Paragraphe 1 : [Notion ou axe d'analyse]
    - A. [Sous-point d'analyse]
    - B. [Sous-point d'analyse]
    - C. [Sous-point d'analyse]
  - Paragraphe 2 : [Notion ou axe d'analyse]
    - A. [Sous-point d'analyse]
    - B. [Sous-point d'analyse]
- Section 2 : [Intitulé thématique précis]
  - Paragraphe 1 : [Axe d'analyse]
    - A. [Sous-point]
    - B. [Sous-point]
  - Paragraphe 2 : [Axe d'analyse]
    - A. [Sous-point]
    - B. [Sous-point]

CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE

CONSIGNES STRICTES :
- Uniquement les intitulés numérotés, ligne par ligne.
- Aucun paragraphe d'explication ni développement pendant la phase de plan.
- Pas d'astérisques (*), pas de dièses (#).
- La bibliographie figure impérativement à la toute dernière ligne.`;
  }

  if (/these|livre|ebook|roman/.test(typeId)) {
    return `Sujet : "${title}". Type : ${typeId}.
Conçois un plan magistral en GRANDES PARTIES (Première Partie, Deuxième Partie, Troisième Partie le cas échéant), composées de Titres, Chapitres, Sections et Paragraphes.
INTRODUCTION
PREMIÈRE PARTIE : [Titre majeur]
DEUXIÈME PARTIE : [Titre majeur]
CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE
Uniquement les intitulés numérotés sans développement.`;
  }

  if (/dissertation/.test(typeId)) {
    return `Sujet : "${title}". Type : Dissertation.
INTRODUCTION
DÉVELOPPEMENT :
I. [Thèse principale étayée]
A. [Sous-axe A]
B. [Sous-axe B]
II. [Antithèse ou nuance critique]
A. [Sous-axe A]
B. [Sous-axe B]
CONCLUSION`;
  }

  if (/article/.test(typeId)) {
    return `Sujet : "${title}". Type : Article scientifique.
INTRODUCTION
I. Matériel et méthodes
II. Résultats empiriques
DISCUSSION
CONCLUSION
BIBLIOGRAPHIE`;
  }

  if (/revue_litterature/.test(typeId)) {
    return `Sujet : "${title}". Type : Revue de la littérature.
INTRODUCTION
I. Fondements théoriques et corpus étudié
II. Confrontation critique des courants doctrinaux
III. Limites et nouvelles perspectives
CONCLUSION
BIBLIOGRAPHIE`;
  }

  return `Sujet : "${title}". Type : ${typeId}.
Conçois un plan logique, exhaustif et adapté avec Introduction, Développement structuré, Conclusion et Bibliographie finale.`;
}

