/**
 * Resource and identifier safeguards for the manually triggered BERSA-MICRO pilot.
 * Corpus size and evaluation quality are not capped by arbitrary score thresholds.
 */
/** Minimum real training coverage per dossier; a one-document smoke run cannot become a candidate. */
export const BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER = 1;
/** Only a non-empty independent partition is required; scores remain diagnostic, not admission gates. */
export const BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES = 1;
export const BERSA_MICRO_MINIMUM_TEST_EXAMPLES = 1;

/** Keep every admitted document, but require training examples only from dossiers that actually yield them. */
export function selectBersaMicroPilotDossiers(
  populatedDossierIds: readonly string[],
  examplesByDossier: Readonly<Record<string, number>>,
): string[] {
  return populatedDossierIds.filter((dossierId) =>
    Number.isSafeInteger(examplesByDossier[dossierId])
      && (examplesByDossier[dossierId] ?? 0) >= BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER,
  );
}

export function hasBersaMicroIndependentEvaluationCoverage(
  validationExamples: number,
  testExamples: number,
): boolean {
  return Number.isSafeInteger(validationExamples)
    && Number.isSafeInteger(testExamples)
    && validationExamples >= BERSA_MICRO_MINIMUM_VALIDATION_EXAMPLES
    && testExamples >= BERSA_MICRO_MINIMUM_TEST_EXAMPLES;
}

export interface BersaMicroPilotConfig {
  readonly corpusId: string;
  readonly versionId: string;
  readonly epochs: number;
  readonly maximumTokenizerArtifactBytes: number;
}

function boundedPositiveInteger(
  name: string,
  value: unknown,
  maximum: number,
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
  }
  return value;
}

function safeIdentifier(name: string, value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(value)) {
    throw new Error(`${name} must contain 3–80 safe letters, digits, dots, underscores or hyphens.`);
  }
  return value;
}

export function parseBersaMicroPilotConfig(input: {
  readonly corpusId: unknown;
  readonly versionId: unknown;
  readonly epochs: unknown;
  readonly maximumTokenizerArtifactBytes: unknown;
}): BersaMicroPilotConfig {
  return {
    corpusId: safeIdentifier("BERSA_TRAINING_CORPUS_ID", input.corpusId),
    versionId: safeIdentifier("BERSA_TRAINING_VERSION_ID", input.versionId),
    epochs: boundedPositiveInteger("BERSA_TRAINING_EPOCHS", input.epochs, 3),
    maximumTokenizerArtifactBytes: boundedPositiveInteger(
      "BERSA_TRAINING_MAX_TOKENIZER_BYTES", input.maximumTokenizerArtifactBytes, 16 * 1024 * 1024,
    ),
  };
}
