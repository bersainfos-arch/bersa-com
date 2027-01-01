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

/** Détecte les feuilles structurelles dont la géométrie documentaire diffère.
 * Le plan expérimental ne sait recevoir qu'une géométrie unique : accepter ces
 * documents reviendrait à paginer des sections différentes avec le même papier.
 */
function stableGeometryValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableGeometryValue).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableGeometryValue(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function hasMixedWriterPageGeometry(root: HTMLElement): boolean {
  const pages = Array.from(root.querySelectorAll<HTMLElement>(":scope > section.writer-page-node[data-writer-page]"));
  if (pages.length < 2) return false;

  const geometryKeys = [
    "format", "orientation", "pageWidthPx", "pageHeightPx", "pageInsets",
    "margin", "columns", "columnEqualWidth", "columnDefinitions", "columnGap",
  ] as const;
  const signatures = pages.map(page => {
    const raw = page.getAttribute("data-page-settings");
    if (!raw) return "missing-page-settings";
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "invalid-page-settings";
      const settings = parsed as Record<string, unknown>;
      return JSON.stringify(geometryKeys.map(key => [key, stableGeometryValue(settings[key] ?? null)]));
    } catch {
      return "invalid-page-settings";
    }
  });
  // Sans réglages propres, une feuille hérite de la géométrie globale :
  // elle ne peut être déclarée compatible avec une autre feuille sans preuve.
  return signatures.some(signature => signature !== signatures[0]);
}

export function createEditorPaginationSnapshot(
  editor: Editor,
  geometry: PageGeometry,
): EditorPaginationSnapshot {
  if (hasMixedWriterPageGeometry(editor.view.dom)) {
    // Refuser avant toute mesure DOM : la mesure elle-même utilise la géométrie
    // unique fournie et ne doit jamais s'exécuter sur des sections hétérogènes.
    return {
      measurement: {
        fragments: [],
        measuredHeight: 0,
        unmappedElements: 0,
        textCoverage: false,
        warnings: ["mixed-page-geometry-requires-per-page-layout"],
      },
      plan: null,
      validation: { valid: false, errors: ["mixed-page-geometry-requires-per-page-layout"] },
      safeForExperimentalPreview: false,
    };
  }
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
