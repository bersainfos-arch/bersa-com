/**
 * BERSA AI — hosted document-writing workflow.
 *
 * Plan generation and sequential drafting use the same Cloudflare Workers AI
 * stream as the main chat. This avoids requiring WebGPU or downloading a model
 * onto the user's phone while preserving the approved-plan checkpoints.
 */
import { streamHostedBersaResponse } from "../browser-engine";
import type { BersaDocumentKind } from "./document-blueprints";
import { buildSectionDraftingInstructions } from "./drafting-instructions";
import {
  assembleDocument,
  mergeSectionDraft,
  type DraftCheckpoint,
} from "./checkpoint";
import {
  getNextUnwrittenSection,
  preserveApprovedPlan,
  validateApprovedPlan,
  type PlanSection,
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
  return [
    "Construis un plan détaillé et cohérent pour le document demandé.",
    `TYPE : ${request.kind}`,
    `SUJET EXACT : ${request.subject.trim()}`,
    `VOLUME CIBLE : ${Math.max(300, Math.floor(request.targetWords))} mots au total.`,
    "Réponds uniquement avec un objet JSON valide, sans Markdown ni commentaire.",
    'Format obligatoire : {"sections":[{"title":"Introduction générale","level":1},{"title":"Première rubrique","level":1},{"title":"Sous-rubrique","level":2}]}',
    "Le plan doit être proportionné au volume demandé, progressif, sans doublons et comporter une introduction et une conclusion adaptées au type de document.",
    "N'ajoute pas de contenu rédigé : uniquement les titres des rubriques et leur niveau.",
    ...(request.userRequirements ?? []).map((item) => `Exigence : ${item}`),
  ].join("\n");
}

/** Parses strict JSON first, then a conservative Markdown-heading fallback. */
export function parseGeneratedPlan(raw: string): PlanSection[] {
  const cleaned = raw.trim().replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\s*\`\`\`$/, "");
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

  const sections: PlanSection[] = candidates.flatMap((candidate, index) => {
    const title = typeof candidate === "string" ? candidate.trim()
      : typeof candidate.title === "string" ? candidate.title.trim() : "";
    if (!title) return [];
    const rawLevel = typeof candidate === "string" ? 1 : Number(candidate.level ?? 1);
    const level = Number.isInteger(rawLevel) ? Math.min(6, Math.max(1, rawLevel)) : 1;
    return [{ id: makeId(index, title), title, level, parentId: null, order: index }];
  });
  const validation = validateApprovedPlan(sections);
  if (!validation.valid) throw new Error(`Le plan généré est invalide : ${validation.errors.join(" ")}`);
  if (validation.sections.length < 2) throw new Error("Le plan généré est trop court. Demandez une nouvelle génération.");
  return validation.sections;
}

export async function generateHostedPlan(
  request: WritingRequest,
  signal?: AbortSignal,
): Promise<PlanSection[]> {
  if (!request.subject.trim()) throw new Error("Indiquez le sujet du document.");
  const chunks: string[] = [];
  for await (const chunk of streamHostedBersaResponse(
    [{ role: "user", content: buildPlanGenerationPrompt(request) }],
    signal,
  )) chunks.push(chunk);
  return parseGeneratedPlan(chunks.join(""));
}

export function createDraftCheckpoint(
  documentId: string,
  approvedPlan: PlanSection[],
  targetWords: number,
): DraftCheckpoint {
  const validation = validateApprovedPlan(approvedPlan);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  return {
    documentId,
    approvedPlan: preserveApprovedPlan(validation.sections),
    completedSectionIds: [],
    activeSectionId: null,
    sectionDrafts: {},
    totalWords: 0,
    targetWords: Math.max(0, Math.floor(targetWords)),
    revision: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function getWritingProgress(checkpoint: DraftCheckpoint) {
  const totalSections = checkpoint.approvedPlan.length;
  const completedSections = checkpoint.completedSectionIds.length;
  const text = assembleDocument(checkpoint);
  return {
    totalSections,
    completedSections,
    remainingSections: Math.max(0, totalSections - completedSections),
    totalWords: countWords(text),
    targetWords: checkpoint.targetWords,
    completion: totalSections ? Math.round((completedSections / totalSections) * 100) : 0,
    text,
  };
}

export async function draftNextHostedSection(
  checkpoint: DraftCheckpoint,
  request: WritingRequest,
  options: {
    signal?: AbortSignal;
    onChunk?: (fullSectionText: string) => void;
    onPartialCheckpoint?: (checkpoint: DraftCheckpoint) => void;
  } = {},
): Promise<WritingProgress | null> {
  const next = getNextUnwrittenSection(
    [...checkpoint.approvedPlan],
    [...checkpoint.completedSectionIds],
  );
  if (!next) return null;
  if (options.signal?.aborted) throw new DOMException("Génération annulée", "AbortError");

  const before = getWritingProgress(checkpoint);
  const basePrompt = buildSectionDraftingInstructions({
    kind: request.kind,
    subject: request.subject,
    approvedPlan: checkpoint.approvedPlan,
    currentSection: next,
    requestedTotalWords: checkpoint.targetWords,
    wordsAlreadyWritten: before.totalWords,
    userRequirements: request.userRequirements ?? [],
    sourceNotes: request.sourceNotes ?? [],
  });
  const existingDraft = checkpoint.sectionDrafts[next.id]?.trim() ?? "";
  const prompt = existingDraft
    ? `${basePrompt}\n\nTEXTE DÉJÀ PRODUIT POUR CETTE RUBRIQUE — À CONSERVER :\n${existingDraft}\n\nPoursuis exactement à partir de la dernière phrase. Ne répète pas le texte déjà produit et ne recommence pas la rubrique.`
    : basePrompt;

  let sectionText = existingDraft ? `${existingDraft}\n\n` : "";
  let partialCheckpoint = checkpoint;
  let chunkCount = 0;
  for await (const chunk of streamHostedBersaResponse(
    [{ role: "user", content: prompt }],
    options.signal,
  )) {
    sectionText += chunk;
    chunkCount += 1;
    options.onChunk?.(sectionText);
    if (chunkCount % 8 === 0) {
      partialCheckpoint = mergeSectionDraft(partialCheckpoint, next.id, sectionText, false);
      options.onPartialCheckpoint?.(partialCheckpoint);
    }
  }
  if (!sectionText.trim()) throw new Error(`La rubrique « ${next.title} » n'a produit aucun texte. Elle reste à rédiger.`);

  partialCheckpoint = mergeSectionDraft(partialCheckpoint, next.id, sectionText.trim(), false);
  options.onPartialCheckpoint?.(partialCheckpoint);
  const updated = mergeSectionDraft(partialCheckpoint, next.id, sectionText.trim(), true);
  const progress = getWritingProgress(updated);
  const nextCheckpoint = { ...updated, totalWords: progress.totalWords };
  return {
    checkpoint: nextCheckpoint,
    section: next,
    sectionText: sectionText.trim(),
    completedSections: progress.completedSections,
    totalSections: progress.totalSections,
    totalWords: progress.totalWords,
  };
}

/** Sequential hosted drafting guarantees approved-plan order and persists each section. */
export async function draftRemainingHostedDocument(
  initialCheckpoint: DraftCheckpoint,
  request: WritingRequest,
  options: {
    signal?: AbortSignal;
    onSectionStart?: (section: PlanSection) => void;
    onChunk?: (section: PlanSection, fullSectionText: string) => void;
    onPartialCheckpoint?: (checkpoint: DraftCheckpoint) => void;
    onCheckpoint?: (checkpoint: DraftCheckpoint) => void;
  } = {},
): Promise<DraftCheckpoint> {
  let checkpoint = initialCheckpoint;
  while (true) {
    if (options.signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
    const next = getNextUnwrittenSection(
      [...checkpoint.approvedPlan],
      [...checkpoint.completedSectionIds],
    );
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
