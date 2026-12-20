/**
 * Produces a privacy-preserving, aggregate-only training report for a BERSA
 * candidate. It records measured held-out metrics but never declares quality
 * passed; independent review remains mandatory before promotion. Its 16-hex
 * corpusFingerprint is the manifest generation ID, not a payload SHA-256.
 */
import type { BersaStreamingStoredCorpusTrainingResult } from "./stored-corpus-training";

export interface BersaCandidateTrainingReport {
  readonly format: "BERSA-CANDIDATE-TRAINING-REPORT";
  readonly schemaVersion: 1;
  readonly evaluationStatus: "requires-independent-review";
  readonly createdAt: string;
  readonly modelName: string;
  readonly parameterCount: number;
  readonly vocabularySize: number;
  readonly corpusFingerprint: string;
  readonly completedEpochs: number;
  readonly finalValidation: {
    readonly loss: number;
    readonly perplexity: number;
    readonly languages: readonly { readonly id: string; readonly examples: number; readonly loss: number; readonly perplexity: number }[];
    readonly dossiers: readonly { readonly id: string; readonly examples: number; readonly loss: number; readonly perplexity: number }[];
  };
  readonly heldOutTest: {
    readonly loss: number;
    readonly perplexity: number;
    readonly examples: number;
    readonly tokens: number;
  };
}

function requireFinitePositive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`BERSA candidate report requires positive finite ${label}.`);
  return value;
}

export function createBersaCandidateTrainingReport(
  result: BersaStreamingStoredCorpusTrainingResult,
  modelName: string,
  createdAt = new Date().toISOString(),
): BersaCandidateTrainingReport {
  if (!Number.isFinite(Date.parse(createdAt)) || !modelName.trim()) {
    throw new Error("BERSA candidate report requires a valid timestamp and model name.");
  }
  if (!/^[a-f0-9]{16}$/.test(result.corpusFingerprint)) {
    throw new Error("BERSA candidate report requires a valid admitted corpus generation fingerprint.");
  }
  if (!Number.isSafeInteger(result.parameterCount) || result.parameterCount <= 0
    || !Number.isSafeInteger(result.tokenizerVocabularySize) || result.tokenizerVocabularySize <= 0) {
    throw new Error("BERSA candidate report contains invalid model dimensions.");
  }
  const finalEpoch = result.history[result.history.length - 1];
  if (!finalEpoch || !Number.isSafeInteger(finalEpoch.epoch) || finalEpoch.epoch <= 0
    || finalEpoch.validationLoss === null || finalEpoch.validationPerplexity === null
    || !Number.isFinite(finalEpoch.validationLoss) || finalEpoch.validationLoss < 0
    || !Number.isFinite(finalEpoch.validationPerplexity) || finalEpoch.validationPerplexity < 1) {
    throw new Error("BERSA candidate report requires completed validation metrics.");
  }
  const projectGroups = (
    groups: typeof finalEpoch.validationByLanguage,
    label: string,
  ) => {
    if (!groups?.length) throw new Error(`BERSA candidate report requires held-out ${label} coverage.`);
    return groups.map((group) => ({
      id: group.groupId,
      examples: requireFinitePositive(group.examplesEvaluated, `${label} examples`),
      loss: Number.isFinite(group.loss) && group.loss >= 0 ? group.loss : (() => { throw new Error("Invalid subgroup loss."); })(),
      perplexity: requireFinitePositive(group.perplexity, `${label} perplexity`),
    }));
  };
  const test = result.testEvaluation;
  if (!Number.isSafeInteger(test.examples) || test.examples <= 0
    || !Number.isSafeInteger(test.tokens) || test.tokens <= 0
    || !Number.isFinite(test.loss) || test.loss < 0
    || test.perplexity === null || !Number.isFinite(test.perplexity) || test.perplexity < 1) {
    throw new Error("BERSA candidate report requires non-empty, finite held-out test metrics.");
  }
  return {
    format: "BERSA-CANDIDATE-TRAINING-REPORT",
    schemaVersion: 1,
    evaluationStatus: "requires-independent-review",
    createdAt,
    modelName,
    parameterCount: result.parameterCount,
    vocabularySize: result.tokenizerVocabularySize,
    corpusFingerprint: result.corpusFingerprint,
    completedEpochs: finalEpoch.epoch,
    finalValidation: {
      loss: finalEpoch.validationLoss,
      perplexity: finalEpoch.validationPerplexity,
      languages: projectGroups(finalEpoch.validationByLanguage, "language"),
      dossiers: projectGroups(finalEpoch.validationByDossier, "dossier"),
    },
    heldOutTest: {
      loss: test.loss,
      perplexity: test.perplexity,
      examples: test.examples,
      tokens: test.tokens,
    },
  };
}
