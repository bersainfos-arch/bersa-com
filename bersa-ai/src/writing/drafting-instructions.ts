import type { BersaDocumentKind } from "./document-blueprints";
import { DOCUMENT_BLUEPRINTS } from "./document-blueprints";
import type { PlanSection } from "./plan";
import { buildAnalysisFramework } from "../reasoning/analysis-framework";
import { buildSourceEvaluationRules } from "../research/source-evaluation";

export interface DraftingContext {
  kind: BersaDocumentKind;
  subject: string;
  approvedPlan: readonly PlanSection[];
  currentSection: PlanSection;
  requestedTotalWords: number;
  wordsAlreadyWritten: number;
  targetSectionWords: number;
  remainingSections: number;
  userRequirements: string[];
  sourceNotes: string[];
}
const formatPlan = (sections: readonly PlanSection[]) =>
  [...sections].sort((a, b) => a.order - b.order)
    .map((section) => `${"  ".repeat(Math.max(0, section.level - 1))}- ${section.title}`).join("\n");

/** Builds a bounded, self-contained prompt for one resumable document section. */
export function buildSectionDraftingInstructions(context: DraftingContext): string {
  const blueprint = DOCUMENT_BLUEPRINTS[context.kind];
  const remaining = Math.max(0, context.requestedTotalWords - context.wordsAlreadyWritten);
  return [
    "Tu es le moteur de rédaction académique et professionnelle de BERSA.",
    `TYPE DE DOCUMENT : ${blueprint.label}`,
    `SUJET EXACT : ${context.subject}`,
    `OBJECTIF GLOBAL : ${context.requestedTotalWords} mots, soit environ ${Math.ceil(context.requestedTotalWords / 500)} pages A4.`,
    `DÉJÀ RÉDIGÉ : ${context.wordsAlreadyWritten} mots.`,
    `VOLUME RESTANT : environ ${remaining} mots répartis sur ${context.remainingSections} rubriques.`,
    `OBJECTIF DE CETTE RUBRIQUE : environ ${context.targetSectionWords} mots. Produis une section substantielle et complète, sans dépasser inutilement cette cible.`,
    "", "PLAN VALIDÉ — SOURCE DE VÉRITÉ IMMUTABLE :", formatPlan(context.approvedPlan), "",
    `RUBRIQUE À RÉDIGER MAINTENANT : ${context.currentSection.title}`,
    "Rédige uniquement cette rubrique, sans modifier, supprimer, fusionner ou renommer les autres rubriques.",
    "Ne recommence pas les parties déjà rédigées. Ne passe pas à la rubrique suivante.",
    "Développe une argumentation substantielle, progressive et précise, avec des paragraphes complets.",
    "Chaque paragraphe doit présenter une idée, l'expliquer, l'étayer et la relier au raisonnement général.",
    "Évite les répétitions, les généralités vides, les listes artificielles et les conclusions prématurées.",
    "N'invente jamais une source, un auteur, une citation, une décision, une statistique ou une page.",
    "Si les éléments de preuve manquent, indique clairement qu'une vérification documentaire est nécessaire.",
    "Respecte la langue, le niveau académique, la discipline et les exigences de l'utilisateur.",
    "Assure une transition naturelle avec la rubrique précédente sans la réécrire.",
    "", buildAnalysisFramework(), "", "RÈGLES DU TYPE DE DOCUMENT :",
    ...blueprint.writingRules.map((rule) => `- ${rule}`), "",
    "RÈGLES D'ÉVALUATION DES SOURCES :", ...buildSourceEvaluationRules(), "",
    "EXIGENCES DE L'UTILISATEUR :", ...context.userRequirements.map((rule) => `- ${rule}`), "",
    "NOTES DOCUMENTAIRES FOURNIES (éléments non vérifiés tant qu'ils ne sont pas sourcés) :",
    ...context.sourceNotes.map((note) => `- ${note}`), "",
    "N'ajoute pas une bibliographie finale avant la fin du document. Termine au point naturel de la rubrique actuelle.",
  ].join("\n");
}
