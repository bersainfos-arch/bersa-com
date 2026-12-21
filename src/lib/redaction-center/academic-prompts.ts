export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- ORDRE FINAL OBLIGATOIRE POUR TOUS LES DOCUMENTS : après la conclusion, rédige d'abord la BIBLIOGRAPHIE, ensuite les ANNEXES, et termine par la TABLE DES MATIÈRES. Aucun chapitre, aucune introduction ni aucun développement ne doit reprendre après la conclusion.
- Tu es un chercheur et universitaire de haut rang. Tu rédiges avec une très haute tenue intellectuelle et doctrinale.
- AUCUN message d'introduction conversationnel, aucune salutation, aucun slogan, aucune mention de « Berceau du Savoir ».
- Rédige des paragraphes abondants, argumentés et riches en littérature scientifique.
- OBLIGATION ABSOLUE DE CHAPEAU INTRODUCTIF : Tout titre ou sous-titre de niveau supérieur annonçant des subdivisions (introduction générale annonçant ses rubriques, chapitre annonçant des sections, section annonçant des paragraphes, paragraphe annonçant des sous-points A, B, C) DOIT débuter par un chapeau rédigé (1 à 2 paragraphes substantiels qui introduisent le sujet, expliquent la démarche et annoncent expressément les points ou sous-points qui vont suivre). Ne passe JAMAIS directement d'un titre à sa première subdivision sans ce chapeau introductif.
- Sépare chaque paragraphe d'idée par une ligne vide ; chaque paragraphe développe une idée principale, son explication, son appui documentaire ou son exemple, puis une transition naturelle.
- Mets chaque titre, chapitre, section, paragraphe structurant et sous-point sur sa propre ligne ; le rendu du document les affiche en gras.
- INTERDICTION D'ÉTIQUETTES DE TRANSITION : N'écris JAMAIS les mots « Transition : », « [Transition] », « Phrase de transition : » ou « Liaison : » comme titre ou étiquette. Rédige directement une phrase de liaison fluide intégrée à la fin du paragraphe ou au début du suivant.
- Dans les chapitres, ouvre chaque chapitre par un chapeau qui annonce ses sections ; développe chaque section et sous-point en plusieurs paragraphes substantiels ; termine chaque chapitre par une transition rédigée sobre vers le suivant.
- INTRODUCTION : toutes les rubriques principales placées sous le titre INTRODUCTION doivent être numérotées en chiffres romains majuscules dans l'ordre (I., II., III., IV., V., VI., VII., VIII.). Les sous-rubriques utilisent A., B., C., puis 1., 2., 3.
- Aucun astérisque (*), aucun dièse (#), aucune balise HTML brute.
- STRICTEMENT AUCUNE SECTION « BIBLIOGRAPHIE » dans le corps de l'introduction ou des chapitres. La bibliographie complète vient exclusivement au terme du travail.
`;

export function getDocumentStructurePrompt(typeId: string, title: string): string {
  if (/rapport_stage/.test(typeId)) {
    return `Sujet : "${title}". Type : Rapport de stage.
INTRODUCTION GÉNÉRALE
I. Présentation de l'organisme d'accueil
II. Présentation du service et du cadre du stage
III. Objectifs et méthodologie du stage
IV. Activités et missions réalisées
V. Analyse des acquis, difficultés et compétences développées
VI. Recommandations et perspectives
CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE
ANNEXES (1 à 2 pages : fiches techniques ou attestations)
TABLE DES MATIÈRES
Construis des sous-titres adaptés. Uniquement les intitulés numérotés, un par ligne.`;
  }

  if (/etude_cas/.test(typeId)) {
    return `Sujet : "${title}". Type : Étude de cas.
INTRODUCTION
I. Présentation et délimitation du cas
II. Cadre conceptuel et critères d'analyse
III. Exposé des faits et données disponibles
IV. Diagnostic et analyse critique
V. Options de résolution et recommandations
CONCLUSION
BIBLIOGRAPHIE
ANNEXES (1 à 2 pages : documents de cadrage ou tableaux de données)
TABLE DES MATIÈRES
Détaille les sous-titres adaptés au cas. Uniquement les intitulés, un par ligne.`;
  }

  if (/protocole_recherche/.test(typeId)) {
    return `Sujet : "${title}". Type : Protocole de recherche.
I. Titre et résumé du projet
II. Contexte, justification et état de la question
III. Problématique, questions et hypothèses
IV. Objectifs général et spécifiques
V. Cadre conceptuel et revue ciblée
VI. Méthodologie (type d'étude, population, variables, collecte et analyse)
VII. Considérations éthiques et limites
VIII. Chronogramme et ressources
IX. Résultats attendus et valorisation
BIBLIOGRAPHIE
ANNEXES (guide d'enquête ou fiche de consentement)
TABLE DES MATIÈRES
Développe les sous-titres méthodologiques. Uniquement les intitulés, un par ligne.`;
  }

  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    return `Sujet : "${title}". Type : ${typeId}.
Conçois un plan universitaire exhaustif et équilibré, parfaitement adapté à la problématique, à la discipline et aux usages des mémoires de fin d'études.
RÈGLE STRICTE SUR LE NOMBRE DE CHAPITRES :
- Structure obligatoirement le corps du travail en 2 ou 3 chapitres au maximum :
  * Soit une architecture binaire en deux grands chapitres (Chapitre premier : Cadre théorique et conceptuel ; Chapitre deuxième : Cadre empirique et analyse pratique).
  * Soit une architecture ternaire en trois chapitres (Chapitre premier : Revue doctrinale ; Chapitre deuxième : Méthodologie et diagnostic de terrain ; Chapitre troisième : Résultats, discussions et perspectives stratégiques).
- Ne génère jamais de quatrième chapitre pour un mémoire de fin d'études.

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
1. [Première méthode adaptée au domaine]
2. [Deuxième méthode adaptée au domaine]
3. [Troisième méthode adaptée au domaine]
B. Techniques de recherche
1. [Première technique adaptée au domaine]
2. [Deuxième technique adaptée au domaine]
3. [Troisième technique adaptée au domaine]
VII. Difficultés rencontrées
VIII. Organisation du travail

CORPS DU MÉMOIRE (2 ou 3 chapitres selon l'architecture choisie) :
Chapitre premier : [Intitulé thématique précis]
Section 1 : [Intitulé conceptuel précis]
Paragraphe 1 : [Axe d'analyse]
A. [Sous-point d'analyse]
B. [Sous-point d'analyse]
Paragraphe 2 : [Axe d'analyse]
A. [Sous-point]
B. [Sous-point]
Section 2 : [Intitulé conceptuel précis]
(même détail : paragraphes et sous-points A, B)
Chapitre deuxième : [Intitulé empirique ou analytique précis]
(même détail méthodique)

CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE
ANNEXES (1 à 2 pages au maximum : guide d'entretien, questionnaire d'enquête ou document juridique de référence)
TABLE DES MATIÈRES

CONSIGNES STRICTES :
- Uniquement les intitulés numérotés, ligne par ligne.
- Aucun paragraphe d'explication ni développement pendant la phase de plan.
- Pas d'astérisques (*), pas de dièses (#).
- Ordre final obligatoire : BIBLIOGRAPHIE, ANNEXES, puis TABLE DES MATIÈRES.`;
  }

  if (/these/.test(typeId)) {
    return `Sujet : "${title}". Type : Thèse de doctorat.
Élabore un plan doctoral complet, original, démonstratif et adapté à la discipline, à la nature de la recherche et aux règles de l'établissement. Le plan doit permettre de démontrer une contribution scientifique identifiable, et non simplement d'accumuler des chapitres.

PRINCIPES DE CONSTRUCTION :
- Ne présume pas qu'une architecture unique convient à toutes les disciplines. Propose généralement deux à quatre parties principales, mais ajuste leur nombre et leur intitulé à la question, au terrain, à la méthode et aux usages disciplinaires.
- Chaque partie comporte des chapitres cohérents ; chaque chapitre comporte des sections ; les subdivisions sont précises, équilibrées et non redondantes.
- Chaque titre doit exprimer une fonction scientifique claire et être directement lié au sujet. Évite les intitulés vagues comme « Généralités », « Considérations générales » ou « Divers ».
- Distingue le cadre théorique, l'état de l'art, la méthode, les matériaux/données, l'analyse, la discussion et la contribution lorsque cela est pertinent. Ne crée pas de partie artificielle si elle ne sert pas la démonstration.
- Pour une thèse empirique, prévois la population ou le corpus, l'échantillonnage, les instruments, les variables/catégories, les procédures d'analyse, la robustesse et les limites, selon la discipline.
- Pour une thèse juridique ou doctrinale, prévois l'analyse des sources normatives, de la jurisprudence et de la doctrine, la comparaison des interprétations et la démonstration critique. Ne suppose pas qu'une enquête de terrain est obligatoire.
- Pour une thèse expérimentale, technique ou informatique, prévois le protocole, les matériaux, l'architecture ou le dispositif, les critères d'évaluation, les résultats reproductibles et les limites.
- Pour une thèse théorique ou bibliographique, prévois la méthode de sélection et de critique des travaux, la synthèse des controverses et l'apport propre.
- N'invente aucune donnée, aucun terrain, aucun résultat, aucune référence ni aucune exigence institutionnelle. Signale les éléments qui devront être précisés par le doctorant ou son établissement.

INTRODUCTION GÉNÉRALE :
I. Contexte scientifique et justification du sujet
II. État de la question et revue critique de la littérature
III. Lacunes scientifiques et originalité de la recherche
IV. Problématique et formulation du problème
V. Questions de recherche
VI. Hypothèses, propositions ou axes directeurs, selon la discipline
VII. Objectif général et objectifs spécifiques
VIII. Intérêt scientifique, théorique, méthodologique, institutionnel et sociétal
IX. Délimitation et périmètre de l'étude
X. Définition opératoire des concepts essentiels
XI. Cadre théorique, conceptuel ou analytique
XII. Méthodologie générale et justification des choix
XIII. Sources, corpus, terrain ou matériaux étudiés
XIV. Difficultés prévisibles et limites initiales
XV. Structure de la thèse et logique de démonstration

CORPS DE LA THÈSE :
- Construis les parties principales selon les étapes réelles de la démonstration.
- Dans chaque partie, prévois une introduction de partie, des chapitres progressifs, des sections et des subdivisions utiles.
- Dans chaque chapitre, identifie clairement la question traitée, les arguments, les éléments de preuve attendus et le résultat intermédiaire.
- Prévois une discussion transversale qui confronte les résultats aux travaux antérieurs, aux hypothèses et aux limites.
- Fais apparaître explicitement le chapitre ou la section qui expose la contribution originale, les implications et les pistes de recherche futures, lorsque la discipline s'y prête.

CONCLUSION GÉNÉRALE :
- Bilan synthétique du cheminement scientifique
- Réponse argumentée à la problématique et aux questions
- Évaluation des hypothèses ou propositions
- Résultats principaux et contribution originale
- Limites méthodologiques et scientifiques
- Recommandations ou implications, si pertinentes
- Perspectives de recherche

ÉLÉMENTS DE FIN :
BIBLIOGRAPHIE / RÉFÉRENCES
ANNEXES pertinentes et réellement utiles (instruments, corpus, données complémentaires, protocoles, documents autorisés)
TABLE DES MATIÈRES

FORMAT DE SORTIE :
- Retourne uniquement les intitulés hiérarchisés, un par ligne, sans paragraphes explicatifs.
- Utilise des niveaux cohérents : parties, chapitres, sections, paragraphes et sous-points.
- Ne fixe pas artificiellement un nombre identique de chapitres pour toutes les thèses.
- N'ajoute pas de résultats, de références ou de données fictives.
- Si une norme institutionnelle ou un plan fourni existe, il prévaut sur cette structure indicative.`;
  }

  return `Sujet : "${title}". Type : Travail universitaire.
INTRODUCTION
I. Cadre contextuel et problématique
II. Méthodes et approche
III. Résultats et discussions
CONCLUSION
BIBLIOGRAPHIE
ANNEXES (1 à 2 pages ciblées)
TABLE DES MATIÈRES
Uniquement les intitulés numérotés, un par ligne, sans * ni #.`;
}

export type SectionRole = 'abstract' | 'introduction' | 'conclusion' | 'body';

export function sectionRole(title: string): SectionRole {
  const t = title.toLowerCase();
  if (/^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(t)) return 'abstract';
  if (/^introduction\b/i.test(t)) return 'introduction';
  if (/^conclusion\b/i.test(t)) return 'conclusion';
  return 'body';
}

export function sectionWordTarget(
  role: SectionRole,
  totalWords: number,
  chapterCount = 1,
  sectionRoles?: SectionRole[],
  sectionIndex = 0
): number {
  const safeTotal = Math.max(1, Math.floor(totalWords));
  const roles = sectionRoles ?? ['introduction', ...Array.from({ length: Math.max(1, chapterCount) }, () => 'body' as SectionRole), 'conclusion'];
  const hasAbstract = roles.includes('abstract') || role === 'abstract';
  const hasIntroduction = roles.includes('introduction') || role === 'introduction';
  const hasConclusion = roles.includes('conclusion') || role === 'conclusion';
  const abstract = hasAbstract ? Math.max(1, Math.round(safeTotal * 0.01)) : 0;
  const introduction = hasIntroduction ? Math.round(safeTotal * 0.15) : 0;
  const conclusion = hasConclusion ? Math.round(safeTotal * 0.05) : 0;
  if (role === 'abstract') return abstract;
  if (role === 'introduction') return introduction;
  if (role === 'conclusion') return conclusion;

  const regularCount = Math.max(1, roles.filter(item => item !== 'abstract' && item !== 'introduction' && item !== 'conclusion').length);
  const regularIndex = roles.slice(0, sectionIndex).filter(item => item !== 'abstract' && item !== 'introduction' && item !== 'conclusion').length;
  const remaining = Math.max(regularCount, safeTotal - abstract - introduction - conclusion);
  const base = Math.floor(remaining / regularCount);
  const remainder = remaining - base * regularCount;
  return base + (regularIndex < remainder ? 1 : 0);
}

export function countDocumentWords(text: string): number {
  if (!text) return 0;
  // Un mot est une suite de lettres/chiffres Unicode ; les formes avec apostrophe
  // ou trait d'union restent un seul mot (ex. aujourd'hui, est-elle, RDC-2026).
  // Les signes de ponctuation isolés et les espaces multiples ne sont jamais comptés.
  const words = text.normalize('NFC').match(/[\p{L}\p{N}]+(?:['’‐‑‒–—-][\p{L}\p{N}]+)*/gu);
  return words?.length ?? 0;
}

export function outlineHeadingCount(outline: string): number {
  return Math.max(1, outline.split('\n').map(l => l.trim()).filter(Boolean).length);
}

/** Budget global de rédaction : le document complet peut atteindre 262 144 tokens estimés. */
export const MAX_DOCUMENT_OUTPUT_TOKENS = 262_144;
/** Estimation prudente pour le français ; ce n'est pas un comptage tokenizer exact. */
export const ESTIMATED_TOKENS_PER_WORD = 1.8;
export const MAX_DOCUMENT_OUTPUT_WORDS = Math.floor(MAX_DOCUMENT_OUTPUT_TOKENS / ESTIMATED_TOKENS_PER_WORD);
/** Le document est produit en blocs successifs, jamais en une seule réponse géante. */
export const DOCUMENT_GENERATION_CHUNK_WORDS = 1_600;

export function estimateDocumentTokensFromWords(words: number): number {
  if (!Number.isFinite(words) || words < 0) throw new Error('Le nombre de mots doit être positif ou nul.');
  return Math.ceil(Math.floor(words) * ESTIMATED_TOKENS_PER_WORD);
}

export function requestedDocumentWordCount(data: { length?: string; wordCount?: number }): number {
  if (data.wordCount && data.wordCount > 0) return data.wordCount;
  switch (data.length) {
    case 'court': return 5000;
    case 'moyen': return 10000;
    case 'long': return 25000;
    case 'tres_long': return 50000;
    default: return 10000;
  }
    }
function formatCitationStyleInstruction(style = 'APA'): string {
  const normalized = (style || 'APA').toUpperCase();
  if (normalized.includes('CHICAGO')) {
    return `Style de citation obligatoire : CHICAGO (auteur-date). Insère impérativement des références au fil du texte immédiatement après chaque idée, donnée ou théorie (ex. (Dupont 2021, 45) ou (Esambo 2018)).`;
  }
  if (normalized.includes('HARVARD')) {
    return `Style de citation obligatoire : HARVARD. Insère des références au fil du texte immédiatement après chaque idée ou doctrine (ex. (Dupont, 2021, p. 45)).`;
  }
  if (normalized.includes('VANCOUVER')) {
    return `Style de citation obligatoire : VANCOUVER. Insère des repères numériques ordonnés consécutifs entre crochets [1], [2], [3] immédiatement après chaque affirmation ou source mobilisée.`;
  }
  if (normalized.includes('ISO') || normalized.includes('690')) {
    return `Style de citation obligatoire : ISO 690. Insère les références doctrinales sous la forme (AUTEUR, Année) ou (AUTEUR, Année, p. xx) après chaque idée ou concept.`;
  }
  if (normalized.includes('MLA')) {
    return `Style de citation obligatoire : MLA. Insère les références au fil du texte sous la forme (Auteur 45) immédiatement après chaque idée citée.`;
  }
  return `Style de citation obligatoire : APA (7e édition). Insère impérativement des références auteur-date au fil du texte après chaque idée, analyse ou concept emprunté (ex. (Dupont, 2021) ou (Esambo, 2020, p. 112)).`;
}

export function sectionDirectives(
  role: SectionRole,
  outline: string,
  majorTitles: string[],
  targetWords = 1800,
  citationStyle = 'APA',
  opening = true,
  disciplineContext = ''
): string {
  const citationRule = formatCitationStyleInstruction(citationStyle);

  const common = `RÈGLES DE FOND ET DE FORME :
- Atteins une cible de ${targetWords} mots réels pour ce bloc (hors titres). Ne t'arrête pas avant d'avoir atteint au minimum cette cible ; vise une marge maximale de 2 % au-dessus.
- MÉTHODE DE RÉDACTION DE HAUT NIVEAU : construis un raisonnement original, précis et progressif. Chaque paragraphe doit porter une idée directrice identifiable, l'expliquer, l'étayer par une source, une règle, une donnée ou un exemple pertinent, en discuter la portée et la relier à la problématique.
- DÉMONSTRATION, PAS DE REMPLISSAGE : distingue les faits, les règles applicables, les positions doctrinales, l'analyse personnelle et les conséquences. Compare les thèses concurrentes, expose les limites et objections sérieuses, puis justifie la conclusion retenue.
- DENSITÉ ET COHÉRENCE : privilégie des paragraphes développés et substantiels, des articulations logiques explicites, des transitions naturelles et une progression sans répétitions. Chaque sous-point doit recevoir un traitement réel, proportionné à son importance.
- FIDÉLITÉ AU PLAN : traite tous les intitulés de l'outline dans leur ordre exact. Recopie chaque intitulé sans le fusionner, le renommer, le déplacer ou le remplacer. N'anticipe pas une rubrique suivante et ne considère jamais une rubrique comme traitée si son contenu manque.
- FIABILITÉ DOCUMENTAIRE : ne fabrique jamais un auteur, un ouvrage, une décision, un article de loi, une citation, une date, une page ou une statistique. Si une référence n'est pas vérifiable dans les sources reçues ou dans tes connaissances fiables, formule prudemment l'analyse sans inventer de référence.
- CITATIONS ET TRAÇABILITÉ :
  * ${citationRule}
  * Cite les sources lorsqu'une idée, une donnée, une théorie, une règle ou une citation leur est attribuable ; la densité des références dépend du type de document et de la discipline.
  * N'ajoute jamais une référence simplement pour remplir un paragraphe. Ne fabrique ni auteur, ni titre, ni date, ni page, ni DOI, ni décision.
  * Si les sources fournies ne permettent pas de vérifier une affirmation, signale le besoin de vérification au lieu d'inventer une citation.
- OBLIGATION DE CHAPEAU INTRODUCTIF : Tout titre comportant des subdivisions (parties, chapitres, sections, paragraphes, sous-points) s'ouvre par 1 à 2 paragraphes substantiels qui situent l'objet et annoncent les subdivisions avant d'aborder la première division. Ne saute jamais directement au sous-titre.
- SOUS-POINTS ET PARAGRAPHES : Développe chaque sous-point (A., B., C., 1., 2., 3.) en plusieurs paragraphes d'idées argumentés, séparés par une ligne vide.
- Recopie chaque intitulé dans le même ordre, seul sur sa ligne, pour qu'il soit affiché en gras, SAUF « VIII. Organisation du travail » : cette dernière rubrique doit être rédigée en paragraphe continu sans aucun titre ni étiquette.
- INTERDICTION D'ÉTIQUETTE « TRANSITION » : N'écris jamais « Transition : », « [Transition] » ou « Phrase de transition : ». Assure la transition naturellement dans le flux rédactionnel.
- Discipline et contexte à respecter : ${disciplineContext || 'déduire prudemment du sujet et des consignes'}.`;

  if (role === 'abstract') {
    return `RÉSUMÉ / ABSTRACT — cible approximative : ${targetWords} mots.
- Présente en un seul bloc concis le contexte, l'objectif, la démarche, et les perspectives attendues.
- Rédige un résumé autonome, clair et fluide.`;
  }

  if (role === 'introduction') {
    return `${common}
INTRODUCTION GÉNÉRALE :
- Ouvre l'introduction par un premier paragraphe de cadrage général annonçant l'objet de recherche.
- I. CONTEXTE ET ÉTAT DE LA QUESTION :
  * Développe un véritable état de la question doctrinalement étayé en au moins 5 à 7 paragraphes riches.
  * Mobilise impérativement entre 4 et 6 auteurs majeurs de référence ayant déjà abordé la question dans la discipline.
  * Confronte les convergences et les divergences doctrinales entre ces auteurs.
  * Termine impérativement l'état de la question par un paragraphe mettant en relief la PARTICULARITÉ, L'ORIGINALITÉ ET L'APPORT PROPRE DU PRÉSENT TRAVAIL.
- II. PROBLÉMATIQUE :
  * Développe en plusieurs paragraphes : constat de départ, contradiction ou vide juridique/scientifique, question principale de recherche et questions secondaires.
- III. HYPOTHÈSES DE RECHERCHE :
  * Formule avec rigueur l'hypothèse principale et les hypothèses opérationnelles.
- IV. CHOIX ET INTÉRÊTS DU SUJET :
  * Débute par un chapeau annonçant le choix et les trois dimensions d'intérêt (théorique, pratique, social).
- V. DÉLIMITATION DU SUJET :
  * Débute par un chapeau annonçant les délimitations (spatiale, temporelle, matérielle).
- VI. MÉTHODES ET TECHNIQUES DE RECHERCHE :
  * Débute par un chapeau général.
  * A. Méthodes de recherche (avec chapeau introductif et 3 méthodes développées).
  * B. Techniques de recherche (avec chapeau introductif et 3 techniques développées).
- VII. DIFFICULTÉS RENCONTRÉES :
  * Analyse des contraintes documentaires ou de terrain et solutions apportées.
- Dernier paragraphe de l'introduction : rédige directement un paragraphe de liaison fluide qui présente brièvement l'enchaînement logique des chapitres : ${majorTitles.join(' ; ') || 'selon le plan validé'}.
  * INTERDICTION D'AFFICHER UN TITRE « PLAN », « ANNONCE DU PLAN » ou « VIII. ORGANISATION DU TRAVAIL » dans le texte rédigé. Le dernier paragraphe de l'introduction est directement rédigé en prose, sans titre, liste ni étiquette.
  * N'insère ni liste de chapitres ni copie du plan validé dans ce paragraphe ; explique leur articulation en prose continue, puis passe directement au titre du premier chapitre.
Intitulés à traiter :
${outline}`;
  }

  if (role === 'conclusion') {
    return `CONCLUSION GÉNÉRALE — rédige une conclusion unique et complète, d'environ ${targetWords} mots.
- N'ajoute aucun sous-titre intermédiaire ; rédige une seule séquence cohérente et termine définitivement le travail.
- N'écris jamais « suite », « suite et approfondissement » ou « deuxième partie ».
- Réponds clairement à la problématique formulée dans l'introduction.
- Fais la synthèse analytique des résultats et apports de chaque chapitre sans répétition mécanique.
- Discute la validation des hypothèses (confirmées ou nuancées).
- Dégage les limites méthodologiques et formule des recommandations pratiques et scientifiques hiérarchisées.
- Termine par une ouverture prospective pertinente, sans introduire de bibliographie dans la conclusion.`;
  }

  return `${common}
DÉVELOPPEMENT DU CORPS DU TRAVAIL :
- ${opening ? 'Commence impérativement par un chapeau substantiel qui situe l’objet du chapitre et annonce ses différentes sections.' : 'Poursuis le raisonnement sans répéter le chapeau général.'}
- Sous chaque section, insère un chapeau annonçant les paragraphes structurants.
- Sous chaque paragraphe, traite les sous-points A, B, C en plusieurs paragraphes d'idées solides, étayés par des doctrines, des jurisprudences, des données ou des exemples réels.
- Rédige des phrases de liaison fluides entre les sections pour garantir la continuité du raisonnement.
Intitulés à développer intégralement :
${outline}`;
}

export function bibliographyDirectives(style: string, subject: string, typeId = ''): string {
  const context = `${subject} ${typeId}`.toLowerCase();
  const law = /droit|juridique|loi|constitution|p[ée]nal|civil|crimin|administratif|jurisprudence/.test(context);
  const health = /m[ée]decine|sant[ée]|clinique|infirmi|pharmac|biom[ée]d|[ée]pid[ée]mi|nutrition/.test(context);
  const engineering = /ing[ée]nier|informatique|logiciel|r[ée]seau|t[ée]l[ée]com|[ée]lectric|m[ée]canique|g[ée]nie civil/.test(context);
  const economics = /[ée]conom|finance|comptabil|gestion|entreprise|marketing|commerce|management/.test(context);

  let rubriques = 'I. Ouvrages scientifiques et manuels de référence ; II. Articles scientifiques et revues spécialisées ; III. Thèses, mémoires et travaux universitaires ; IV. Rapports et documents institutionnels ; V. Sources électroniques et webographie';
  let disciplineRules = 'Privilégie les ouvrages académiques, articles évalués par les pairs et publications officielles du domaine.';

  if (law) {
    rubriques = 'I. Instruments juridiques (A. Internationaux ; B. Régionaux ; C. Textes nationaux et réglementaires) ; II. Jurisprudence (décisions de cours et tribunaux vérifiées) ; III. Doctrine (1. Traités et ouvrages ; 2. Articles de doctrine ; 3. Thèses et mémoires) ; IV. Documents officiels ; V. Webographie';
    disciplineRules = `BIBLIOGRAPHIE JURIDIQUE OBLIGATOIRE :
- Classement rigoureux dans cet ordre exact : Instruments juridiques, Jurisprudence, Doctrine (ouvrages, articles, thèses), Documents officiels, Webographie.
- Pour chaque auteur : NOM en majuscules, initiales ou prénom, titre exact de l'ouvrage, lieu d'édition, maison d'édition, année.
- Classe les auteurs par ordre alphabétique strict à l'intérieur de chaque rubrique.`;
  } else if (health) {
    rubriques = 'I. Lignes directrices et recommandations officielles (OMS, autorités de santé) ; II. Articles scientifiques et revues systématiques ; III. Traités et manuels médicaux ; IV. Rapports cliniques ; V. Ressources électroniques';
    disciplineRules = 'Privilégie les recommandations officielles et articles indexés évalués par les pairs.';
  } else if (engineering) {
    rubriques = 'I. Normes, standards et référentiels techniques ; II. Articles scientifiques et actes de conférences (IEEE, ACM...) ; III. Manuels et ouvrages spécialisés ; IV. Documentation technique officielle ; V. Webographie';
    disciplineRules = 'Privilégie les standards reconnus, la documentation constructeur et les publications scientifiques.';
  } else if (economics) {
    rubriques = 'I. Ouvrages fondamentaux et manuels spécialisés ; II. Articles de recherche et revues économiques ; III. Rapports d’institutions financières et statistiques (Banque Centrale, FMI, Banque Mondiale...) ; IV. Thèses et mémoires ; V. Webographie';
    disciplineRules = 'Privilégie les publications empiriques, séries statistiques fiables et revues à comité de lecture.';
  }

  return `BIBLIOGRAPHIE GÉNÉRALE ACADÉMIQUE — Norme demandée : ${style}.
- Rubriques obligatoires classées : ${rubriques}.
- Règles disciplinaires : ${disciplineRules}
- EXHAUSTIVITÉ : reprends les auteurs, ouvrages, articles, textes juridiques, décisions, rapports et ressources réellement cités ou mobilisés dans TOUT le document, y compris l'introduction et chaque chapitre. Ne limite pas la bibliographie aux seules sources du dernier chapitre.
- TRAÇABILITÉ : chaque entrée doit correspondre à une citation ou à une source réellement identifiable. N'invente jamais un auteur, un titre, un éditeur, une revue, un numéro, une date, une page, un DOI, une juridiction ou une URL. Si une donnée manque, omets-la plutôt que de la fabriquer.
- COMPLÉTUDE : pour un ouvrage, indique auteur, titre, lieu, éditeur et année lorsque ces données sont connues ; pour un article, auteur, titre, revue, volume/numéro, année et pages/DOI lorsqu'ils sont disponibles ; pour un texte juridique, intitulé officiel, numéro, date et publication officielle lorsqu'ils sont vérifiables ; pour une décision, juridiction, chambre, numéro ou référence, date et affaire lorsqu'ils sont connus ; pour une ressource web, organisme/auteur, titre, date si disponible, URL et date de consultation.
- CLASSEMENT : respecte l'ordre des rubriques indiqué ci-dessus, puis l'ordre alphabétique strict des auteurs dans chaque sous-rubrique. Les textes et décisions sont classés par institution/juridiction ou ordre chronologique cohérent, sans les mélanger à la doctrine.
- PRÉSENTATION : une référence par paragraphe, sans liste de sources fictives, sans doublon, sans commentaire, sans introduction et sans conclusion. Garde les titres des rubriques et sous-rubriques nécessaires.
- CONTRÔLE FINAL : vérifie que chaque référence est complète dans la mesure des informations disponibles, que chaque citation identifiable du corps est représentée et que les rubriques ne contiennent aucune entrée hors sujet. Utilise uniquement des références vérifiables. Pas de balises HTML.`;
}
