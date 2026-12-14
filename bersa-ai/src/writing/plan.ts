export interface PlanSection {
  id: string;
  title: string;
  level: number;
  parentId: string | null;
  order: number;
}

export interface PlanValidation {
  valid: boolean;
  sections: PlanSection[];
  errors: string[];
  warnings: string[];
}

const normalizeTitle = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("fr").replace(/[\s\p{P}\p{S}]+/gu, " ").trim();

/**
 * Validates a user-approved outline without silently rewriting its titles.
 * The caller must persist the validated result as the immutable source of truth.
 */
export function validateApprovedPlan(input: PlanSection[]): PlanValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const titles = new Set<string>();
  const sorted = [...input].sort((a, b) => a.order - b.order);

  if (!sorted.length) errors.push("Le plan validé ne contient aucune rubrique.");

  for (const [index, section] of sorted.entries()) {
    const label = section.title.trim();
    if (!section.id.trim()) errors.push(`La rubrique ${index + 1} ne possède pas d'identifiant.`);
    if (ids.has(section.id)) errors.push(`Identifiant de rubrique dupliqué : ${section.id}.`);
    ids.add(section.id);
    if (!label) errors.push(`La rubrique ${index + 1} possède un titre vide.`);
    if (!Number.isInteger(section.level) || section.level < 1 || section.level > 6) {
      errors.push(`Niveau hiérarchique invalide pour « ${label || section.id} ».`);
    }
    if (!Number.isFinite(section.order)) errors.push(`Ordre invalide pour « ${label || section.id} ».`);
    const normalized = normalizeTitle(label);
    if (normalized && titles.has(normalized)) warnings.push(`Titre répété : « ${label} ».`);
    if (normalized) titles.add(normalized);

    if (section.parentId && !ids.has(section.parentId)) {
      const parentExists = sorted.some((candidate) => candidate.id === section.parentId);
      if (!parentExists) errors.push(`Parent introuvable pour « ${label} ».`);
      else if (sorted.findIndex((candidate) => candidate.id === section.parentId) >= index) {
        errors.push(`Le parent de « ${label} » doit précéder cette rubrique.`);
      }
    }
  }

  return { valid: errors.length === 0, sections: sorted, errors, warnings };
}

export function getNextUnwrittenSection(
  plan: PlanSection[],
  completedSectionIds: string[],
): PlanSection | null {
  const completed = new Set(completedSectionIds);
  return [...plan].sort((a, b) => a.order - b.order).find((section) => !completed.has(section.id)) ?? null;
}

export function preserveApprovedPlan(plan: PlanSection[]): readonly PlanSection[] {
  return Object.freeze(plan.map((section) => Object.freeze({ ...section })));
}
