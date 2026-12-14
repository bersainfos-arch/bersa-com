import type { PlanSection } from "./plan";

export interface DraftCheckpoint {
  documentId: string;
  approvedPlan: readonly PlanSection[];
  completedSectionIds: readonly string[];
  activeSectionId: string | null;
  sectionDrafts: Readonly<Record<string, string>>;
  totalWords: number;
  targetWords: number;
  revision: number;
  updatedAt: string;
}

export function mergeSectionDraft(
  checkpoint: DraftCheckpoint,
  sectionId: string,
  fullSectionText: string,
  completed: boolean,
): DraftCheckpoint {
  const sectionDrafts = { ...checkpoint.sectionDrafts, [sectionId]: fullSectionText };
  const completedSectionIds = new Set(checkpoint.completedSectionIds);
  if (completed) completedSectionIds.add(sectionId);
  else completedSectionIds.delete(sectionId);

  return {
    ...checkpoint,
    sectionDrafts,
    completedSectionIds: [...completedSectionIds],
    activeSectionId: completed ? null : sectionId,
    revision: checkpoint.revision + 1,
    updatedAt: new Date().toISOString(),
  };
}

/** Reassembles content in approved plan order, never arrival order. */
export function assembleDocument(checkpoint: DraftCheckpoint): string {
  return [...checkpoint.approvedPlan]
    .sort((a, b) => a.order - b.order)
    .map((section) => checkpoint.sectionDrafts[section.id]?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}
