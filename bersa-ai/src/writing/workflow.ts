/**
 * BERSA AI — hosted long-document workflow.
 * Large documents are generated as resumable, ordered sections. Each model call
 * stays bounded; the complete manuscript can exceed 100 A4 pages.
 */
import { streamHostedBersaResponse } from "../browser-engine";
import type { BersaDocumentKind } from "./document-blueprints";
import { buildSectionDraftingInstructions } from "./drafting-instructions";
import { buildAnalysisFramework } from "../reasoning/analysis-framework";
import { buildSourceEvaluationRules } from "../research/source-evaluation";
import {
  clampDocumentWords, estimateDocumentPages, requiredDocumentSections,
  targetWordsForNextSection,
} from "./long-document";
import {
  assembleDocument, mergeSectionDraft, type DraftCheckpoint,
} from "./checkpoint";
import {
  getNextUnwrittenSection, preserveApprovedPlan, validateApprovedPlan, type PlanSection,
} from "./plan";
import { countWords } from "./word-count";

export interface WritingRequest {
  subject: string;
  kind: BersaDocumentKind;
  targetWords: number;
  userRequirements?: string[];
  sourceNotes?: string[];
}
export interface WritingProgress {
  checkpoint: DraftCheckpoint;
  section: PlanSection;
  sectionText: string;
  completedSections: number;
  totalSections: number;
  totalWords: number;
}
const makeId = (index: number, title: string) => {
  const slug = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
  return `section-${index + 1}-${slug || "rubrique"}`;
};

export function buildPlanGenerationPrompt(request: WritingRequest): string {
  const targetWords = clampDocumentWords(request.targetWords);
  const minimumSections = requiredDocumentSections(targetWords);
  return [
    "Construis un plan scientifique et professionnel très détaillé pour le document demandé.",
    `TYPE : ${request.kind}`,
    `SUJET EXACT : ${request.subject.trim()}`,
    `VOLUME CIBLE : ${targetWords} mots, soit environ ${estimateDocumentPages(targetWords)} pages A4 à 500 mots par page.`,
    `NOMBRE MINIMAL DE RUBRIQUES : ${minimumSections}. Prévois assez de sections et sous-sections pour que chacune puisse être rédigée en environ 1 000 à 1 500 mots.`,
    "Le plan doit être proportionné au volume, progressif, exhaustif, sans doublons et comporter une introduction, des développements hiérarchisés et une conclusion adaptés au type de document.",
    "Pour un mémoire ou une thèse, organiser les parties, chapitres, sections et paragraphes avec une progression démonstrative équilibrée.",
    "Réponds uniquement avec un objet JSON valide, sans Markdown ni commentaire.",
    'Format obligatoire : {"sections":[{"title":"Introduction générale","level":1},{"title":"Première section","level":2},{"title":"Sous-section","level":3}]}',
    "N'ajoute aucun contenu rédigé : uniquement les titres et leur niveau. Respecte le nombre minimal de rubriques demandé.",
    buildAnalysisFramework(),
    "CRITÈRES DOCUMENTAIRES :",
    ...buildSourceEvaluationRules(),
    ...(request.userRequirements ?? []).map((item) => `Exigence : ${item}`),
  ].join("\n");
}

export function parseGeneratedPlan(raw: string): PlanSection[] {
  const cleaned = raw.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "");
  let candidates: Array<{ title?: unknown; level?: unknown } | string> = [];
  try {
    const parsed = JSON.parse(cleaned) as { sections?: unknown } | unknown[];
    const rows = Array.isArray(parsed) ? parsed : (parsed as { sections?: unknown }).sections;
    if (Array.isArray(rows)) candidates = rows as typeof candidates;
  } catch {
    candidates = cleaned.split("\n").flatMap((line) => {
      const match = line.match(/^\s*(#{1,6})\s+(.+?)\s*$|^\s*(?:[-*+]\s+|\d+[.)]\s+)(.+?)\s*$/);
      if (!match) return [];
      const title = (match[2] ?? match[4] ?? "").replace(/\*\*/g, "").trim();
      const level = match[1]?.length ?? 1;
      return title ? [{ title, level }] : [];
    });
  }
  const hierarchy: PlanSection[] = [];
  const sections: PlanSection[] = [];
  candidates.forEach((candidate, index) => {
    const title = typeof candidate === "string" ? candidate.trim()
      : typeof candidate.title === "string" ? candidate.title.trim() : "";
    if (!title) return;
    const rawLevel = typeof candidate === "string" ? 1 : Number(candidate.level ?? 1);
    const level = Number.isInteger(rawLevel) ? Math.min(6, Math.max(1, rawLevel)) : 1;
    let parent = hierarchy[hierarchy.length - 1];
    while (parent && parent.level >= level) {
      hierarchy.pop();
      parent = hierarchy[hierarchy.length - 1];
    }
    const id = makeId(index, title);
    const parentId = hierarchy[hierarchy.length - 1]?.id ?? null;
    const section: PlanSection = { id, title, level, parentId, order: sections.length };
    sections.push(section);
    hierarchy.push(section);
  });
  const validation = validateApprovedPlan(sections);
  if (!validation.valid) throw new Error(`Le plan généré est invalide : ${validation.errors.join(" ")}`);
  if (validation.sections.length < 2) throw new Error("Le plan généré est trop court. Demandez une nouvelle génération.");
  return validation.sections;
}

export async function generateHostedPlan(request: WritingRequest, signal?: AbortSignal): Promise<PlanSection[]> {
  if (!request.subject.trim()) throw new Error("Indiquez le sujet du document.");
  const targetWords = clampDocumentWords(request.targetWords);
  const chunks: string[] = [];
  for await (const chunk of streamHostedBersaResponse(
    [{ role: "user", content: buildPlanGenerationPrompt({ ...request, targetWords }) }], signal, 0,
    {
      maxTokens: Math.min(4096, Math.max(2048, requiredDocumentSections(targetWords) * 32)),
      temperature: 0.25,
      research: false,
    },
  )) chunks.push(chunk);
  const plan = parseGeneratedPlan(chunks.join(""));
  const minimumSections = requiredDocumentSections(targetWords);
  if (plan.length < minimumSections) {
    throw new Error(`Le plan reçu comporte ${plan.length} rubriques, alors que ${minimumSections} sont nécessaires pour garantir le volume demandé. Relancez la génération du plan.`);
  }
  return plan;
}

export function createDraftCheckpoint(documentId: string, approvedPlan: PlanSection[], targetWords: number): DraftCheckpoint {
  const validation = validateApprovedPlan(approvedPlan);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  return {
    documentId, approvedPlan: preserveApprovedPlan(validation.sections),
    completedSectionIds: [], activeSectionId: null, sectionDrafts: {}, totalWords: 0,
    targetWords: clampDocumentWords(targetWords), revision: 0, updatedAt: new Date().toISOString(),
  };
}

export function getWritingProgress(checkpoint: DraftCheckpoint) {
  const totalSections = checkpoint.approvedPlan.length;
  const completedSections = checkpoint.completedSectionIds.length;
  const text = assembleDocument(checkpoint);
  const totalWords = countWords(text);
  return {
    totalSections, completedSections,
    remainingSections: Math.max(0, totalSections - completedSections),
    totalWords, targetWords: checkpoint.targetWords,
    estimatedPages: estimateDocumentPages(totalWords),
    targetPages: estimateDocumentPages(checkpoint.targetWords),
    completion: totalSections ? Math.round((completedSections / totalSections) * 100) : 0,
    text,
  };
}

export async function draftNextHostedSection(
  checkpoint: DraftCheckpoint, request: WritingRequest,
  options: { signal?: AbortSignal; onChunk?: (fullSectionText: string) => void; onPartialCheckpoint?: (checkpoint: DraftCheckpoint) => void } = {},
): Promise<WritingProgress | null> {
  const next = getNextUnwrittenSection([...checkpoint.approvedPlan], [...checkpoint.completedSectionIds]);
  if (!next) return null;
  if (options.signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
  const before = getWritingProgress(checkpoint);
  const remainingSections = Math.max(1, before.remainingSections);
  const targetSectionWords = targetWordsForNextSection(checkpoint.targetWords, before.totalWords, remainingSections);
  const basePrompt = buildSectionDraftingInstructions({
    kind: request.kind, subject: request.subject, approvedPlan: checkpoint.approvedPlan,
    currentSection: next, requestedTotalWords: checkpoint.targetWords,
    wordsAlreadyWritten: before.totalWords, targetSectionWords, remainingSections,
    userRequirements: request.userRequirements ?? [], sourceNotes: request.sourceNotes ?? [],
  });
  const existingDraft = checkpoint.sectionDrafts[next.id]?.trim() ?? "";
  // Keep the complete draft in the checkpoint, but send only a bounded tail to the
  // model when resuming. This prevents long sections from exhausting context after
  // a reload while preserving every previously generated character locally.
  const resumeContext = existingDraft.length > 16_000
    ? "[Début de la rubrique déjà sauvegardé et conservé localement. Extrait final pour assurer la continuité :]\n"
      + existingDraft.slice(-16_000)
    : existingDraft;
  let sectionText = existingDraft ? existingDraft + "\n\n" : "";
  let partialCheckpoint = checkpoint;
  let chunkCount = 0;
  let completedStream = false;

  // A section is never validated when the model reports an output-limit stop.
  // Continue from the saved partial text instead of restarting the section.
  for (let continuation = 0; continuation < 3 && !completedStream; continuation += 1) {
    const prompt = continuation === 0
      ? (sectionText
        ? basePrompt + "\n\nTEXTE DÉJÀ PRODUIT POUR CETTE RUBRIQUE — À CONSERVER :\n" + resumeContext + "\n\nLe texte complet reste sauvegardé dans BERSA. L’extrait ci-dessus se termine à la dernière phrase disponible. Poursuis exactement à partir de celle-ci, sans répéter ni recommencer la rubrique."
        : basePrompt)
      : [
          "Tu poursuis une rubrique de document BERSA interrompue parce que la limite de sortie a été atteinte.",
          "SUJET : " + request.subject,
          "RUBRIQUE EN COURS : " + next.title,
          "Conserve intégralement le texte déjà produit. Ne le réécris pas, ne le résume pas et ne répète aucune phrase.",
          "Continue immédiatement à partir de la dernière phrase, dans le même style et avec la même terminologie. Termine la rubrique de façon complète.",
          "TEXTE DÉJÀ PRODUIT :",
          sectionText,
        ].join("\n\n");

    try {
      for await (const chunk of streamHostedBersaResponse(
        [{ role: "user", content: prompt }], options.signal, 0,
        { maxTokens: 3072, temperature: 0.35, research: false },
      )) {
        sectionText += chunk;
        chunkCount += 1;
        options.onChunk?.(sectionText);
        if (chunkCount % 8 === 0) {
          partialCheckpoint = mergeSectionDraft(partialCheckpoint, next.id, sectionText, false);
          options.onPartialCheckpoint?.(partialCheckpoint);
        }
      }
      completedStream = true;
    } catch (error) {
      partialCheckpoint = mergeSectionDraft(partialCheckpoint, next.id, sectionText.trim(), false);
      options.onPartialCheckpoint?.(partialCheckpoint);
      const wasOutputLimit = error instanceof Error && error.message.toLocaleLowerCase("fr").includes("limite de sortie");
      if (!wasOutputLimit || continuation === 2) throw error;
      sectionText = sectionText.trimEnd() + "\n\n";
    }
  }
  if (!sectionText.trim()) throw new Error(`La rubrique « ${next.title} » n'a produit aucun texte. Elle reste à rédiger.`);
  partialCheckpoint = mergeSectionDraft(partialCheckpoint, next.id, sectionText.trim(), false);
  options.onPartialCheckpoint?.(partialCheckpoint);
  const updated = mergeSectionDraft(partialCheckpoint, next.id, sectionText.trim(), true);
  const progress = getWritingProgress(updated);
  const nextCheckpoint = { ...updated, totalWords: progress.totalWords };
  return { checkpoint: nextCheckpoint, section: next, sectionText: sectionText.trim(),
    completedSections: progress.completedSections, totalSections: progress.totalSections, totalWords: progress.totalWords };
}

export async function draftRemainingHostedDocument(
  initialCheckpoint: DraftCheckpoint, request: WritingRequest,
  options: {
    signal?: AbortSignal; onSectionStart?: (section: PlanSection) => void;
    onChunk?: (section: PlanSection, fullSectionText: string) => void;
    onPartialCheckpoint?: (checkpoint: DraftCheckpoint) => void;
    onCheckpoint?: (checkpoint: DraftCheckpoint) => void;
  } = {},
): Promise<DraftCheckpoint> {
  let checkpoint = initialCheckpoint;
  while (true) {
    if (options.signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
    const next = getNextUnwrittenSection([...checkpoint.approvedPlan], [...checkpoint.completedSectionIds]);
    if (!next) return checkpoint;
    options.onSectionStart?.(next);
    const result = await draftNextHostedSection(checkpoint, request, {
      ...(options.signal ? { signal: options.signal } : {}),
      onChunk: (text) => options.onChunk?.(next, text),
      ...(options.onPartialCheckpoint ? { onPartialCheckpoint: options.onPartialCheckpoint } : {}),
    });
    if (!result) return checkpoint;
    checkpoint = result.checkpoint;
    options.onCheckpoint?.(checkpoint);
  }
}
