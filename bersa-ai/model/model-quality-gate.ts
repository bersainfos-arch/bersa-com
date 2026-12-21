/**
 * Deterministic quality gate for held-out BERSA model evaluations.
 * Thresholds are supplied by the research team; this module invents no
 * universal quality score and never treats missing groups as passing.
 */
import type { BersaEpochMetrics, BersaEvaluation, BersaGroupedEvaluation } from "./trainer";
import type { BersaModelValidationReport } from "./model-version-registry";

export interface BersaModelQualityPolicy {
  readonly minimumValidationExamples: number;
  /** Minimum held-out examples required independently for every promoted group. */
  readonly minimumGroupValidationExamples?: number;
  readonly maximumValidationLoss: number;
  readonly maximumValidationPerplexity: number;
  readonly maximumGroupLoss: number;
  readonly maximumGroupPerplexity: number;
  readonly requiredLanguages: readonly string[];
  readonly requiredDossiers: readonly string[];
}

export interface BersaModelQualityAssessment {
  readonly report: BersaModelValidationReport;
  readonly failures: readonly string[];
  readonly passed: boolean;
}

function requirePositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function requireFinitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a finite positive number.`);
  }
}

function validateGroups(
  groups: readonly BersaGroupedEvaluation[],
  label: string,
): void {
  const ids = new Set<string>();
  for (const group of groups) {
    if (!group.groupId || ids.has(group.groupId)
      || !Number.isSafeInteger(group.examplesEvaluated) || group.examplesEvaluated <= 0
      || !Number.isSafeInteger(group.tokenCount) || group.tokenCount <= 0
      || !Number.isFinite(group.loss) || group.loss < 0
      || !Number.isFinite(group.perplexity) || group.perplexity < 1) {
      throw new Error(`Invalid or duplicate ${label} evaluation group.`);
    }
    ids.add(group.groupId);
  }
}

function validatePolicyGroups(ids: readonly string[], label: string): void {
  if (ids.some((id) => typeof id !== "string" || !id.trim())
    || new Set(ids).size !== ids.length) {
    throw new Error(`Quality policy contains an empty or duplicate required ${label}.`);
  }
}

function validateGroupTotals(
  groups: readonly BersaGroupedEvaluation[],
  overall: BersaEvaluation,
  label: string,
  requiredGroups: readonly string[],
): void {
  // Missing required groups are reported as a failed promotion decision below.
  // When every required group is present, the grouped totals must reconcile
  // exactly with the held-out overall evaluation.
  const available = new Set(groups.map((group) => group.groupId));
  if (requiredGroups.some((id) => !available.has(id))) return;
  const examples = groups.reduce((sum, metric) => sum + metric.examplesEvaluated, 0);
  const tokens = groups.reduce((sum, metric) => sum + metric.tokenCount, 0);
  if (examples !== overall.examplesEvaluated || tokens !== overall.tokenCount) {
    throw new Error(`The ${label} evaluation groups do not cover the same held-out validation set as the overall metrics.`);
  }
}

/** Assess one candidate against an explicit, reproducible acceptance policy. */
export function assessBersaModelQuality(input: {
  readonly overall: BersaEvaluation;
  readonly languageMetrics: readonly BersaGroupedEvaluation[];
  readonly dossierMetrics: readonly BersaGroupedEvaluation[];
  readonly policy: BersaModelQualityPolicy;
  readonly evaluatedAt?: string;
}): BersaModelQualityAssessment {
  const { overall, languageMetrics, dossierMetrics, policy } = input;
  requirePositiveInteger(policy.minimumValidationExamples, "Minimum validation examples");
  const minimumGroupExamples = policy.minimumGroupValidationExamples ?? 1;
  requirePositiveInteger(minimumGroupExamples, "Minimum group validation examples");
  for (const [value, label] of [
    [policy.maximumValidationLoss, "Maximum validation loss"],
    [policy.maximumValidationPerplexity, "Maximum validation perplexity"],
    [policy.maximumGroupLoss, "Maximum group loss"],
    [policy.maximumGroupPerplexity, "Maximum group perplexity"],
  ] as const) requireFinitePositive(value, label);
  if (policy.requiredLanguages.length === 0 || policy.requiredDossiers.length === 0) {
    throw new Error("Quality policy must declare required languages and dossiers.");
  }
  validatePolicyGroups(policy.requiredLanguages, "languages");
  validatePolicyGroups(policy.requiredDossiers, "dossiers");
  validateGroups(languageMetrics, "language");
  validateGroups(dossierMetrics, "dossier");
  if (!Number.isSafeInteger(overall.examplesEvaluated) || overall.examplesEvaluated < 0
    || !Number.isSafeInteger(overall.tokenCount) || overall.tokenCount < 0
    || !Number.isFinite(overall.loss) || overall.loss < 0
    || !Number.isFinite(overall.perplexity) || overall.perplexity < 1) {
    throw new Error("Overall validation metrics are invalid.");
  }

  validateGroupTotals(languageMetrics, overall, "Language", policy.requiredLanguages);
  validateGroupTotals(dossierMetrics, overall, "Dossier", policy.requiredDossiers);

  const failures: string[] = [];
  if (overall.examplesEvaluated < policy.minimumValidationExamples) {
    failures.push("Insufficient held-out validation examples.");
  }
  if (overall.examplesEvaluated === 0 || overall.tokenCount === 0) {
    failures.push("No usable held-out validation tokens were evaluated.");
  }
  if (overall.loss > policy.maximumValidationLoss) failures.push("Overall validation loss exceeds policy.");
  if (overall.perplexity > policy.maximumValidationPerplexity) {
    failures.push("Overall validation perplexity exceeds policy.");
  }

  const languageById = new Map(languageMetrics.map((metric) => [metric.groupId, metric]));
  const dossierById = new Map(dossierMetrics.map((metric) => [metric.groupId, metric]));
  for (const language of policy.requiredLanguages) {
    const metric = languageById.get(language);
    if (!metric) {
      failures.push(`Missing required language evaluation: ${language}.`);
    } else if (metric.examplesEvaluated < minimumGroupExamples) {
      failures.push(`Insufficient validation examples for language: ${language}.`);
    } else if (metric.loss > policy.maximumGroupLoss || metric.perplexity > policy.maximumGroupPerplexity) {
      failures.push(`Language quality threshold failed: ${language}.`);
    }
  }
  for (const dossier of policy.requiredDossiers) {
    const metric = dossierById.get(dossier);
    if (!metric) {
      failures.push(`Missing required dossier evaluation: ${dossier}.`);
    } else if (metric.examplesEvaluated < minimumGroupExamples) {
      failures.push(`Insufficient validation examples for dossier: ${dossier}.`);
    } else if (metric.loss > policy.maximumGroupLoss || metric.perplexity > policy.maximumGroupPerplexity) {
      failures.push(`Dossier quality threshold failed: ${dossier}.`);
    }
  }

  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(evaluatedAt))) throw new Error("Evaluation timestamp must be valid.");
  const passed = failures.length === 0;
  return {
    passed,
    failures,
    report: {
      passed,
      promotionEligible: passed,
      evaluatedAt,
      validationExamples: overall.examplesEvaluated,
      validationLoss: overall.loss,
      validationPerplexity: overall.perplexity,
      languageCoverage: languageMetrics.map((metric) => metric.groupId).sort(),
      dossierCoverage: dossierMetrics.map((metric) => metric.groupId).sort(),
      notes: passed ? "All configured BERSA quality gates passed." : failures.join(" "),
    },
  };
}


/**
 * Apply the same promotion policy directly to a completed durable streaming
 * epoch. The epoch must carry both language and dossier held-out metrics from
 * the same validation pass; absent or inconsistent coverage cannot pass.
 */
export function assessBersaStreamingEpochQuality(
  metrics: BersaEpochMetrics,
  policy: BersaModelQualityPolicy,
  evaluatedAt?: string,
): BersaModelQualityAssessment {
  const languageMetrics = metrics.validationByLanguage;
  const dossierMetrics = metrics.validationByDossier;
  if (!languageMetrics || !dossierMetrics) {
    throw new Error("Streaming epoch is missing grouped held-out validation metrics.");
  }
  const examples = languageMetrics.reduce((sum, group) => sum + group.examplesEvaluated, 0);
  const tokens = languageMetrics.reduce((sum, group) => sum + group.tokenCount, 0);
  const dossierExamples = dossierMetrics.reduce((sum, group) => sum + group.examplesEvaluated, 0);
  const dossierTokens = dossierMetrics.reduce((sum, group) => sum + group.tokenCount, 0);
  if (examples !== dossierExamples || tokens !== dossierTokens) {
    throw new Error("Streaming epoch language and dossier validation totals do not match.");
  }
  const loss = tokens
    ? languageMetrics.reduce((sum, group) => sum + group.loss * group.tokenCount, 0) / tokens
    : 0;
  const perplexity = tokens ? Math.exp(Math.min(loss, 80)) : 1;
  if (metrics.validationLoss !== null
    && Math.abs(metrics.validationLoss - loss) > Math.max(1e-9, Math.abs(loss) * 1e-8)) {
    throw new Error("Streaming epoch overall validation loss does not match its grouped metrics.");
  }
  if (metrics.validationPerplexity !== null
    && Math.abs(metrics.validationPerplexity - perplexity) > Math.max(1e-9, Math.abs(perplexity) * 1e-8)) {
    throw new Error("Streaming epoch overall validation perplexity does not match its grouped metrics.");
  }
  const overall: BersaEvaluation = {
    loss,
    perplexity,
    examplesEvaluated: examples,
    tokenCount: tokens,
  };
  return assessBersaModelQuality({
    overall,
    languageMetrics,
    dossierMetrics,
    policy,
    ...(evaluatedAt ? { evaluatedAt } : {}),
  });
}
