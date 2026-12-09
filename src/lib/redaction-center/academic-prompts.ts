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
Conçois un plan universitaire exhaustif et équilibré, parfaitement adapté à la problématique, à la discipline et aux usages des mémoires publiés dans ce domaine (droit, économie, sciences sociales, santé, informatique, etc.).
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
export function sectionDirectives(role: SectionRole, outline: string, majorTitles: string[], paragraphs = 3, citationStyle = 'APA', opening = true): string {
  const common = `RÈGLES DE FOND : niveau de réflexion élevé, analyse critique et argumentée, définitions précises, mise en perspective des auteurs (convergences, divergences), données factuelles et exemples concrets adaptés au domaine, commentaires personnels raisonnés.
PARAGRAPHES : sous chaque intitulé (titre, section, paragraphe ou sous-point A, B, C), rédige ${paragraphs} paragraphes d'idée distincts (une idée développée par paragraphe, 120 à 220 mots chacun), séparés par une ligne vide. Ne fais jamais de bloc de texte unique.
INTITULÉS : recopie chaque intitulé seul sur sa ligne, exactement comme dans le plan (ils sont mis en gras automatiquement).
CITATIONS : chaque paragraphe contient au moins une référence d'un vrai auteur reconnu du domaine, entre parenthèses, strictement conforme à la norme ${citationStyle} (APA : (Auteur, année, p. x) ; Chicago auteur-date : (Auteur année, page) ; Harvard : (Auteur année) ; Vancouver : [n]). Aucune référence inventée ; privilégie les notices fournies.
Chaque intitulé du plan sur sa propre ligne, sans le répéter, sans symbole * ni #. N'écris jamais le mot « Développement » comme titre.`;
  if (role === 'introduction') {
    return `${common}
STRUCTURE DE L'INTRODUCTION :
1. ${opening ? "Commence directement par un paragraphe de présentation (sans titre) qui annonce les principaux points traités dans cette introduction, avant le premier intitulé." : "L'ouverture de l'introduction est déjà rédigée : commence directement par le premier intitulé ci-dessous."}
2. Rédige ensuite chaque intitulé ci-dessous dans l'ordre exact, sans en sauter aucun, numéroté en chiffres romains (I, II, III…), sous-points A, B, C puis 1, 2, 3.
3. Lorsqu'un intitulé contient des sous-points A, B, C, ouvre-le par une courte phrase qui présente ces sous-points.
4. Si l'intitulé « Annonce du plan » figure ci-dessous : un à deux paragraphes en texte courant, sans aucun intitulé, liste, tiret ni numérotation. Présente chaque chapitre (ou partie) et ses sections avec des enchaînements élégants (« Dans un premier temps… », « Il s'agira ensuite de… », « Ce cheminement conduira enfin à… »), dans l'ordre : ${majorTitles.join(' ; ') || 'selon le plan validé'}.
5. N'écris l'introduction qu'une seule fois. Ne commence aucun chapitre.
Intitulés :
${outline}`;
  }
  if (role === 'conclusion') {
    return `CONCLUSION GÉNÉRALE (450 à 600 mots, une page à une page et demie maximum) : synthèse des résultats de chaque chapitre, réponse à la problématique, confirmation ou infirmation des hypothèses, limites, recommandations et perspectives de recherche. Aucun sous-titre, aucune nouvelle citation longue, aucune bibliographie.`;
  }
  return `${common}
STRUCTURE DE CETTE PARTIE :
1. ${opening ? 'Commence par un court paragraphe introductif qui présente les sections qui seront traitées.' : 'Le début de cette partie est déjà rédigé : commence directement par le premier intitulé ci-dessous.'}
2. Au début de chaque section, un court paragraphe présente les paragraphes qui la composent.
3. Au début de chaque paragraphe (ou point) précédant des sous-points A, B, C, une courte phrase présente ces sous-points.
4. Traite chaque intitulé dans l'ordre, sans en sauter aucun, et développe chaque sous-point en profondeur avant de passer au suivant ; termine la partie par une brève transition.
Intitulés à suivre dans l'ordre exact :
${outline}`;
}

/** Bibliographie classée comme dans un vrai mémoire, adaptée au domaine. */
export function bibliographyDirectives(style: string, subject: string): string {
  const law = /droit|juridique|loi|constitution|p[ée]nal|civil|contentieux/i.test(subject);
  const health = /m[ée]decine|sant[ée]|clinique|infirmi|pharmac|[ée]pid[ée]mi/i.test(subject);
  const order = law
    ? 'I. Textes légaux et réglementaires ; II. Jurisprudence ; III. Ouvrages ; IV. Articles et revues ; V. Thèses et mémoires ; VI. Rapports et documents officiels ; VII. Webographie'
    : health
      ? 'I. Ouvrages ; II. Articles scientifiques ; III. Rapports et recommandations officielles (OMS, ministères) ; IV. Thèses et mémoires ; V. Webographie'
      : 'I. Ouvrages ; II. Articles scientifiques et revues ; III. Thèses et mémoires ; IV. Rapports et documents officiels ; V. Webographie';
  return `Rédige la bibliographie finale selon la norme ${style}${health && /vancouver/i.test(style) ? ' (numérotée dans l\'ordre de citation)' : ', classée par ordre alphabétique des auteurs dans chaque rubrique'}.
Rubriques dans cet ordre (n'affiche que celles qui contiennent des entrées) : ${order}.
Chaque rubrique sur sa propre ligne, puis une entrée par ligne : Auteur, Initiale. (année). Titre. Éditeur ou revue, volume(numéro), pages. Lien s'il existe.
N'inclus que les auteurs réellement cités dans le texte et les notices fournies ; aucune entrée inventée, aucune mention « à vérifier ». Pas de titre BIBLIOGRAPHIE, pas de table des matières.`;
}
