import type { Editor } from "@tiptap/react";
import type { PageGeometry, PaginationPlan } from "./writer-pagination";
import { buildPaginationPlan, validatePaginationPlan } from "./writer-pagination";
import { measureEditorPaginationFragments, type DomPaginationMeasurement } from "./writer-dom-pagination";

export type EditorPaginationSnapshot = {
  measurement: DomPaginationMeasurement;
  plan: PaginationPlan | null;
  validation: { valid: boolean; errors: string[] };
  safeForExperimentalPreview: boolean;
};

/**
 * Assemble la mesure DOM et le plan pur en un diagnostic unique.
 * Le résultat n'autorise jamais le rendu si une position est inconnue,
 * si la couverture est incohérente ou si un bloc dépasse la surface utile.
 */
export function createEditorPaginationSnapshot(
  editor: Editor,
  geometry: PageGeometry,
): EditorPaginationSnapshot {
  const measurement = measureEditorPaginationFragments(editor, geometry);
  if (measurement.unmappedElements > 0 || !measurement.textCoverage || measurement.fragments.length === 0) {
    return {
      measurement,
      plan: null,
      validation: { valid: false, errors: ["measurement-incomplete"] },
      safeForExperimentalPreview: false,
    };
  }

  const plan = buildPaginationPlan(measurement.fragments, { geometry });
  const validation = validatePaginationPlan(measurement.fragments, plan);
  const safeForExperimentalPreview =
    validation.valid &&
    measurement.warnings.length === 0 &&
    plan.pages.every(page => !page.overflow);

  return { measurement, plan, validation, safeForExperimentalPreview };
}
