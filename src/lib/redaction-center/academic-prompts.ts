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
ANNEXES
Construis des sous-titres adaptés aux informations communiquées. N'invente ni dates, ni missions, ni résultats.`;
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
ANNEXES ET SOURCES (si nécessaires)
Détaille les sous-titres adaptés au cas. Distingue les faits fournis des hypothèses d'analyse.`;
  }

  if (/protocole_recherche/.test(typeId)) {
    return `Sujet : "${title}". Type : Protocole de recherche.
I. Titre et résumé du projet
II. Contexte, justification et état de la question
III. Problématique, questions et hypothèses
IV. Objectifs général et spécifiques
V. Cadre conceptuel et revue ciblée
VI. Méthodologie (type d'étude, population, échantillonnage, variables, collecte et analyse)
VII. Considérations éthiques et limites
VIII. Chronogramme et ressources
IX. Résultats attendus et valorisation
BIBLIOGRAPHIE
Développe les sous-titres méthodologiques sans inventer de données déjà collectées.`;
  }
  if (/memoire|protocole|rapport|etude_cas/.test(typeId)) {
    return `Sujet : "${title}". Type : ${typeId}.
Conçois un plan universitaire exhaustif et équilibré, parfaitement adapté à la problématique, à la discipline et aux usages des mémoires de fin d'études.
RÈGLE STRICTE SUR LE NOMBRE DE CHAPITRES :
- Structure obligatoirement le corps du travail en 2 ou 3 chapitres au maximum :
  * Soit une architecture binaire en deux grands chapitres (Chapitre premier : Cadre théorique et conceptuel ; Chapitre deuxième : Cadre empirique et analyse pratique).
  * Soit une architecture ternaire en trois chapitres si le sujet l'impose (Chapitre premier : Revue doctrinale ; Chapitre deuxième : Méthodologie et diagnostic de terrain ; Chapitre troisième : Résultats, discussions et perspectives stratégiques).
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
B. Techniques de recherche
VII. Difficultés rencontrées
VIII. Annonce du plan

CORPS DU TRAVAIL (n'écris jamais le mot « Développement » : passe directement de l'introduction au Chapitre premier) :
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

  if (/these/.test(typeId)) {
    return `Sujet : "${title}". Type : Thèse de doctorat.
Conçois librement un plan magistral, exhaustif et équilibré, conforme aux thèses soutenues dans cette discipline : deux ou trois GRANDES PARTIES, chacune divisée en Titres ou Chapitres, Sections, Paragraphes et sous-points.

INTRODUCTION GÉNÉRALE (numérotation romaine) :
I. Contexte et état de la question
II. Problématique
III. Hypothèses de recherche
IV. Choix et intérêts du sujet
A. Choix du sujet
B. Intérêts du sujet
V. Délimitation du sujet
VI. Méthodes et techniques de recherche
VII. Difficultés rencontrées
VIII. Annonce du plan

Pour CHAQUE partie, détaille tout avec la même précision (numérotation écrite en toutes lettres) :
PREMIÈRE PARTIE : [Intitulé]
Chapitre premier : [Intitulé]
Section première : [Intitulé]
Paragraphe premier : [Intitulé]
A. [Sous-point]
B. [Sous-point]
Paragraphe deuxième : [Intitulé]
A. [Sous-point]
B. [Sous-point]
Section deuxième : [Intitulé]
(même détail : paragraphes et sous-points A, B, C)
Chapitre deuxième : [Intitulé]
(même détail)
DEUXIÈME PARTIE : [Intitulé]
(même détail pour tous les chapitres, sections, paragraphes et sous-points)

CONCLUSION GÉNÉRALE
BIBLIOGRAPHIE

CONSIGNES : uniquement les intitulés, un par ligne, sans explication ni rédaction, sans * ni #. Chaque section contient au moins deux paragraphes et chaque paragraphe au moins deux sous-points. La bibliographie est la dernière ligne ; aucune table des matières.`;
  }

  if (/livre|ebook/.test(typeId)) {
    return `Sujet : "${title}". Type : Livre / Ebook.
Conçois librement un plan éditorial complet : AVANT-PROPOS, INTRODUCTION, puis des parties ou chapitres (Chapitre premier, Chapitre deuxième…) avec leurs sous-titres A, B, C, puis CONCLUSION et BIBLIOGRAPHIE.
Uniquement les intitulés, un par ligne, sans rédaction, sans * ni #.`;
  }

  if (/roman/.test(typeId)) {
    return `Sujet : "${title}". Type : Roman / Fiction.
Conçois librement la structure du récit : PROLOGUE, puis Chapitre premier, Chapitre deuxième… chacun avec un titre évocateur et deux à quatre scènes (A, B, C) indiquées par un court intitulé, puis ÉPILOGUE.
Uniquement les intitulés, un par ligne, sans rédaction, sans * ni #. Pas de bibliographie.`;
  }

  if (/dissertation/.test(typeId)) {
    return `Sujet : "${title}". Type : Dissertation.
INTRODUCTION
I. [Première grande idée]
A. [Sous-axe]
B. [Sous-axe]
II. [Deuxième grande idée, nuance ou antithèse]
A. [Sous-axe]
B. [Sous-axe]
III. [Dépassement, si le sujet s'y prête]
CONCLUSION
Uniquement les intitulés, un par ligne, sans * ni #.`;
  }

  if (/article/.test(typeId)) {
    return `Sujet : "${title}". Type : Article scientifique (IMRAD).
RÉSUMÉ
INTRODUCTION
I. Cadre théorique et revue de littérature
II. Matériel et méthodes
III. Résultats
IV. Discussion
CONCLUSION
BIBLIOGRAPHIE
Adapte librement les sous-titres (A, B, C) au sujet. Uniquement les intitulés, un par ligne.`;
  }

  if (/revue_litterature/.test(typeId)) {
    return `Sujet : "${title}". Type : Revue de la littérature.
INTRODUCTION
I. Méthode de sélection du corpus
II. Fondements théoriques
III. Confrontation critique des courants et résultats
IV. Lacunes et perspectives de recherche
CONCLUSION
BIBLIOGRAPHIE
Ajoute librement des sous-titres A, B, C. Uniquement les intitulés, un par ligne.`;
  }

  if (/travail_pratique/.test(typeId)) {
    return `Sujet : "${title}". Type : Travail pratique.
INTRODUCTION
I. Objectifs et cadre théorique
II. Matériel, méthodes ou démarche
III. Résultats ou réponses aux questions
IV. Analyse et discussion
CONCLUSION
BIBLIOGRAPHIE
Ajoute des sous-titres A, B, C adaptés. Uniquement les intitulés, un par ligne.`;
  }

  if (/expose/.test(typeId)) {
    return `Sujet : "${title}". Type : Exposé académique.
INTRODUCTION
I. [Premier axe]
A. [Point]
B. [Point]
II. [Deuxième axe]
A. [Point]
B. [Point]
III. [Troisième axe le cas échéant]
CONCLUSION
BIBLIOGRAPHIE
Uniquement les intitulés, un par ligne.`;
  }

  return `Sujet : "${title}". Type : ${typeId}.
Conçois librement un plan logique et exhaustif adapté à ce type de document : INTRODUCTION, des parties numérotées I, II, III avec sous-titres A, B, C, puis CONCLUSION et BIBLIOGRAPHIE.
Uniquement les intitulés, un par ligne, sans rédaction, sans * ni #.`;
}

export type SectionRole = 'introduction' | 'body' | 'conclusion';

export function sectionRole(title: string): SectionRole {
  if (/^introduction\b/i.test(title.trim())) return 'introduction';
  if (/^conclusion\b/i.test(title.trim())) return 'conclusion';
  return 'body';
}

/** Mots minimum visés par partie : la somme de toutes les parties atteint au moins le volume choisi. */
export function sectionWordTarget(role: SectionRole, totalWords: number, chapterCount: number): number {
  const conclusion = 550;
  const introduction = Math.min(6000, Math.max(1200, Math.round(totalWords * 0.12)));
  if (role === 'conclusion') return conclusion;
  if (role === 'introduction') return introduction;
  return Math.max(1500, Math.ceil((totalWords - introduction - conclusion) / Math.max(1, chapterCount)));
}

/** Nombre d'intitulés (titres, sections, paragraphes, sous-points) dans un extrait de plan. */
export function outlineHeadingCount(outline: string): number {
  return Math.max(1, outline.split('\n').map(l => l.trim()).filter(Boolean).length);
}

/** Découpe les intitulés d'une partie en groupes rédigés un par un (≈ 2 500 mots chacun) : aucun point n'est sauté et chaque envoi reste complet. */
export function outlineGroups(outline: string, sectionWords: number, wordsPerRequest = 2500): string[][] {
  const lines = outline.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [[]];
  const perLine = sectionWords / lines.length;
  const size = Math.max(1, Math.floor(wordsPerRequest / Math.max(1, perLine)));
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i += size) groups.push(lines.slice(i, i + size));
  return groups;
}

/** Paragraphes d'idée par intitulé : 2 à 5 selon la longueur disponible. */
export function paragraphsPerHeading(sectionWords: number, headingCount: number): number {
  const perHeading = sectionWords / Math.max(1, headingCount);
  return Math.min(5, Math.max(2, Math.round(perHeading / 220)));
}

/** Consignes de rédaction propres à chaque partie du document. */
export function sectionDirectives(
  role: SectionRole,
  outline: string,
  majorTitles: string[],
  paragraphs = 3,
  citationStyle = 'APA',
  opening = true
): string {
  const common = `RÈGLES DE FOND ET DE FORME :
- Rédige avec un niveau d'analyse scientifique et doctrinale très élevé.
- SOUS CHAQUE INTITULÉ (Titre, Chapitre, Section, Paragraphe ou Sous-point A, B, C) : Rédige obligatoirement 2 à 3 paragraphes distincts et abondants (120 à 220 mots par paragraphe), séparés par une ligne vide.
- INTITULÉS ET SOUS-POINTS : Recopie chaque intitulé seul sur sa ligne. Tous les sous-points A, B, C doivent être mis en évidence en gras (ex: **A. ...**, **B. ...**, **C. ...**).
- CITATIONS RÉELLES : Chaque paragraphe doit intégrer au moins une référence scientifique entre parenthèses selon la norme ${citationStyle} (ex: (Auteur, année, p. x)). Aucune référence inventée.
- Ne saute aucun point du plan et n'écris jamais le mot « Développement » comme titre.`;

  if (role === 'introduction') {
    return `${common}
STRUCTURE OBLIGATOIRE DE L'INTRODUCTION GÉNÉRALE :
1. ${opening ? "Ouvre par un paragraphe de présentation générale posant le sujet avec solennité." : "Poursuis l'introduction sans répéter les phrases précédentes."}
2. I. CONTEXTE ET ÉTAT DE LA QUESTION : Développe très largement ce point sur l'équivalent de 2 pages (~800 à 1000 mots) en confrontant les grands auteurs et les données récentes.
3. II. PROBLÉMATIQUE ET QUESTION DE DÉPART : Développe ce point sur l'équivalent deux pages (~800 à 1000 mots), en articulant la question principale et les questions secondaires.
4. III. HYPOTHÈSES DE RECHERCHE, IV. OBJECTIFS, V. DÉLIMITATIONS, VI. MÉTHODOLOGIE : Traite chacun de ces points de manière exhaustive avec 2 à 3 paragraphes par division et chaque point doit être développé en une page.
5. ANNONCE DU PLAN : Présente l'enchaînement logique des chapitres sous forme de texte continu fluide et élégant (ne fais pas de liste ni de puces) : ${majorTitles.join(' ; ') || 'selon le plan validé'}.
Intitulés de l'introduction à traiter :
${outline}`;
  }

  if (role === 'conclusion') {
    return `CONCLUSION GÉNÉRALE (450 à 600 mots, une page à une page et demie) :
- Synthèse des apports théoriques et pratiques de chaque chapitre.
- Confirmation ou infirmation nuancée des hypothèses de recherche.
- Limites méthodologiques et recommandations opérationnelles.
- Pas de nouveaux sous-titres, pas de nouvelle bibliographie ici.`;
  }

  return `${common}
DÉVELOPPEMENT DU CORPS DU TRAVAIL :
1. ${opening ? 'Commence par un court chapeau introductif présentant les sections ou axes abordés.' : 'Poursuis directement le traitement des points suivants.'}
2. Pour chaque section, présente brièvement les paragraphes et sous-points qui la composent.
3. Développe chaque sous-point A, B, C en profondeur (au moins 3 paragraphes d'idée par sous-point et un peu d'espace entre Paragraphe d'idée) avant de passer au suivant.
4. Assure des transitions logiques à la fin de chaque chapitre.
Intitulés à développer intégralement :
${outline}`;
}

/** Bibliographie classée par ordre alphabétique strict et adaptée à la discipline. */
export function bibliographyDirectives(style: string, subject: string): string {
  const law = /droit|juridique|loi|constitution|p[ée]nal|civil/i.test(subject);
  const health = /m[ée]decine|sant[ée]|clinique|infirmi|pharmac/i.test(subject);

  const rubriques = law
    ? 'I. Textes légaux et réglementaires ; II. Jurisprudence ; III. Ouvrages généraux et spéciaux ; IV. Articles de doctrine et revues ; V. Thèses et mémoires ; VI. Webographie officielle'
    : health
      ? 'I. Ouvrages de référence ; II. Articles scientifiques à comité de lecture ; III. Recommandations et rapports (OMS, Ministères) ; IV. Thèses de doctorat ; V. Webographie médicale'
      : 'I. Ouvrages de référence ; II. Articles scientifiques et revues spécialisées ; III. Thèses et mémoires universitaires ; IV. Rapports institutionnels ; V. Webographie académique';

  return `Rédige la BIBLIOGRAPHIE générale finale selon la norme ${style} :
- CLASSEMENT OBLIGATOIRE : Au sein de chaque rubrique, classe toutes les références par ordre alphabétique strict du nom des auteurs (de A à Z).
- Respecte scrupuleusement la typographie ${style} : Auteur, Initiale. (Année). Titre de l'œuvre. Maison d'édition ou Nom de la revue, volume(numéro), pages.
- Rubriques à ordonner : ${rubriques}.
- Uniquement les références citées dans le travail ; aucune mention « à vérifier ». La bibliographie se situe exclusivement à la fin du document.`;
}


/** Directives rédactionnelles spécialisées selon la nature réelle du document. */
export function getDocumentWritingGuidelines(typeId: string): string {
  if (/roman/.test(typeId)) return `
GENRE : FICTION / ROMAN.
- Rédige une véritable œuvre narrative, jamais un mémoire ni un article scientifique.
- Respecte le point de vue narratif, les temps verbaux, la chronologie, les lieux et la psychologie des personnages.
- Développe scènes, actions, dialogues naturels, descriptions et conflits avec une progression dramatique cohérente.
- Ne fabrique pas de citations universitaires et ne produis pas de bibliographie.
- Ne résume pas les scènes : écris le récit lui-même, avec une voix littéraire constante.
`;
  if (/livre|ebook/.test(typeId)) return `
GENRE : OUVRAGE / EBOOK.
- Adopte une structure éditoriale lisible : ouverture, chapitres progressifs, exemples, synthèses et conclusion.
- Adapte la profondeur au public visé et au genre précisé (essai, manuel, guide, ouvrage scientifique).
- Évite les répétitions, annonce les transitions et définis les notions importantes.
- N'invente ni statistiques, ni citations, ni références bibliographiques.
`;
  if (/article_scientifique/.test(typeId)) return `
GENRE : ARTICLE SCIENTIFIQUE.
- Respecte une structure IMRAD adaptée à la discipline : résumé, mots-clés, introduction, méthode, résultats, discussion, conclusion.
- Distingue clairement résultats observés, interprétations et limites.
- N'invente aucune donnée empirique, aucun échantillon, résultat ou source.
- Si des données manquent, indique explicitement les éléments à compléter au lieu de les présenter comme des faits.
`;
  if (/revue_litterature/.test(typeId)) return `
GENRE : REVUE CRITIQUE DE LA LITTÉRATURE.
- Présente la méthode de constitution du corpus, les courants, les convergences, divergences et lacunes.
- Compare les auteurs et résultats de façon thématique et critique, pas sous forme d'une succession de résumés.
- N'attribue jamais une thèse à un auteur sans source identifiable et n'invente pas de références.
`;
  if (/protocole_recherche/.test(typeId)) return `
GENRE : PROTOCOLE DE RECHERCHE.
- Définis question, objectifs, hypothèses, cadre conceptuel, design, population, échantillonnage, variables, instruments, analyse, calendrier, budget éventuel et considérations éthiques.
- Distingue les procédures prévues des résultats qui ne sont pas encore obtenus.
- Ne présente jamais des résultats futurs comme déjà constatés.
`;
  if (/rapport_stage/.test(typeId)) return `
GENRE : RAPPORT DE STAGE.
- Organise le document autour de la présentation de l'organisme, du service, des objectifs, missions réellement décrites, activités, compétences acquises, difficultés, analyse et recommandations.
- Ne crée pas de tâches, dates, données ou expériences non communiquées par l'utilisateur.
- Garde un ton professionnel, concret et réflexif.
`;
  if (/etude_cas/.test(typeId)) return `
GENRE : ÉTUDE DE CAS.
- Distingue faits établis, informations manquantes, diagnostic, critères d'analyse, options et recommandations.
- Présente les éléments du cas sans inventer de faits ni de données confidentielles.
- Justifie chaque conclusion à partir des éléments fournis.
`;
  if (/dissertation/.test(typeId)) return `
GENRE : DISSERTATION ARGUMENTATIVE.
- Construis une introduction avec accroche pertinente, définition des termes, délimitation, problématique et annonce du plan.
- Développe une démonstration progressive avec arguments, objections, nuances et exemples précis.
- Termine par une conclusion qui répond explicitement à la problématique.
- Évite le découpage artificiel en rubriques scientifiques ou en bibliographie si le devoir ne l'exige pas.
`;
  if (/expose/.test(typeId)) return `
GENRE : EXPOSÉ ORAL.
- Rédige pour être présenté à voix haute : phrases fluides, transitions explicites, idées hiérarchisées et exemples mémorisables.
- Prévois une introduction qui annonce les axes, un développement équilibré et une conclusion synthétique.
- Adapte la densité à la durée et à l'auditoire précisés.
`;
  if (/travail_pratique/.test(typeId)) return `
GENRE : TRAVAIL PRATIQUE / TRAVAUX DIRIGÉS.
- Réponds précisément aux questions ou consignes fournies.
- Présente objectifs, notions utiles, démarche ou calculs, résultats, interprétation et conclusion.
- N'invente pas de mesures, observations ou résultats expérimentaux absents des pièces fournies.
`;
  if (/memoire|these/.test(typeId)) return `
GENRE : MÉMOIRE / THÈSE.
- Respecte les exigences universitaires, la problématique, les hypothèses, la méthode, l'analyse critique et la structure du plan validé.
- Distingue doctrine, textes, jurisprudence, données et appréciation personnelle.
- N'invente aucune source, décision, disposition légale ou donnée empirique.
`;
  return `
GENRE : DOCUMENT SUR MESURE.
- Identifie la finalité, le destinataire et le contexte du document.
- Organise le contenu en sections utiles, cohérentes et directement exploitables.
- Respecte les consignes et les pièces fournies, sans inventer de faits ou de références.
`;
}
