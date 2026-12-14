export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES SCIENTIFIQUES ET ACADÉMIQUES :
- Tu es un chercheur et universitaire de haut rang. Tu rédiges avec une très haute tenue intellectuelle et doctrinale.
- AUCUN message d'introduction conversationnel, aucune salutation, aucun slogan, aucune mention de « Berceau du Savoir ».
- Rédige des paragraphes abondants, argumentés et riches en littérature scientifique.
- OBLIGATION ABSOLUE DE CHAPEAU INTRODUCTIF : Tout titre ou sous-titre de niveau supérieur annonçant des subdivisions (introduction générale annonçant ses rubriques, chapitre annonçant des sections, section annonçant des paragraphes, paragraphe annonçant des sous-points A, B, C, ou rubrique de l'introduction telle que Méthodes et techniques annonçant A. et B.) DOIT débuter par un chapeau rédigé (1 à 2 paragraphes substantiels qui introduisent le sujet, expliquent la démarche et annoncent expressément les points ou sous-points qui vont suivre). Ne passe JAMAIS directement d'un titre à sa première subdivision sans ce chapeau introductif.
- Sépare chaque paragraphe d'idée par une ligne vide ; chaque paragraphe développe une idée principale, son explication, son appui documentaire ou son exemple, puis une transition naturelle.
- Mets chaque titre, chapitre, section, paragraphe structurant et sous-point sur sa propre ligne ; le rendu du document doit les afficher en gras.
- INTERDICTION D'ÉTIQUETTES DE TRANSITION : N'écris JAMAIS les mots « Transition : », « [Transition] », « Phrase de transition : » ou « Liaison : » comme titre ou étiquette. Rédige directement et avec élégance une phrase de liaison fluide intégrée à la fin du paragraphe ou au début du suivant.
- Dans les chapitres, ouvre chaque chapitre par un chapeau qui annonce ses sections ; développe chaque section et sous-point en plusieurs paragraphes substantiels ; termine chaque chapitre par une transition rédigée sobre vers le suivant.
- Respecte le volume demandé réparti entre les parties sans répétitions artificielles.
- INTRODUCTION : toutes les rubriques principales placées sous le titre INTRODUCTION doivent être numérotées en chiffres romains majuscules dans l'ordre (I., II., III., IV., V., VI., VII., VIII.). Les sous-rubriques utilisent A., B., C., puis 1., 2., 3.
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
1. [Première méthode adaptée au domaine]
2. [Deuxième méthode adaptée au domaine]
3. [Troisième méthode adaptée au domaine]
B. Techniques de recherche
1. [Première technique adaptée au domaine]
2. [Deuxième technique adaptée au domaine]
3. [Troisième technique adaptée au domaine]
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
1. Intérêt scientifique et doctrinal
2. Intérêt pratique et institutionnel
3. Intérêt sociétal
V. Délimitation du sujet
A. Délimitation spatiale
B. Délimitation temporelle
C. Délimitation matérielle
VI. Méthodes et techniques de recherche
A. Méthodes de recherche
1. [Première méthode doctrinale/théorique]
2. [Deuxième méthode empirique/comparative]
3. [Troisième méthode analytique/systémique]
B. Techniques de recherche
1. [Première technique documentaire/juridique]
2. [Deuxième technique d'enquête/entretien]
3. [Troisième technique statistique/traitement de données]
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

CONSIGNES : uniquement les intitulés, un par ligne, sans explication ni rédaction, sans * ni #. Chaque section contient au moins deux paragraphes et chaque paragraphe au moins deux sous-points. La bibliographie est la dernière ligne.`;
  }

  if (/livre|ebook/.test(typeId)) {
    return `Sujet : "${title}". Type : Livre / Ebook.
Conçois librement un plan éditorial complet : AVANT-PROPOS, INTRODUCTION, puis des chapitres (Chapitre premier, Chapitre deuxième…) avec leurs sous-titres A, B, C, puis CONCLUSION et BIBLIOGRAPHIE.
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
III. [Dépassement synthétique]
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

  return `Sujet : "${title}". Type : Travail universitaire.
INTRODUCTION
I. Cadre contextuel et problématique
II. Méthodes et approche
III. Résultats et discussions
CONCLUSION
BIBLIOGRAPHIE
Uniquement les intitulés, un par ligne, sans * ni #.`;
}
export function getDocumentWritingGuidelines(typeId: string): string {
  if (/dissertation/.test(typeId)) {
    return "Consignes spécifiques : dissertation académique rigoureuse, style fluide, transition soignée entre les grandes parties.";
  }
  if (/roman/.test(typeId)) {
    return "Consignes spécifiques : narration immersive, descriptions vivantes, dialogues équilibrés, rythme dramatique continu.";
  }
  return ACADEMIC_PROMPT_GUIDELINES;
}

export type SectionRole = 'abstract' | 'introduction' | 'conclusion' | 'body';

export function sectionRole(title: string): SectionRole {
  const t = title.toLowerCase();
  if (/^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(t)) return 'abstract';
  if (/^introduction\b/i.test(t)) return 'introduction';
  if (/^conclusion\b/i.test(t)) return 'conclusion';
  return 'body';
}

export function sectionWordTarget(role: SectionRole, totalWords: number, chapterCount = 1): number {
  const safeTotal = Math.max(1500, totalWords);
  const introduction = Math.min(6000, Math.max(1200, Math.round(safeTotal * 0.15)));
  const conclusion = Math.min(2500, Math.max(550, Math.round(safeTotal * 0.05)));
  if (role === 'abstract') return Math.min(300, Math.max(150, Math.round(safeTotal * 0.01)));
  if (role === 'introduction') return introduction;
  if (role === 'conclusion') return conclusion;
  return Math.max(1, Math.ceil((safeTotal - introduction - conclusion) / Math.max(1, chapterCount)));
}

export function countDocumentWords(text: string): number {
  return (text.trim().match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export function outlineHeadingCount(outline: string): number {
  return Math.max(1, outline.split('\n').map(l => l.trim()).filter(Boolean).length);
}

export function outlineGroups(outline: string, sectionWords: number, wordsPerRequest = 2500): string[][] {
  const lines = outline.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [[]];
  const perLine = sectionWords / lines.length;
  const size = Math.max(1, Math.floor(wordsPerRequest / Math.max(1, perLine)));
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i += size) groups.push(lines.slice(i, i + size));
  return groups;
}

export function paragraphsPerHeading(sectionWords: number, headingCount: number): number {
  const perHeading = sectionWords / Math.max(1, headingCount);
  return Math.min(5, Math.max(2, Math.round(perHeading / 220)));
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
  const common = `RÈGLES DE FOND ET DE FORME :
- Respecte une cible approximative de ${targetWords} mots réels pour ce bloc (hors titres), avec une tolérance de ± 5 à 10 %.
- OBLIGATION DE CHAPEAU INTRODUCTIF : Tout titre comportant des subdivisions (parties, chapitres, sections, paragraphes, sous-points) s'ouvre par 1 à 2 paragraphes substantiels qui situent l'objet et annoncent les subdivisions avant d'aborder la première division. Ne saute jamais directement au sous-titre.
- SOUS-POINTS ET PARAGRAPHES : Développe chaque sous-point (A., B., C., 1., 2., 3.) en plusieurs paragraphes d'idées argumentés, séparés par une ligne vide.
- Recopie chaque intitulé dans le même ordre, seul sur sa ligne, pour qu'il soit affiché en gras.
- Style : phrases fluides, tenue académique irréprochable, transitions élégantes intégrées dans les phrases.
- INTERDICTION D'ÉTIQUETTE « TRANSITION » : N'écris jamais « Transition : », « [Transition] » ou « Phrase de transition : ». Assure la transition naturellement dans le flux rédactionnel.
- Discipline et contexte à respecter : ${disciplineContext || 'déduire prudemment du sujet et des consignes'}.`;

  if (role === 'abstract') {
    return `RÉSUMÉ / ABSTRACT — cible approximative : ${targetWords} mots.
- Présente en un seul bloc concis le contexte, l'objectif, la démarche, et les perspectives attendues.
- Rédige un résumé autonome, clair et fluide, sans inventer de données empiriques non établies.`;
  }

  if (role === 'introduction') {
    return `${common}
INTRODUCTION GÉNÉRALE :
- Ouvre l'introduction par un premier paragraphe de cadrage général annonçant l'objet de recherche et les grandes étapes examinées dans l'introduction.
- I. CONTEXTE ET ÉTAT DE LA QUESTION :
  * Développe un véritable état de la question doctrinalement étayé en au moins 5 à 7 paragraphes riches.
  * Mobilise impérativement entre 4 et 6 auteurs majeurs de référence ayant déjà abordé la question ou des thématiques connexes dans la discipline.
  * Utilise la formule doctrinale canonique démontrant leur apport : « Jean-Louis Esambo, dans son ouvrage Traité de droit constitutionnel, estime que... », ou « [Nom de l'auteur], dans son étude consacrée à [Titre/Domaine], soutient/démontre que... ». Mentionne l'auteur, la nature du travail et sa thèse principale sans inventer.
  * Confronte les convergences et les divergences doctrinales entre ces auteurs.
  * Termine impérativement l'état de la question par un paragraphe mettant en relief la PARTICULARITÉ, L'ORIGINALITÉ ET L'APPORT PROPRE DU PRÉSENT TRAVAIL (démontre précisément en quoi cette recherche se démarque des auteurs précédents : terrain empirique, actualité juridique ou économique, méthode d'investigation ou angle inédit).
- II. PROBLÉMATIQUE :
  * Développe en plusieurs paragraphes : constat de départ, contradiction ou vide juridique/scientifique, enjeux pratiques et théoriques, question principale de recherche et questions secondaires cohérentes.
- III. HYPOTHÈSES DE RECHERCHE :
  * Formule avec rigueur l'hypothèse principale et les hypothèses opérationnelles en lien direct avec les questions de recherche.
- IV. CHOIX ET INTÉRÊTS DU SUJET :
  * Débute par un chapeau annonçant le choix et les trois dimensions d'intérêt.
  * Développe A. Choix du sujet, puis B. Intérêts du sujet (1. Intérêt théorique/scientifique ; 2. Intérêt pratique/professionnel ; 3. Intérêt social/sociétal).
- V. DÉLIMITATION DU SUJET :
  * Débute par un chapeau annonçant les délimitations.
  * Développe A. Délimitation spatiale, B. Délimitation temporelle, C. Délimitation matérielle (thématique).
- VI. MÉTHODES ET TECHNIQUES DE RECHERCHE :
  * Débute par un chapeau général présentant l'approche méthodologique d'ensemble.
  * A. Méthodes de recherche (avec chapeau introductif annonçant les trois méthodes retenues) :
    1. [Première méthode, ex. Méthode exégétique / juridique / déductive / quantitative] : définition, pertinence et modalité d'application concrète au sujet.
    2. [Deuxième méthode, ex. Méthode comparative / systémique / qualitative] : définition, pertinence et application au terrain d'étude.
    3. [Troisième méthode, ex. Méthode sociologique / dialectique / fonctionnelle] : articulation et complémentarité avec les deux premières.
  * B. Techniques de recherche (avec chapeau introductif annonçant les trois techniques retenues) :
    1. [Première technique, ex. Technique documentaire] : exploitation systématique des textes, lois, arrêts, ouvrages et articles.
    2. [Deuxième technique, ex. Technique d'interview / entretien semi-directif] : grille, cibles, administration et fiabilité.
    3. [Troisième technique, ex. Technique d'observation directe / questionnaire / analyse statistique] : protocole de recueil et d'analyse des données.
- VII. DIFFICULTÉS RENCONTRÉES :
  * Analyse des contraintes documentaires, d'accès aux sources ou de terrain, et solutions méthodologiques apportées.
- VIII. ANNONCE DU PLAN :
  * Texte courant fluide et élégant annonçant l'agencement logique des grands chapitres du travail : ${majorTitles.join(' ; ') || 'selon le plan validé'}. Ne développe aucun contenu de chapitre ici.
Intitulés à traiter :
${outline}`;
  }

  if (role === 'conclusion') {
    return `CONCLUSION GÉNÉRALE — rédige une conclusion unique et complète, d'environ ${targetWords} mots.
- N'ajoute aucun sous-titre intermédiaire ; rédige une seule séquence cohérente et termine définitivement le travail.
- N'écris jamais « suite », « suite et approfondissement » ou « deuxième partie ».
- Réponds clairement à la problématique formulée dans l'introduction.
- Fais la synthèse analytique des résultats et apports de chaque chapitre sans répétition mécanique.
- Discute la validation des hypothèses (confirmées ou nuancées) à la lumière des analyses conduites.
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
- Pour chaque auteur : NOM en majuscules, initiales ou prénom, titre exact de l'ouvrage en italique ou entre guillemets, lieu d'édition, maison d'édition, année, pagination vérifiée.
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
- Classe impérativement chaque référence par ORDRE ALPHABÉTIQUE des noms d'auteurs au sein de chaque sous-rubrique.
- Utilise uniquement des références vérifiables. Pas de doublons, pas de balises HTML.`;
}
  
