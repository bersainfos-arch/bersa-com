import type { GenerationFormData } from './redaction-types';
import type { ResearchSource } from './generation-client';
import { getDocumentMasterPrompt, getDocumentStructurePrompt } from './academic-prompts';

function value(payload: Record<string, unknown>, key: string): string {
  const item = payload[key];
  return typeof item === 'string' || typeof item === 'number' ? String(item).trim() : '';
}

/**
 * Converts the progressive writer's structured section request into the plain
 * prompt expected by /api/writer. Never serialize the request object as prose.
 */
export function buildGenerationPrompt(
  payload: Record<string, unknown>,
  data: GenerationFormData,
  approvedPlan = '',
  sources: ResearchSource[] = []
): string {
  const phase = value(payload, 'phase');
  const action = value(payload, 'action');
  const subject = data.subject || data.title;
  const masterPrompt = getDocumentMasterPrompt(data.modelId, data.academicLevel ?? '', data.category);
  const common = [
    `SUJET : ${subject}`,
    `TYPE DE DOCUMENT : ${data.modelId}`,
    `CATÉGORIE : ${data.category}`,
    `NIVEAU : ${data.academicLevel ?? 'non précisé'}`,
    `LANGUE : ${data.language}`,
    `PAYS / JURIDICTION : ${data.country ?? 'non précisé'} / ${data.jurisdiction ?? 'non précisée'}`,
    `INSTITUTION : ${data.institution ?? 'non précisée'}`,
    `LONGUEUR DEMANDÉE : ${data.wordCount ?? data.customPages ?? data.length}`,
    `NORME DE CITATION : ${data.citationStyle || 'AUTOMATIQUE — guide officiel et discipline prioritaires; norme à confirmer si nécessaire'}`,
    `CONSIGNES DU FORMULAIRE : ${data.instructions || 'Aucune consigne complémentaire.'}`,
    `SECTIONS DEMANDÉES : ${data.selectedSections.join(', ') || 'document complet'}`,
    masterPrompt ? `PROMPT MAÎTRE SPÉCIFIQUE AU DOCUMENT — CONSIGNE DE RÉFÉRENCE :\n${masterPrompt}` : '',
    `CONTRAT D'EXÉCUTION INTELLIGENTE :
- Appliquer le prompt maître correspondant au type exact; ne pas mélanger les règles d'autres genres.
- Déduire le sous-type, le destinataire, le niveau et le contexte à partir des informations fiables déjà fournies.
- Ne demander une précision que si une information manquante change substantiellement la structure, la méthode, la conformité ou le sens; sinon poursuivre en signalant [À CONFIRMER].
- Adapter le plan au document, aux consignes locales et aux sections sélectionnées; distinguer exigences confirmées et recommandations.
- Pour chaque affirmation importante, préserver la traçabilité vers les sources, pièces ou données; distinguer faits, hypothèses, interprétations et recommandations.
- Détecter contradictions, répétitions, lacunes et chiffres incohérents; corriger ce qui peut l'être sans inventer.
- Respecter strictement le plan approuvé et le périmètre de la rubrique en cours.
- Ne jamais prétendre qu'une source, une donnée, une signature, une autorisation ou une validation a été vérifiée si aucune preuve n'est fournie.
- PILOTAGE AUTOMATIQUE : à chaque étape, identifier le livrable attendu, les critères de réussite, les dépendances et les informations manquantes; poursuivre sans interruption si les lacunes ne changent pas substantiellement le résultat.
- REGISTRE DE PREUVES : rattacher chaque chiffre, citation, fait sensible, règle juridique et résultat à une source, une pièce ou une donnée fournie, avec son emplacement précis lorsque disponible; lorsqu'aucune preuve n'existe, formuler une réserve visible plutôt qu'une affirmation.
- HIÉRARCHIE DES SOURCES : privilégier les sources primaires (textes officiels, données originales, décisions, rapports institutionnels, documents de terrain autorisés), puis les publications scientifiques évaluées par les pairs, puis les ouvrages académiques reconnus; utiliser les pages secondaires uniquement pour le contexte et les pistes.
- AUTHENTICITÉ BIBLIOGRAPHIQUE : une notice Crossref, un résultat Google, un titre de page ou un DOI repéré constitue une piste documentaire, pas une preuve que le contenu intégral a été consulté ni que chaque métadonnée est exacte. Ne jamais déclarer une source « vérifiée » sans contrôle de la page ou de la notice correspondante.
- CITATIONS : ne produire aucune citation directe sans texte source consulté et repère exact (page, paragraphe, article ou section). À défaut, paraphraser avec attribution prudente ou signaler [SOURCE À CONSULTER]. Ne jamais inventer de pagination.
- DONNÉES ET RÉSULTATS : distinguer données observées, données fournies, données publiées, estimations et exemples fictifs. Un exemple pédagogique doit être explicitement étiqueté comme exemple; aucun résultat attendu ne doit être présenté comme résultat obtenu.
- ACTUALITÉ : pour les règles, lois, normes, statistiques, tarifs, institutions et faits susceptibles d'évoluer, contrôler la date, la juridiction et la version; si ce contrôle est impossible, dater la limite et marquer [ACTUALISATION À VÉRIFIER].
- CONTRE-VÉRIFICATION : pour une affirmation déterminante, rechercher une confirmation indépendante ou signaler l'absence de corroboration; présenter les désaccords entre sources au lieu de les masquer.
- AUTO-ÉVALUATION AVANT ENVOI : contrôler pertinence, exactitude, cohérence, exhaustivité, lisibilité, conformité au genre, respect du plan et absence de répétitions; corriger directement les défauts certains.
- CONTRÔLE DES CONTRADICTIONS : comparer la section en cours aux éléments déjà rédigés, aux consignes et aux données d'entrée; en cas de conflit non résolu, ne pas choisir arbitrairement et signaler le point.
- GESTION DES INCERTITUDES : classer les points en confirmé, déduit avec prudence, à vérifier ou à compléter; ne jamais transformer une hypothèse en fait.
- RÉDACTION PAR UNITÉS : développer une idée principale par paragraphe, assurer les transitions, varier les constructions et éviter les formules creuses, les répétitions et le remplissage.
- CONTRÔLE DU VOLUME : viser la cible demandée sans gonfler artificiellement; privilégier la couverture complète des sous-points et la valeur informative.
- PROTECTION DU LIVRABLE : ne pas ajouter de commentaires de l'assistant, d'auto-évaluation ou de notes internes au corps final, sauf si la tâche demande un rapport d'audit.`,

  ];

  if (phase === 'plan' || action === 'plan' || action === 'reformulate_plan') {
    return [
      'TÂCHE : produire ou reformuler exclusivement le plan détaillé du document.',
      ...common,
      `OBJECTIF DE VOLUME : ${value(payload, 'desiredWords') || 'selon la longueur sélectionnée'} mots.`,
      value(payload, 'currentPlan') ? `PLAN À REFORMULER :\n${value(payload, 'currentPlan')}` : '',
      getDocumentStructurePrompt(data.modelId, subject, data.academicLevel ?? '', data.category),
      'Respecter la structure propre au type de document. Commencer par l’introduction. Retourner uniquement les intitulés hiérarchisés, sans paragraphes explicatifs et sans bibliographie.',
    ].filter(Boolean).join('\n\n');
  }

  const details = [
    `ACTION : ${action || 'rédaction'}`,
    value(payload, 'sectionTitle') ? `RUBRIQUE À TRAITER : ${value(payload, 'sectionTitle')}` : '',
    value(payload, 'sectionRole') ? `RÔLE DE LA RUBRIQUE : ${value(payload, 'sectionRole')}` : '',
    value(payload, 'outlineGroup') ? `PLAN DE LA RUBRIQUE :\n${value(payload, 'outlineGroup')}` : '',
    value(payload, 'desiredWords') ? `OBJECTIF GLOBAL DU CORPS DU DOCUMENT : ${value(payload, 'desiredWords')} mots au minimum.` : '',
    value(payload, 'targetWords') ? `OBJECTIF DE VOLUME POUR CETTE RUBRIQUE : ${value(payload, 'targetWords')} mots au minimum. Ne pas interrompre la rédaction avant d'avoir atteint cette cible.` : '',
    value(payload, 'directives') ? `DIRECTIVES DE RÉDACTION :\n${value(payload, 'directives')}` : '',
    approvedPlan ? [
      `PLAN INTÉGRAL VALIDÉ PAR L’UTILISATEUR — RÉFÉRENCE OBLIGATOIRE :\n${approvedPlan}`,
      'RÈGLE ABSOLUE : respecter ce plan validé dans son ordre et sa hiérarchie. Ne créer, supprimer, fusionner, déplacer ou renommer aucun chapitre, aucune partie ni aucune rubrique.',
      'Traiter exclusivement la rubrique actuellement demandée. Son développement doit couvrir les idées et sous-points prévus dans le plan validé, sans anticiper les rubriques suivantes ni reprendre celles déjà rédigées.',
      'Ne jamais substituer un plan académique standard au plan validé. Si une consigne semble entrer en conflit avec le plan, le plan validé prévaut ; rester dans le périmètre de la rubrique en cours.',
    ].join('\n') : 'ERREUR DE GARDE : aucun plan validé fourni. Ne pas commencer la rédaction.',
    value(payload, 'context') ? `CONTEXTE DES RUBRIQUES DÉJÀ RÉDIGÉES :\n${value(payload, 'context')}` : '',
    sources.length ? `SOURCES DOCUMENTAIRES REPÉRÉES PAR LA RECHERCHE — PISTES À CONTRÔLER, NON VALIDATION AUTOMATIQUE :\n${sources.filter(source => source.origin !== 'google-query' && /^https?:\/\//i.test(source.url)).map(source => [source.authors, source.year ? `(${source.year})` : '', source.title, source.journal, source.publisher, source.doi ? `DOI: ${source.doi}` : '', source.url].filter(Boolean).join('. ')).join('\n')}` : '',
  ].filter(Boolean);

  return [...common, ...details].join('\n\n').slice(0, 30000);
}
