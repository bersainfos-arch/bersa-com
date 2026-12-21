import theseDoctorat from '../../../docs/prompts/these-doctorat/PROMPT.md?raw';
import memoireMaster from '../../../docs/prompts/memoire-master/PROMPT.md?raw';
import memoireLicence from '../../../docs/prompts/memoire-licence/PROMPT.md?raw';
import tfcGraduat from '../../../docs/prompts/tfc-graduat/PROMPT.md?raw';
import projetProtocole from '../../../docs/prompts/projet-protocole-recherche/PROMPT.md?raw';
import articleScientifique from '../../../docs/prompts/article-scientifique/PROMPT.md?raw';
import rapportStage from '../../../docs/prompts/rapport-stage/PROMPT.md?raw';
import rapportRecherche from '../../../docs/prompts/rapport-recherche/PROMPT.md?raw';
import ouvrageLivre from '../../../docs/prompts/ouvrage-livre/PROMPT.md?raw';
import documentAdministratif from '../../../docs/prompts/document-administratif/PROMPT.md?raw';
import documentJuridique from '../../../docs/prompts/document-juridique/PROMPT.md?raw';
import businessPlan from '../../../docs/prompts/business-plan-projet/PROMPT.md?raw';
import supportPedagogique from '../../../docs/prompts/support-pedagogique/PROMPT.md?raw';
import cvProfessionnel from '../../../docs/prompts/cv-professionnel/PROMPT.md?raw';
import communicationVisuelle from '../../../docs/prompts/communication-visuelle/PROMPT.md?raw';

const DOCUMENT_MASTER_PROMPTS = {
  theseDoctorat,
  memoireMaster,
  memoireLicence,
  tfcGraduat,
  projetProtocole,
  articleScientifique,
  rapportStage,
  rapportRecherche,
  ouvrageLivre,
  documentAdministratif,
  documentJuridique,
  businessPlan,
  supportPedagogique,
  cvProfessionnel,
  communicationVisuelle,
} as const;

function normalizeDocumentPromptKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[\s-]+/g, '_').replace(/[^a-z0-9_+]/g, '').replace(/_+/g, '_');
}

/** Select exactly one full master prompt using document type aliases and category fallback. */
export function getDocumentMasterPrompt(typeId: string, academicLevel = '', category = ''): string {
  const id = normalizeDocumentPromptKey(typeId);
  const group = normalizeDocumentPromptKey(category);
  const level = normalizeDocumentPromptKey(academicLevel);
  let prompt: string | undefined;

  if (/these|doctorat|phd/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.theseDoctorat;
  else if (/memoire|dissertation/.test(id)) {
    prompt = /licence|graduat|bachelor|bac\s*\+?\s*3|undergraduate/.test(level)
      ? DOCUMENT_MASTER_PROMPTS.memoireLicence
      : DOCUMENT_MASTER_PROMPTS.memoireMaster;
  } else if (/tfc|travail_pratique|travail_fin_cycle|graduat/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.tfcGraduat;
  else if (/protocole|projet_recherche|research_proposal/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.projetProtocole;
  else if (/article|art_scientifique|publication_scientifique|scientific_paper/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.articleScientifique;
  else if (/rapport_stage|stage_report/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.rapportStage;
  else if (/rapport_recherche|rapport_pro|rapport_activite|etude_cas|evaluation_report/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.rapportRecherche;
  else if (/cv|curriculum|resume|profil_professionnel/.test(id) || group === 'cv') prompt = DOCUMENT_MASTER_PROMPTS.cvProfessionnel;
  else if (/affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(id) || /affiches|flyers|invitations/.test(group)) prompt = DOCUMENT_MASTER_PROMPTS.communicationVisuelle;
  else if (/business_plan|plan_affaires|plan_entreprise|projet_pro/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.businessPlan;
  else if (/juridique|contrat|statuts|mise_en_demeure|proces_verbal_ag|requete|conclusions/.test(group + '_' + id)) prompt = DOCUMENT_MASTER_PROMPTS.documentJuridique;
  else if (/administratif|correspondance|lettre|note_de_service|convocation|circulaire|proces_verbal|compte_rendu/.test(group + '_' + id)) prompt = DOCUMENT_MASTER_PROMPTS.documentAdministratif;
  else if (/support_pedagogique|syllabus|fiche_cours|module_pedagogique|lesson_plan|teaching_material|expose/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.supportPedagogique;
  else if (/ouvrage|livre|ebook|roman_fiction|monographie|manuel|book|guide_pratique/.test(id)) prompt = DOCUMENT_MASTER_PROMPTS.ouvrageLivre;

  return prompt?.trim() ?? '';
}

export const ACADEMIC_PROMPT_GUIDELINES = `
RÈGLES GÉNÉRALES DE RÉDACTION :
- Le guide officiel de l'établissement, le canevas du département, les consignes de l'éditeur et le plan expressément validé par l'utilisateur priment sur tout modèle générique.
- Identifier le genre, le niveau, la discipline, la juridiction, le lectorat et les exigences de forme avant de choisir une structure.
- Ne jamais imposer à tous les documents un nombre fixe de chapitres, de méthodes, d'auteurs, de pages ou un ordre universel des éléments finaux.
- Adapter le niveau de détail au volume demandé et à la nature du document. La densité ne signifie pas répétition ni remplissage.
- Aucun message conversationnel, salutation, slogan ou mention de marque dans le corps du document, sauf demande explicite.
- Un chapeau introductif est utile lorsqu'un titre annonce plusieurs subdivisions; ne pas en ajouter artificiellement à une lettre, un formulaire, un résumé, une liste ou un document bref.
- Séparer faits vérifiés, données fournies, hypothèses, interprétations, opinions et recommandations.
- Ne jamais inventer auteur, citation, référence, décision, article de loi, statistique, entretien, résultat, signature, date, page ou DOI. Marquer les lacunes [À VÉRIFIER] ou [À COMPLÉTER].
- Respecter le style de citation demandé; ne pas forcer APA si le domaine ou l'établissement exige Vancouver, Chicago, ISO 690, MLA ou un autre système.
- Placer références, annexes, glossaire, index et table des matières selon le guide applicable et le genre. La table des matières doit être générée à partir des titres réels après finalisation; ne pas inventer sa pagination.
- Utiliser une hiérarchie de titres lisible. Ne pas confondre conformité formelle et qualité scientifique : signaler séparément les contrôles terminés et les points non vérifiés.
- HIÉRARCHIE DOCUMENTAIRE : privilégier les sources primaires et officielles, les données originales, les textes et décisions authentiques, les rapports institutionnels, puis les publications scientifiques évaluées par les pairs et les ouvrages académiques reconnus. Les pages secondaires servent d'orientation, pas de preuve unique.
- CONTRÔLE DES RÉFÉRENCES : une notice bibliographique, un résultat de moteur de recherche, un DOI ou un résumé ne prouve pas que le texte intégral a été consulté. Vérifier l'auteur, le titre, l'année, l'éditeur ou la revue, le DOI et l'URL à partir de la notice ou de la page correspondante. Ne jamais annoncer « vérifié » sans ce contrôle.
- CITATIONS ET PAGINATION : ne citer directement que les passages effectivement consultés et avec leur repère exact. Ne jamais fabriquer une citation, une page, un paragraphe, un article de loi ou un numéro de décision. Si le repère manque, paraphraser prudemment ou marquer [SOURCE À CONSULTER].
- ORIGINALITÉ : produire une synthèse et une argumentation originales, ne pas copier des formulations longues, ne pas maquiller un emprunt en paraphrase et ne pas inventer un taux de similarité ou une certification anti-plagiat. Les idées empruntées restent attribuées.
- PREUVES : rattacher les affirmations importantes, chiffres, dates, résultats et recommandations à une preuve identifiable. Distinguer explicitement fait établi, donnée fournie, estimation, hypothèse, interprétation et exemple fictif.
- ACTUALISATION : pour une loi, une règle, une norme, une statistique ou un fait évolutif, préciser pays/juridiction, date et version consultée. Si l'actualité n'a pas été contrôlée, indiquer [ACTUALISATION À VÉRIFIER].
- CORROBORATION : confronter les sources sur les affirmations déterminantes; signaler contradictions, limites, biais, conflits d'intérêts et absence de confirmation indépendante au lieu de les dissimuler.
- ADAPTATION : respecter les réalités linguistiques, institutionnelles, économiques et documentaires de la RDC et de l'Afrique lorsqu'elles concernent le sujet, sans généraliser une expérience locale à tout un pays ou continent.
- CONTRÔLE ÉDITORIAL : vérifier la cohérence entre titre, problématique, objectifs, méthode, développement, résultats et conclusion; contrôler les transitions, répétitions, définitions, tableaux, unités, calculs et renvois internes.
- LIVRABLE HONNÊTE : ne jamais prétendre qu'un document est officiellement approuvé, juridiquement validé, évalué par les pairs, indexé, exempt de plagiat ou garanti accepté. Distinguer une rédaction terminée d'une vérification institutionnelle ou experte qui reste à faire.
`;

export function getDocumentStructurePrompt(typeId: string, title: string, academicLevel = '', category = ''): string {
  const id = normalizeDocumentPromptKey(typeId);
  const group = normalizeDocumentPromptKey(category);
  if (/article|art_scientifique|publication_scientifique|scientific_paper/.test(id)) {
    return `Sujet : "${title}". Type : article scientifique.
Identifier le genre exact (recherche originale, revue systématique/narrative, étude qualitative, étude de cas, article doctrinal, technique ou méthodologique), la revue cible et ses instructions aux auteurs. Prévoir uniquement les sections pertinentes au genre : titre, résumé, mots-clés, introduction, méthodes/corpus, résultats ou développement analytique, discussion, limites, conclusion, références et déclarations éditoriales. Pour une revue systématique, prévoir stratégie de recherche, critères d'inclusion/exclusion et processus de sélection; pour un article doctrinal, organiser la question juridique, les sources et la démonstration; pour un article technique, décrire dispositif et évaluation reproductible. Ne pas imposer IMRaD aux genres qui ne le suivent pas. Ne jamais inventer résultats, auteurs, revue ou références.`;
  }

  if (/rapport_stage|stage_report/.test(id)) {
    return `Sujet : "${title}". Type : Rapport de stage.
Prévois selon le carnet de stage et le guide de l'établissement : introduction et objectifs; organisme et service d'accueil; cadre et durée; missions réellement confiées; activités réalisées; méthodes et outils; résultats/productions; compétences acquises; difficultés; analyse; recommandations réalistes; conclusion; annexes disponibles. La bibliographie et la table des matières ne sont ajoutées que si le guide ou le besoin du rapport les exige. N'invente ni activité, ni présence, ni appréciation, ni attestation.`;
  }

  if (/etude_cas/.test(id)) {
    return `Sujet : "${title}". Type : Étude de cas.
Construis un plan adapté au cas réel, au mandat et à la discipline. Prévois selon pertinence : délimitation du cas; contexte et données disponibles; critères ou cadre d'analyse; diagnostic; options; recommandations; limites et conclusion. N'invente ni faits, ni données, ni témoignages. Références, pièces annexes et table des matières uniquement si le guide, le mandat ou le besoin les exige. Retourne uniquement les intitulés hiérarchisés.`;
  }

  if (/protocole|projet_recherche|research_proposal/.test(id)) {
    return `Sujet : "${title}". Type : Projet/protocole de recherche.
Élabore un plan conforme au guide de l'établissement et au type d'étude. Selon pertinence : résumé; contexte et justification; état de la question; problème et questions; objectifs; hypothèses ou propositions si adaptées; cadre conceptuel; méthodologie détaillée; population/corpus et échantillonnage si nécessaires; collecte et analyse; éthique et protection des participants si applicable; limites; faisabilité, calendrier, ressources et budget; résultats attendus et valorisation. Ne rends pas les hypothèses, l'enquête, le consentement ou les annexes artificiellement obligatoires pour toutes les disciplines. Références et table des matières selon le canevas réel. Retourne uniquement les intitulés hiérarchisés.`;
  }

  if (/memoire|dissertation|tfc|travail_pratique|travail_fin|graduat/.test(id)) {
    return `Sujet : "${title}". Type : ${typeId}.
Élabore un plan proportionné au niveau et à la discipline. Demande l'établissement, la faculté, le guide officiel, le diplôme exact, le terrain ou corpus et la méthode. Si ces éléments manquent, indique que le plan est provisoire.
- Ne fixe pas automatiquement deux ou trois chapitres : choisis le nombre et l'architecture selon la démonstration, le volume, la discipline et le canevas local.
- N'impose pas d'hypothèses si la recherche est exploratoire, qualitative, historique, juridique, descriptive ou si la discipline ne les exige pas.
- Ne rends pas obligatoires enquête de terrain, trois méthodes ou trois techniques. Justifie uniquement les méthodes et instruments réellement adaptés.
- Pour une recherche empirique : question, objectifs, concepts/variables, population/corpus, échantillonnage, collecte, analyse, résultats, discussion et limites.
- Pour une recherche juridique/doctrinale : corpus normatif, jurisprudence et doctrine vérifiés, méthode d'interprétation et démonstration.
- Pour lettres/histoire : corpus, critique des sources, contextualisation et analyse.
- Pour sciences appliquées/ingénierie/informatique : conception, protocole, critères de test, résultats reproductibles et limites.
INTRODUCTION GÉNÉRALE : contexte et état de la question; problématique et questions; objectifs; hypothèses/propositions si pertinentes; intérêt; délimitations; définitions; cadre théorique/conceptuel; méthode; sources/corpus/terrain; limites; annonce du plan selon le guide.
CORPS : parties et chapitres nécessaires à la démonstration, avec titres précis, sections équilibrées et progression logique. Chaque chapitre répond à une fonction clairement identifiée.
CONCLUSION GÉNÉRALE : réponse à la question; bilan des objectifs; résultats/arguments; limites; recommandations fondées et perspectives.
ÉLÉMENTS FINAUX : références, annexes, glossaire et table des matières selon les exigences réelles du guide et du genre.
Retourne uniquement les intitulés hiérarchisés, un par ligne. Ne fabrique aucune donnée ni exigence institutionnelle.`;
  }

  if (/rapport|compte_rendu|note_synthese/.test(id)) {
    return `Sujet : "${title}". Type : rapport ou compte rendu.
Identifier mandat et destinataire. Prévoir selon le cas : résumé exécutif; contexte et objectifs; périmètre; méthode et pièces consultées; constats factuels; analyse; limites; conclusions; recommandations avec responsable, échéance et indicateur; annexes probantes. Ne pas imposer toutes ces rubriques à un rapport bref. Séparer faits, interprétations et décisions.`;
  }

  if (/ouvrage|livre|ebook|manuel|guide_pratique/.test(id)) {
    return `Sujet : "${title}". Type : ouvrage/livre/manuel.
Identifier le genre, le lectorat, la promesse éditoriale, l'éditeur et ses consignes. Préparer note d'intention, résumé, sommaire commenté et fiches de chapitres. Construire une progression propre au genre; ne pas imposer un plan de mémoire. Manuel : objectifs, prérequis, exemples et exercices. Ouvrage scientifique : méthode, démonstration et discussion. Guide : procédures, risques et dépannage. Références, glossaire, index et annexes selon utilité et consignes.`;
  }

  if (/juridique/.test(group + '_' + id) || /contrat|statuts|mise_en_demeure|proces_verbal_ag|requete|conclusions/.test(id)) {
    return `Sujet : "${title}". Type : document juridique.
Identifier la juridiction et le régime applicables, puis choisir la structure adaptée au document : contrat, statuts, mise en demeure, procès-verbal ou consultation. Présenter les faits et parties uniquement à partir des informations fournies; distinguer clauses, fondements, obligations, délais et risques. Vérifier les textes RDC/OHADA et leur version avant toute affirmation. Ne jamais inventer signature, numéro, décision, qualité ou article de loi. Signaler [À VÉRIFIER] si la source normative manque.`;
  }

  if (/administratif|correspondance/.test(group + '_' + id) || /lettre|note_de_service|convocation|circulaire|proces_verbal/.test(id)) {
    return `Sujet : "${title}". Type : document administratif.
Identifier administration, émetteur, destinataire, compétence, objet et modèle officiel. Choisir la structure adaptée : lettre, note de service, note de synthèse, procès-verbal, compte rendu, rapport, circulaire, convocation ou recours. Ne jamais imposer introduction, chapitres ou bibliographie à une correspondance administrative. Ne jamais inventer signature, cachet, référence, décision, quorum, date ou fondement juridique. Marquer les champs manquants [À COMPLÉTER].`;
  }

  if (/affiche|flyer|depliant|invitation|carte_visite|certificat_reussite/.test(id) || /affiches|flyers|invitations/.test(group)) {
    return `Sujet : "${title}". Type : support de communication visuelle.
Identifier le support exact, le public, l'objectif, le format, les informations confirmées, la charte et le canal de diffusion. Organiser le contenu par zones ou panneaux : titre, message principal, informations pratiques, offre ou programme, appel à l'action et contacts selon le support. Pour une invitation, faire ressortir hôte, événement, date, heure, lieu et RSVP. Pour un certificat, utiliser uniquement les faits et signataires autorisés. Ne jamais inventer prix, date, intervenant, adresse, signature, cachet ou numéro. Retourner le texte prêt à placer et les champs restant à compléter.`;
  }

  if (/cv|curriculum|resume|profil_professionnel/.test(id) || group === 'cv') {
    return `Sujet : "${title}". Type : CV professionnel.
Identifier le poste, le secteur, le pays et le canal de candidature. Construire un CV fidèle aux seules expériences, formations et compétences fournies. Selon le profil : en-tête et coordonnées choisies; titre ciblé; résumé professionnel facultatif; expériences; formation; compétences techniques; langues avec niveaux honnêtes; certifications, projets, publications ou bénévolat pertinents. Pour un débutant, valoriser stages et projets sans les présenter comme emplois. Adapter les mots-clés à l'offre uniquement si les compétences sont démontrées. Ne jamais inventer dates, diplômes, résultats, employeurs ou niveaux. Signaler les champs manquants [À COMPLÉTER].`;
  }

  if (/business|plan_affaires|projet_entreprise|projet_pro/.test(id)) {
    return `Sujet : "${title}". Type : plan d'affaires/projet.
Prévoir selon le projet : résumé exécutif; promoteur et équipe; problème/opportunité; proposition de valeur; marché et segments; concurrence; modèle économique; stratégie commerciale; opérations; ressources humaines; cadre juridique/fiscal à vérifier; risques; mise en œuvre; prévisions financières, hypothèses, trésorerie, seuil de rentabilité et scénarios. Ne pas inventer données de marché ou coûts : distinguer sources, hypothèses et estimations.`;
  }

  if (/support_pedagogique|syllabus|fiche_cours|module|lesson_plan|teaching_material|expose/.test(id)) {
    return `Sujet : "${title}". Type : support pédagogique.
Identifier public, niveau, durée, programme et compétences. Structurer selon le livrable : syllabus, fiche de cours, séquence, module, leçon, TD/TP ou évaluation. Aligner objectifs mesurables, contenus, activités, ressources et évaluations. Ajouter consignes, corrigés ou barèmes lorsque demandés; ne pas transformer le support en mémoire.`;
  }

  if (/these/.test(id)) {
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

  return `Sujet : "${title}". Type : ${typeId || "document à préciser"}.
Identifier d'abord le genre exact, le public, le niveau, la discipline, les consignes institutionnelles et le livrable attendu. Proposer ensuite une structure propre à ce genre, sans imposer un plan universitaire générique. Respecter le plan fourni et les exigences officielles. Ne fabriquer aucune information. Retourner uniquement les intitulés hiérarchisés.`;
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

export function requestedDocumentWordCount(data: { length?: string; wordCount?: number; modelId?: string; category?: string }): number {
  if (data.wordCount && data.wordCount > 0) return data.wordCount;
  const id = (data.modelId || '').toLowerCase();
  const formalShort = /lettre_|note_de_service|convocation|demission|motivation|demande_emploi|demande_stage|attestation|certificat|invitation/.test(id);
  if (formalShort) return data.length === 'long' || data.length === 'tres_long' ? 900 : data.length === 'moyen' ? 650 : 400;
  if (/proces_verbal|compte_rendu|expose_acad/.test(id)) return data.length === 'long' || data.length === 'tres_long' ? 1800 : data.length === 'moyen' ? 1200 : 700;
  if (/contrat_|mise_en_demeure|statuts_|juridique/.test(id)) return data.length === 'long' || data.length === 'tres_long' ? 3000 : data.length === 'moyen' ? 1800 : 1000;
  if (/rapport_stage|rapport_pro|rapport_activite|travail_pratique/.test(id)) return data.length === 'long' || data.length === 'tres_long' ? 7000 : data.length === 'moyen' ? 4000 : 2500;
  if (/cv_|affiche_|flyer_|carte_visite|certificat_reussite/.test(id)) return 350;
  switch (data.length) {
    case 'court': return 5000;
    case 'moyen': return 10000;
    case 'long': return 25000;
    case 'tres_long': return 50000;
    default: return 10000;
  }
}

function formatCitationStyleInstruction(style = 'AUTO'): string {
  const normalized = (style || 'AUTO').toUpperCase();
  if (normalized === 'AUTO' || normalized === 'AUTOMATIQUE' || normalized === 'NON PRÉCISÉ' || normalized === 'NON PRECISE') {
    return `Style de citation : DÉTERMINATION AUTOMATIQUE CONTRÔLÉE. Vérifie d'abord le guide officiel de l'établissement, de la revue ou du destinataire. À défaut, identifie la discipline et le type de document, puis propose le système reconnu le plus adapté (par exemple Vancouver en biomédecine, OSCOLA ou méthode juridique locale en droit, IEEE en ingénierie, APA/Chicago/MLA selon les sciences humaines et sociales). N'impose pas APA par défaut. Si le choix reste incertain, signale [NORME À CONFIRMER] et applique provisoirement un format cohérent sans prétendre qu'il est obligatoire.`;
  }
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
  citationStyle = 'AUTO',
  opening = true,
  disciplineContext = '',
  documentTypeId = '',
  documentCategory = ''
): string {
  const citationRule = formatCitationStyleInstruction(citationStyle);
  const compactDocument = /lettre_|note_de_service|convocation|attestation|certificat|demission|cv_|affiche_|flyer_|invitation_|carte_visite/.test(documentTypeId)
    || documentCategory === 'administratif'
    || (documentCategory === 'juridique' && !/memoire|these|tfc|dissertation/.test(documentTypeId));

  const common = `RÈGLES DE FOND ET DE FORME :
- ${compactDocument ? "Respecte la longueur utile au genre et à la fonction du document ; ne force aucune cible universitaire de mots ou de pages." : `Atteins une cible de ${targetWords} mots réels pour ce bloc (hors titres). Ne t'arrête pas avant d'avoir atteint au minimum cette cible ; vise une marge maximale de 2 % au-dessus.`}
- ${compactDocument ? "Rédige directement, avec des informations exactes, une formulation claire et une progression fonctionnelle adaptée au destinataire." : "MÉTHODE DE RÉDACTION DE HAUT NIVEAU : construis un raisonnement original, précis et progressif. Chaque paragraphe doit porter une idée directrice identifiable, l'expliquer, l'étayer par une source, une règle, une donnée ou un exemple pertinent, en discuter la portée et la relier à la problématique."}
- ${compactDocument ? "Distingue les faits fournis, les demandes, les engagements et les éléments restant à compléter ; n'ajoute aucune affirmation non étayée." : "DÉMONSTRATION, PAS DE REMPLISSAGE : distingue les faits, les règles applicables, les positions doctrinales, l'analyse personnelle et les conséquences. Compare les thèses concurrentes, expose les limites et objections sérieuses, puis justifie la conclusion retenue."}
- ${compactDocument ? "Utilise des paragraphes courts et lisibles ; chaque champ, clause ou point doit remplir une fonction précise." : "DENSITÉ ET COHÉRENCE : privilégie des paragraphes développés et substantiels, des articulations logiques explicites, des transitions naturelles et une progression sans répétitions. Chaque sous-point doit recevoir un traitement réel, proportionné à son importance."}
- FIDÉLITÉ AU PLAN : traite tous les intitulés de l'outline dans leur ordre exact. Recopie chaque intitulé sans le fusionner, le renommer, le déplacer ou le remplacer. N'anticipe pas une rubrique suivante et ne considère jamais une rubrique comme traitée si son contenu manque.
- FIABILITÉ DOCUMENTAIRE : ne fabrique jamais un auteur, un ouvrage, une décision, un article de loi, une citation, une date, une page ou une statistique. Si une référence n'est pas vérifiable dans les sources reçues ou dans tes connaissances fiables, formule prudemment l'analyse sans inventer de référence.
- CITATIONS ET TRAÇABILITÉ :
  * ${citationRule}
  * Cite les sources lorsqu'une idée, une donnée, une théorie, une règle ou une citation leur est attribuable ; la densité des références dépend du type de document et de la discipline.
  * N'ajoute jamais une référence simplement pour remplir un paragraphe. Ne fabrique ni auteur, ni titre, ni date, ni page, ni DOI, ni décision.
  * Si les sources fournies ne permettent pas de vérifier une affirmation, signale le besoin de vérification au lieu d'inventer une citation.
- ${compactDocument ? "ADAPTATION AUX DOCUMENTS COURTS : n'ajoute pas de chapeau académique, de chapitres ou de subdivisions artificiels. Pour une lettre, une note, un formulaire ou un acte bref, respecte la structure fonctionnelle du genre et va directement à l'objet, aux faits, à la demande ou aux clauses utiles." : "OBLIGATION DE CHAPEAU INTRODUCTIF : tout titre comportant des subdivisions (parties, chapitres, sections, paragraphes, sous-points) s'ouvre par 1 à 2 paragraphes substantiels qui situent l'objet et annoncent les subdivisions avant d'aborder la première division. Ne saute jamais directement au sous-titre."}
- ${compactDocument ? "CHAMPS ET CLAUSES : traite uniquement les champs et clauses nécessaires au document ; évite les subdivisions et développements artificiels." : "SOUS-POINTS ET PARAGRAPHES : Développe chaque sous-point (A., B., C., 1., 2., 3.) en plusieurs paragraphes d'idées argumentés, séparés par une ligne vide."}
- ${compactDocument ? "Respecte les intitulés et champs réellement prévus par le genre. N'invente aucune rubrique universitaire, aucun numéro de chapitre et aucune rubrique « Organisation du travail »." : "Recopie chaque intitulé du plan validé dans le même ordre, seul sur sa ligne, sans exception ni suppression."}
- INTERDICTION D'ÉTIQUETTE « TRANSITION » : N'écris jamais « Transition : », « [Transition] » ou « Phrase de transition : ». Assure la transition naturellement dans le flux rédactionnel.
- Discipline et contexte à respecter : ${disciplineContext || 'déduire prudemment du sujet et des consignes'}.`;

  if (role === 'abstract') {
    return `RÉSUMÉ / ABSTRACT — cible approximative : ${targetWords} mots.
- Présente en un seul bloc concis le contexte, l'objectif, la démarche, et les perspectives attendues.
- Rédige un résumé autonome, clair et fluide.`;
  }

  if (role === 'introduction') {
    return `${common}
INTRODUCTION DU DOCUMENT :
- Le plan validé et les consignes propres au type de document déterminent les rubriques à traiter.
- Traite exclusivement les intitulés réellement présents dans l'outline ci-dessous; ne crée pas automatiquement de rubrique absente.
- Pour un travail de recherche, présente selon pertinence le contexte, l'état de la question, la problématique, les questions, les objectifs, les hypothèses ou propositions si nécessaires, l'intérêt, les délimitations, les concepts, la méthode, le corpus/terrain et les limites.
- Pour un document non académique, adapte l'ouverture à sa fonction : objet et contexte pour une note; objet et destinataire pour une lettre; mandat et périmètre pour un rapport; public et objectifs pour un support pédagogique; promesse éditoriale pour un ouvrage.
- N'invente pas une enquête, des auteurs, un terrain, des données, des hypothèses ni une méthode. N'impose aucun nombre minimal de méthodes, techniques ou auteurs.
- Termine par la liaison ou la présentation des étapes suivantes uniquement si le genre et le plan le requièrent.
- N'ajoute pas de titre « annonce du plan » si celui-ci n'existe pas dans le plan validé.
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
- ${compactDocument ? 'Rédige directement selon la forme utile au document court : paragraphes fonctionnels, champs, clauses ou points d’action. N’ajoute ni chapeau de chapitre ni sous-points A/B/C artificiels.' : opening ? 'Commence impérativement par un chapeau substantiel qui situe l’objet du chapitre et annonce ses différentes sections.' : 'Poursuis le raisonnement sans répéter le chapeau général.'}
- ${compactDocument ? 'Garde une formulation concise, précise et directement exploitable; chaque paragraphe doit remplir une fonction identifiable.' : 'Sous chaque section, insère un chapeau annonçant les paragraphes structurants. Sous chaque paragraphe, traite les sous-points prévus en plusieurs paragraphes solides, étayés par des sources, données ou exemples réels.'}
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
