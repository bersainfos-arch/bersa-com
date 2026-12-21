import type { BersaModelQualityPolicy } from "./model-quality-gate";

const QUALITY_POLICY_KEYS = [
  "BERSA_QUALITY_MIN_VALIDATION_EXAMPLES",
  "BERSA_QUALITY_MIN_GROUP_VALIDATION_EXAMPLES",
  "BERSA_QUALITY_MAX_VALIDATION_LOSS",
  "BERSA_QUALITY_MAX_VALIDATION_PERPLEXITY",
  "BERSA_QUALITY_MAX_GROUP_LOSS",
  "BERSA_QUALITY_MAX_GROUP_PERPLEXITY",
  "BERSA_QUALITY_REQUIRED_LANGUAGES",
  "BERSA_QUALITY_REQUIRED_DOSSIERS",
] as const;

function positiveNumber(value: string, name: string, integer = false): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || (integer && !Number.isSafeInteger(parsed))) {
    throw new Error(name + " must be a finite positive " + (integer ? "integer" : "number") + ".");
  }
  return parsed;
}

function identifiers(value: string, name: string): string[] {
  const entries = value.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (!entries.length || new Set(entries).size !== entries.length) {
    throw new Error(name + " must contain unique comma-separated identifiers.");
  }
  return entries;
}

/**
 * No quality thresholds are invented by the runtime. A promotion policy is
 * absent unless every research-team threshold and coverage list is supplied.
 */
export function parseBersaModelQualityPolicy(
  environment: Readonly<Record<string, string | undefined>>,
): BersaModelQualityPolicy | null {
  const values = QUALITY_POLICY_KEYS.map((key) => environment[key]?.trim() ?? "");
  if (values.every((value) => !value)) return null;
  const missing = QUALITY_POLICY_KEYS.filter((key) => !environment[key]?.trim());
  if (missing.length) {
    throw new Error("Incomplete BERSA model-quality policy; missing: " + missing.join(", ") + ".");
  }
  return {
    minimumValidationExamples: positiveNumber(values[0]!, QUALITY_POLICY_KEYS[0], true),
    minimumGroupValidationExamples: positiveNumber(values[1]!, QUALITY_POLICY_KEYS[1], true),
    maximumValidationLoss: positiveNumber(values[2]!, QUALITY_POLICY_KEYS[2]),
    maximumValidationPerplexity: positiveNumber(values[3]!, QUALITY_POLICY_KEYS[3]),
    maximumGroupLoss: positiveNumber(values[4]!, QUALITY_POLICY_KEYS[4]),
    maximumGroupPerplexity: positiveNumber(values[5]!, QUALITY_POLICY_KEYS[5]),
    requiredLanguages: identifiers(values[6]!, QUALITY_POLICY_KEYS[6]),
    requiredDossiers: identifiers(values[7]!, QUALITY_POLICY_KEYS[7]),
  };
}
