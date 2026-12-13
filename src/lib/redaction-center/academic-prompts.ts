export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- Tu es un chercheur et universitaire de haut rang. Tu rédiges avec une très haute tenue intellectuelle et doctrinale.
- AUCUN message d'introduction conversationnel, aucune salutation, aucun slogan, aucune mention de « Berceau du Savoir ».
- Rédige des paragraphes abondants, argumentés et riches en littérature scientifique.
- Après chaque titre ou sous-titre, insère le développement correspondant ; ne laisse jamais un titre isolé sans contenu, sauf si le plan indique explicitement une simple liste.
- Sépare chaque paragraphe d'idée par une ligne vide ; chaque paragraphe développe une idée principale, son explication, son appui documentaire ou son exemple, puis une transition naturelle.
- Mets chaque titre, chapitre, section, paragraphe structurant et sous-point sur sa propre ligne ; le rendu du document doit les afficher en gras.
- Dans les chapitres, ouvre chaque chapitre par un court chapeau qui annonce ses sections ; développe chaque section et sous-point en plusieurs paragraphes substantiels ; termine chaque chapitre par une courte transition vers le suivant.
- Respecte le volume demandé comme une cible approximative répartie entre les parties : vise la cible attribuée avec une tolérance raisonnable de ± 5 à 10 %, sans minimum artificiel ni dépassement volontaire. Ne répète jamais une idée pour atteindre le volume.
- INTRODUCTION : toutes les rubriques principales placées sous le titre INTRODUCTION doivent être numérotées en chiffres romains majuscules dans l'ordre (I., II., III., IV., V., VI., VII., VIII., IX.). Les sous-rubriques utilisent A., B., C., puis 1., 2., 3. Ne numérote pas les paragraphes de prose. Ne recommence pas la numérotation romaine à chaque groupe de génération.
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

export type SectionRole = 'introduction' | 'abstract' | 'body' | 'conclusion';

export function sectionRole(title: string): SectionRole {
  if (/^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(title.trim())) return 'abstract';
  if (/^introduction\b/i.test(title.trim())) return 'introduction';
  if (/^conclusion\b/i.test(title.trim())) return 'conclusion';
  return 'body';
}

/** Convertit la longueur sélectionnée en objectif de mots si le formulaire ne fournit pas de volume personnalisé. */
export function requestedDocumentWordCount(data: { wordCount?: number; length?: string; customPages?: number }): number {
  if (typeof data.wordCount === 'number' && Number.isFinite(data.wordCount) && data.wordCount > 0) {
    return Math.round(data.wordCount);
  }
  if (data.length === 'court') return 3000;
  if (data.length === 'moyen') return 7000;
  if (data.length === 'long') return 15000;
  if (data.length === 'tres_long') return 30000;
  if (data.length === 'personnalise' && typeof data.customPages === 'number' && data.customPages > 0) {
    return Math.round(data.customPages * 300);
  }
  return 20000;
}

/** Répartit le volume demandé sans imposer un minimum fixe qui ferait dépasser les petits formats. */
export function sectionWordTarget(role: SectionRole, totalWords: number, chapterCount: number): number {
  const safeTotal = Math.max(500, Math.floor(totalWords || 20000));
  const introduction = Math.round(safeTotal * 0.15);
  const conclusion = Math.round(safeTotal * 0.05);
  if (role === 'abstract') return Math.min(300, Math.max(150, Math.round(safeTotal * 0.01)));
  if (role === 'introduction') return introduction;
  if (role === 'conclusion') return conclusion;
  return Math.max(1, Math.ceil((safeTotal - introduction - conclusion) / Math.max(1, chapterCount)));
}

/** Comptage homogène des mots pour contrôler les objectifs de longueur. */
export function countDocumentWords(text: string): number {
  return (text.trim().match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? []).length;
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
  targetWords = 1800,
  citationStyle = 'APA',
  opening = true,
  disciplineContext = ''
): string {
  const headingCount = Math.max(1, outline.split('\n').filter(line => line.trim()).length);
  const paragraphsPerHeading = Math.max(1, Math.min(4, Math.round(targetWords / headingCount / 180)));
  const common = `RÈGLES DE FOND ET DE FORME :
- Respecte une cible approximative de ${targetWords} mots réels pour ce bloc (hors titres), avec une tolérance de ± 5 à 10 %. Ne vise pas un dépassement systématique et ne transforme pas cette cible en minimum illimité. Ne remplace pas la rédaction par un résumé.
- Répartis le volume entre les ${headingCount} intitulés fournis, sans déséquilibre artificiel ; vise environ ${Math.ceil(targetWords / headingCount)} mots par intitulé.
- Sous chaque intitulé, rédige environ ${paragraphsPerHeading} paragraphes argumentés, cohérents et distincts ; développe les idées, les exemples, les nuances et les transitions sans répétitions.
- Recopie chaque intitulé dans le même ordre, seul sur sa ligne. Mets en évidence les titres et sous-titres en gras dans le rendu. Pour les rubriques principales de l'introduction, conserve obligatoirement les chiffres romains I., II., III., IV. ; sous-rubriques A., B., C., puis 1., 2., 3.
- Style : phrases naturelles et variées, vocabulaire précis, progression logique, transitions sobres, aucun remplissage ni répétition.
- Sources : utilise uniquement les références réellement identifiables dans les pièces jointes, les notices fournies ou les connaissances vérifiables. N'invente jamais auteur, date, page, citation, loi, arrêt, statistique ou résultat. Si une référence précise manque, formule prudemment l'idée sans fabriquer une citation.
- Applique la norme de citation demandée (${citationStyle}) de façon cohérente dans tout le bloc ; ne crée jamais de numéro de page ni de citation littérale non vérifiée.
- Ne saute aucun point du plan et n'écris jamais le mot « Développement » comme titre.
- Discipline et contexte à respecter : ${disciplineContext || 'identifier la discipline à partir du sujet et des consignes'} ; adapte le raisonnement et les catégories de sources à ce domaine.
- Domaine/discipline à prendre en compte pour choisir le vocabulaire, le raisonnement, les méthodes et les techniques : ${disciplineContext || 'déduire prudemment du sujet et des consignes'}.`;

  if (role === 'abstract') {
    return `RÉSUMÉ / ABSTRACT — cible approximative : ${targetWords} mots.
- Présente en un seul bloc concis le contexte, l'objectif, l'approche ou la méthode, les résultats uniquement s'ils sont disponibles, puis la conclusion principale.
- Ne crée aucun sous-titre, aucune donnée, aucun résultat empirique ni aucune référence bibliographique.
- Reste fidèle au contenu réellement prévu ou rédigé ; si les résultats ne sont pas encore disponibles, indique l'objet et la démarche sans les inventer.
- Rédige un résumé autonome, clair et fidèle, sans répéter le titre du document.`;
  }

  if (role === 'introduction') {
    return `${common}
INTRODUCTION GÉNÉRALE :
- Après le titre « INTRODUCTION » ou « INTRODUCTION GÉNÉRALE », commence par un court paragraphe d'ouverture qui annonce, en quelques phrases, les principaux points qui seront examinés dans l'introduction (état de la question, problématique, hypothèses, objectifs, délimitations, méthodes et annonce du plan). Ce paragraphe d'annonce précède les sous-titres.
- Construis ensuite une entrée en matière directement liée au sujet, puis définis les notions essentielles et situe le débat scientifique, juridique ou professionnel.
- Pour l'état de la question, développe au moins cinq paragraphes d'idées distincts lorsque le volume choisi le permet : travaux antérieurs, auteurs et résultats, convergences, divergences, limites et apport propre du mémoire. Chaque paragraphe doit porter une idée identifiable et être séparé du suivant par une ligne vide.
- Pour la problématique, développe au moins quatre paragraphes d'idées lorsque le volume le permet : situation problématique, contradiction ou lacune, enjeux, question principale et questions secondaires. La question de recherche doit ressortir clairement.
- Pour les hypothèses, développe plusieurs paragraphes distincts : annonce de chaque hypothèse, justification théorique ou empirique disponible et lien avec les questions de recherche. Ne présente pas une hypothèse comme un résultat déjà démontré.
- Pour chacune des autres rubriques de l'introduction (choix et intérêt, objectifs, délimitations, méthodes, techniques, difficultés, annonce du plan), rédige au moins deux paragraphes d'idées lorsque la nature de la rubrique et le volume le permettent ; les listes méthodologiques peuvent être numérotées et expliquées.
- N'enchaîne jamais deux titres sans texte explicatif entre eux ; conserve un espace d'un paragraphe entre deux idées.
- Présente un véritable état de la question : identifie les recherches antérieures pertinentes, leurs auteurs et leurs résultats/positions, puis confronte leurs approches, leurs convergences, leurs divergences et les limites auxquelles le présent travail entend répondre. Pour chaque auteur, formule une attribution précise du type « Jean-Louis Esembo, dans son ouvrage …, soutient/estime que… » uniquement si l'ouvrage et l'idée sont confirmés par une source consultée ou une pièce fournie. N'attribue jamais une opinion à un auteur sur la seule base de sa notoriété.
- Distingue clairement les travaux antérieurs de la présente recherche et fais apparaître l'originalité ou l'apport attendu du sujet.
- Formule une problématique claire, une question principale et, si utile, des questions secondaires réellement cohérentes.
- Présente des hypothèses vérifiables, des objectifs mesurables et les délimitations.
- MÉTHODES DE RECHERCHE : crée une sous-partie explicite et hiérarchisée. Si elle est une rubrique principale de l'introduction, conserve son numéro romain (ex. VI. Méthodes et techniques). À l'intérieur, utilise A., B. ou 1., 2. pour distinguer les méthodes, sans remplacer la numérotation romaine principale. Pour chaque méthode, explique brièvement son objet et son application concrète au sujet. Choisis uniquement les méthodes adaptées à la discipline, au type de recherche et aux données disponibles.
- TECHNIQUES DE RECHERCHE : crée une sous-partie distincte, sans la confondre avec les méthodes. Utilise une hiérarchie secondaire A./B. ou 1./2. sous la rubrique principale en chiffres romains. Explique comment chaque technique permet de collecter, sélectionner ou analyser les matériaux. Ne confonds jamais méthode et technique.
- ADAPTATION DISCIPLINAIRE OBLIGATOIRE : en droit, privilégie selon le sujet les méthodes exégétique, juridique/dogmatique, systémique, historique, comparative, téléologique ou jurisprudentielle, et les techniques documentaires, d'analyse des textes et décisions, de recherche bibliographique ou d'entretien si réellement utilisé. En sciences sociales, distingue approches qualitative, quantitative ou mixte et techniques d'entretien, questionnaire, observation, analyse documentaire ou statistique selon le terrain. En santé/sciences expérimentales, précise le type d'étude, protocole, population/échantillon, variables, instruments, collecte et analyse sans inventer des données. En économie/gestion, adapte les méthodes comparative, statistique, économétrique ou étude de cas et les techniques d'enquête, analyse financière, documentaire ou traitement de données. En ingénierie/informatique, adapte conception, expérimentation, simulation, mesure, tests et analyse de performance. En lettres/humanités, adapte analyse textuelle, historique, herméneutique, critique ou comparative et constitution du corpus.
- Explique l'intérêt scientifique et pratique sans généralités creuses.
- Termine par une annonce fluide du plan, sans développer le contenu des chapitres ou sections : ${majorTitles.join(' ; ') || 'selon le plan validé'}.
- L'introduction développe réellement et successivement toutes les rubriques introductives prévues au plan, mais ne rédige aucun chapitre ni aucune section du corps du travail. Ne supprime jamais l'état de la question, la problématique, les hypothèses, les objectifs, les intérêts, les délimitations, les méthodes/techniques ou l'annonce du plan lorsqu'ils figurent dans le plan validé.
- Ne force pas une rubrique absente du plan validé ; respecte la discipline et le type de document.
Intitulés à traiter :
${outline}`;
  }

  if (role === 'conclusion') {
    return `CONCLUSION GÉNÉRALE — rédige une conclusion unique et complète, d'environ ${targetWords} mots.
RÈGLE DE CLÔTURE ABSOLUE :
- Cette partie est la dernière partie rédactionnelle du document. Rédige-la en une seule séquence cohérente et termine réellement le travail.
- N'écris jamais « suite », « suite et approfondissement », « approfondissement », « complément », « deuxième partie de la conclusion » ou toute formule annonçant une continuation.
- N'ajoute aucun sous-titre intermédiaire, aucun nouveau titre et aucune rubrique après le premier paragraphe.
- Ne relance pas le raisonnement après la phrase d'ouverture finale ; termine par une seule ouverture pertinente puis arrête immédiatement.
- Réponds explicitement à la problématique posée dans l'introduction.
- Fais une synthèse analytique des résultats et apports de chaque chapitre, sans recopier les développements.
- Discute les hypothèses avec nuance : confirmées, infirmées ou partiellement confirmées, uniquement au regard du contenu réellement rédigé.
- Dégage les limites du travail et formule des recommandations réalisables, hiérarchisées et liées aux constats.
- Termine par une ouverture pertinente, sans introduire de nouvelle preuve, source ou affirmation non démontrée.
- Aucun nouveau sous-titre et aucune bibliographie dans la conclusion.`;
  }

  return `${common}
DÉVELOPPEMENT DU CORPS DU TRAVAIL :
- ${opening ? 'Commence par un chapeau qui situe l’objet du chapitre et annonce les axes.' : 'Poursuis directement le raisonnement sans répéter le chapeau précédent.'}
- Pour chaque intitulé, développe les concepts, les fondements, les arguments, les contre-arguments, les exemples propres au sujet et leur portée en plusieurs paragraphes d'idées clairement séparés par une ligne vide.
- Ne te contente jamais de recopier le titre ou d'en donner une définition sommaire : traite chaque sous-point de manière complète, proportionnée au volume demandé.
- Adapte la méthode à la discipline : raisonnement normatif et jurisprudence en droit ; méthode et résultats en sciences expérimentales ; cadres théoriques et données en sciences sociales ; démonstration et analyse critique en lettres et sciences humaines.
- Distingue clairement faits, interprétations, hypothèses et recommandations. Ne présente jamais des données fictives comme des résultats.
- Assure des transitions logiques et une progression propre à ce chapitre.
Intitulés à développer intégralement :
${outline}`;
}

/** Bibliographie classée par discipline, type de source et norme bibliographique. */
export function bibliographyDirectives(style: string, subject: string, typeId = ''): string {
  const context = `${subject} ${typeId}`.toLowerCase();
  const law = /droit|juridique|loi|constitution|p[ée]nal|civil|crimin|administratif|jurisprudence/.test(context);
  const health = /m[ée]decine|sant[ée]|clinique|infirmi|pharmac|biom[ée]d|[ée]pid[ée]mi|nutrition/.test(context);
  const engineering = /ing[ée]nier|informatique|logiciel|r[ée]seau|t[ée]l[ée]com|[ée]lectric|m[ée]canique|g[ée]nie civil/.test(context);
  const economics = /[ée]conom|finance|comptabil|gestion|entreprise|marketing|commerce|management/.test(context);
  const education = /[ée]ducation|p[ée]dagog|enseignement|didactique|formation|scolaire/.test(context);
  const social = /sociolog|psycholog|science politique|gouvernance|anthropolog|communication|relations internationales/.test(context);
  const humanities = /histoire|philosoph|litt[ée]rature|linguist|culture|arts?\b/.test(context);

  let rubriques = 'I. Ouvrages scientifiques et manuels de référence ; II. Articles scientifiques et revues spécialisées ; III. Thèses, mémoires et travaux universitaires ; IV. Rapports et documents institutionnels ; V. Sources électroniques et webographie';
  let disciplineRules = 'Privilégie les ouvrages académiques, articles évalués par les pairs, travaux universitaires et publications institutionnelles du domaine.';
  if (law) {
    rubriques = 'I. Instruments juridiques (A. Instruments juridiques internationaux ; B. Instruments juridiques régionaux ; C. Textes juridiques nationaux et réglementaires) ; II. Jurisprudence ; III. Doctrine (1. Ouvrages ; 2. Articles ; 3. Thèses, mémoires, TFC et autres travaux universitaires) ; IV. Documents officiels ; V. Webographie';
    disciplineRules = `BIBLIOGRAPHIE JURIDIQUE OBLIGATOIRE ET DANS CET ORDRE : I. Instruments juridiques : A. instruments internationaux ; B. instruments régionaux ; C. textes nationaux constitutionnels, législatifs, réglementaires et administratifs. N'omets jamais un texte juridique ou réglementaire pertinent. II. Jurisprudence : juridiction, chambre/formation si connue, intitulé ou parties, date, numéro de rôle/affaire et référence officielle uniquement si vérifiés. III. Doctrine : 1. Ouvrages ; 2. Articles ; 3. Thèses, mémoires, TFC et autres travaux universitaires. Pour un ouvrage, respecte autant que les données vérifiées le permettent : NOM et postnom de l'auteur, prénom abrégé entre parenthèses (J.), titre de l'ouvrage, lieu de publication, maison d'édition, année de publication, nombre total de pages. Pour un article : NOM, prénom abrégé, « titre de l'article », titre de la revue, volume, numéro, année, pages de début-fin, DOI/URL vérifié. Pour une thèse/mémoire/TFC : NOM, prénom abrégé, titre, nature du travail, discipline/filière, institution, faculté/département, lieu, année académique ou date de soutenance, pagination si vérifiée. IV. Documents officiels : rapports, actes, statistiques, plans, politiques et publications d'institutions publiques ou internationales. V. Webographie : uniquement les ressources consultées en ligne, avec auteur/institution, titre, site, URL exacte et date + heure + minute de consultation et fuseau horaire lorsque ces informations sont réellement disponibles. N'invente jamais la pagination totale, les coordonnées éditoriales, les numéros officiels, ni l'heure de consultation. Distingue les textes en vigueur des textes abrogés ou historiques. Recherche et cite les textes officiels de la juridiction concernée.`;
  } else if (health) {
    rubriques = `I. Recommandations et lignes directrices officielles ; II. Articles scientifiques et essais cliniques ; III. Ouvrages et traités médicaux ; IV. Rapports d'organisations sanitaires ; V. Thèses et mémoires ; VI. Bases de données et ressources médicales`;
    disciplineRules = `Privilégie OMS, autorités sanitaires nationales, recommandations cliniques et articles évalués par les pairs. Distingue recommandations, études observationnelles, essais et revues systématiques ; indique DOI/PMID seulement s'ils sont connus.`;
  } else if (engineering) {
    rubriques = 'I. Normes et standards techniques ; II. Documentation technique officielle ; III. Articles scientifiques et actes de conférences ; IV. Ouvrages spécialisés ; V. Thèses et mémoires ; VI. Rapports techniques et ressources institutionnelles';
    disciplineRules = 'Privilégie les normes applicables, documentations officielles des technologies, articles évalués par les pairs et actes de conférences. Indique version et date des standards ou logiciels uniquement si elles sont établies.';
  } else if (economics) {
    rubriques = 'I. Ouvrages et manuels spécialisés ; II. Articles scientifiques ; III. Rapports économiques et statistiques officiels ; IV. Textes réglementaires pertinents ; V. Thèses et mémoires ; VI. Sources institutionnelles et webographie';
    disciplineRules = 'Privilégie les publications des banques centrales, instituts nationaux de statistique, ministères et institutions économiques reconnues ; précise la période et la source des séries statistiques.';
  } else if (education) {
    rubriques = 'I. Ouvrages de sciences de l’éducation ; II. Articles scientifiques et revues pédagogiques ; III. Référentiels et textes officiels ; IV. Rapports institutionnels ; V. Thèses et mémoires ; VI. Ressources éducatives';
    disciplineRules = 'Privilégie les travaux de recherche en éducation, les référentiels officiels et les évaluations institutionnelles. Distingue les politiques annoncées de leurs résultats mesurés.';
  } else if (social) {
    rubriques = 'I. Ouvrages théoriques ; II. Articles scientifiques ; III. Enquêtes et jeux de données ; IV. Rapports institutionnels ; V. Thèses et mémoires ; VI. Sources documentaires';
    disciplineRules = 'Privilégie les travaux empiriques, méthodes d’enquête explicites, publications évaluées par les pairs et rapports d’organismes reconnus ; précise le terrain et la période lorsque connus.';
  } else if (humanities) {
    rubriques = 'I. Sources primaires et corpus ; II. Ouvrages critiques et théoriques ; III. Articles scientifiques ; IV. Éditions et traductions ; V. Thèses et mémoires ; VI. Ressources documentaires';
    disciplineRules = 'Distingue les sources primaires des études critiques. Précise l’édition, le traducteur, le volume et les pages uniquement lorsque ces informations sont disponibles.';
  }

  const styleRules = /vancouver/i.test(style)
    ? 'Norme Vancouver : références numérotées selon leur ordre de première citation dans le texte ; auteurs, titre, revue abrégée, année, volume(numéro), pages et DOI si disponible.'
    : /chicago/i.test(style)
      ? 'Chicago Notes & Bibliography : nom, prénom, titre, lieu et éditeur, année ; pour les articles, revue, volume, numéro, année et pages.'
      : /harvard/i.test(style)
        ? 'Harvard : auteur, année, titre, éditeur ou revue, volume, numéro, pages et DOI/URL si disponible.'
        : /iso\s*690/i.test(style)
          ? 'ISO 690 : présentation normalisée des auteurs, titres, édition, publication, date, pagination et identifiants pérennes disponibles.'
          : 'APA 7e édition : auteur, date, titre, source/éditeur, volume(numéro), pages et DOI/URL lorsque réellement disponible.';

  return `BIBLIOGRAPHIE FINALE — norme demandée : ${style}.
- Rubriques disciplinaires : ${rubriques}.
- Pour les disciplines autres que le droit, adapte la bibliographie aux usages documentaires de la discipline : normes et documents officiels en ingénierie ; recommandations et lignes directrices en santé ; textes réglementaires et statistiques institutionnelles en économie/gestion ; référentiels et documents officiels en éducation ; corpus et sources primaires en lettres/humanités. N'omets pas les documents officiels, textes réglementaires ou normes qui fondent réellement l'étude.
- Règle de classement : ordre alphabétique strict à l’intérieur de chaque rubrique, sauf Vancouver qui suit l’ordre de citation et sauf classement chronologique/logique propre aux sources primaires.
- ${styleRules}
- Exigences disciplinaires : ${disciplineRules}
- N'inclus que les sources effectivement citées dans le texte ou clairement présentes dans les documents fournis et les notices de recherche reçues. Les simples requêtes Google ne sont pas des sources.
- N'invente jamais d'auteur, titre, éditeur, année, pagination, DOI, URL, texte légal, arrêt, numéro de publication ou date/heure de consultation. Si un élément manque, omets-le ou signale sobrement la donnée bibliographique non disponible au lieu de la deviner.
- Élimine les doublons et sépare les catégories de sources. Ne place aucune bibliographie dans l'introduction, les chapitres ou la conclusion. La bibliographie apparaît uniquement à la fin du document.`;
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
