/**
 * Counts generated next-token examples, not source documents or metadata rows.
 * The streaming counter retains only ten dossier counters in memory.
 */
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import type { BersaTrainingExample } from "./dataset";

// No corpus quota: a single real example is enough to start a pilot.
export const BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER = 1;
export const BERSA_MIN_TOTAL_TRAINING_EXAMPLES =
  BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER * BERSA_TRAINING_DOSSIERS.length;

export interface BersaTrainingExampleCoverage {
  readonly total: number;
  readonly byDossier: Readonly<Record<string, number>>;
}

export function assertBersaTrainingExampleCoverage(
  coverage: BersaTrainingExampleCoverage,
  minimumPerDossier = BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
  requiredDossierIds: readonly string[] = BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
): BersaTrainingExampleCoverage {
  if (!Number.isSafeInteger(minimumPerDossier) || minimumPerDossier < 1
    || !Array.isArray(requiredDossierIds) || requiredDossierIds.length === 0
    || requiredDossierIds.some((id) => !BERSA_TRAINING_DOSSIERS.some((dossier) => dossier.id === id))
    || new Set(requiredDossierIds).size !== requiredDossierIds.length) {
    throw new Error("Invalid BERSA generated-example coverage configuration.");
  }
  const requiredTotal = minimumPerDossier * requiredDossierIds.length;
  const shortages = requiredDossierIds
    .map((id) => ({ id, count: coverage.byDossier[id] ?? 0 }))
    .filter((item) => item.count < minimumPerDossier)
    .map((item) => `${item.id}: ${minimumPerDossier - item.count} exemple(s) manquant(s)`);
  if (coverage.total < requiredTotal || shortages.length) {
    throw new Error(`BERSA training blocked: ${coverage.total}/${requiredTotal} generated next-token examples; ${shortages.join("; ")}`);
  }
  return coverage;
}

export function assertBersaGeneratedExampleCoverage(
  splits: readonly (readonly BersaTrainingExample[])[],
  minimumPerDossier = BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
  requiredDossierIds: readonly string[] = BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
): BersaTrainingExampleCoverage {
  const byDossier: Record<string, number> = Object.fromEntries(BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, 0]));
  let total = 0;
  for (const split of splits) for (const example of split) {
    const dossierId = example.dossierId ?? "general";
    if (!Object.prototype.hasOwnProperty.call(byDossier, dossierId)) {
      throw new Error(`BERSA training blocked: generated example has unknown dossier ${dossierId}.`);
    }
    byDossier[dossierId] = (byDossier[dossierId] ?? 0) + 1;
    total += 1;
  }
  return assertBersaTrainingExampleCoverage({ total, byDossier }, minimumPerDossier, requiredDossierIds);
}

export async function countBersaGeneratedAsyncExamples(
  streams: readonly (() => AsyncIterable<BersaTrainingExample>)[],
): Promise<BersaTrainingExampleCoverage> {
  const byDossier: Record<string, number> = Object.fromEntries(BERSA_TRAINING_DOSSIERS.map((dossier) => [dossier.id, 0]));
  let total = 0;
  for (const createStream of streams) {
    for await (const example of createStream()) {
      const dossierId = example.dossierId ?? "general";
      if (!Object.prototype.hasOwnProperty.call(byDossier, dossierId)) {
        throw new Error(`BERSA training blocked: generated example has unknown dossier ${dossierId}.`);
      }
      byDossier[dossierId] = (byDossier[dossierId] ?? 0) + 1;
      total += 1;
    }
  }
  return { total, byDossier };
}

export async function assertBersaGeneratedAsyncExampleCoverage(
  streams: readonly (() => AsyncIterable<BersaTrainingExample>)[],
  minimumPerDossier = BERSA_MIN_TRAINING_EXAMPLES_PER_DOSSIER,
  requiredDossierIds: readonly string[] = BERSA_TRAINING_DOSSIERS.map((dossier) => dossier.id),
): Promise<BersaTrainingExampleCoverage> {
  return assertBersaTrainingExampleCoverage(
    await countBersaGeneratedAsyncExamples(streams), minimumPerDossier, requiredDossierIds,
  );
}


/** Enforces a minimum number of truly held-out next-token examples in both evaluation splits. */
export function assertBersaHeldOutExampleCoverage(
  validationExamples: number,
  testExamples: number,
  minimumValidationExamples = 100,
  minimumTestExamples = 100,
): { readonly validationExamples: number; readonly testExamples: number } {
  for (const [label, value] of [
    ["validationExamples", validationExamples],
    ["testExamples", testExamples],
    ["minimumValidationExamples", minimumValidationExamples],
    ["minimumTestExamples", minimumTestExamples],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error("BERSA held-out " + label + " must be a positive safe integer.");
    }
  }
  if (validationExamples < minimumValidationExamples || testExamples < minimumTestExamples) {
    throw new Error(
      "BERSA training blocked: held-out evaluation coverage is insufficient; validation "
      + validationExamples + "/" + minimumValidationExamples + ", test "
      + testExamples + "/" + minimumTestExamples + " next-token examples.",
    );
  }
  return { validationExamples, testExamples };
}
