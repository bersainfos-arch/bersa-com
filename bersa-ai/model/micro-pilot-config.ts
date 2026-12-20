/**
 * Strict resource and identifier bounds for the manually triggered BERSA-MICRO pilot.
 * These limits protect the temporary CPU runner from unbounded dispatch inputs.
 */
/** A one-document pilot is a smoke-training run, not a full-quality corpus target. */
export const BERSA_MICRO_MINIMUM_TRAINING_EXAMPLES_PER_DOSSIER = 1;

export interface BersaMicroPilotConfig {
  readonly corpusId: string;
  readonly versionId: string;
  readonly epochs: number;
  readonly maximumTrainingExamplesPerEpoch: number;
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
  readonly maximumTrainingExamplesPerEpoch: unknown;
  readonly maximumTokenizerArtifactBytes: unknown;
}): BersaMicroPilotConfig {
  return {
    corpusId: safeIdentifier("BERSA_TRAINING_CORPUS_ID", input.corpusId),
    versionId: safeIdentifier("BERSA_TRAINING_VERSION_ID", input.versionId),
    epochs: boundedPositiveInteger("BERSA_TRAINING_EPOCHS", input.epochs, 3),
    maximumTrainingExamplesPerEpoch: boundedPositiveInteger(
      "BERSA_TRAINING_MAX_EXAMPLES", input.maximumTrainingExamplesPerEpoch, 512,
    ),
    maximumTokenizerArtifactBytes: boundedPositiveInteger(
      "BERSA_TRAINING_MAX_TOKENIZER_BYTES", input.maximumTokenizerArtifactBytes, 16 * 1024 * 1024,
    ),
  };
}
