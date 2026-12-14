export interface QualitySignals {
  followsApprovedPlan: boolean;
  hasIntroduction: boolean;
  hasConclusion: boolean;
  sectionsComplete: boolean;
  coherentTransitions: boolean;
  terminologyConsistent: boolean;
  citationsVerified: boolean;
  noInventedReferences: boolean;
  wordTargetMet: boolean;
  noObviousDuplicateSections: boolean;
}

export interface QualityAssessment {
  score: number;
  maximum: number;
  percentage: number;
  passed: boolean;
  failedChecks: (keyof QualitySignals)[];
}

const WEIGHTS: Record<keyof QualitySignals, number> = {
  followsApprovedPlan: 18,
  hasIntroduction: 8,
  hasConclusion: 8,
  sectionsComplete: 14,
  coherentTransitions: 10,
  terminologyConsistent: 8,
  citationsVerified: 12,
  noInventedReferences: 12,
  wordTargetMet: 5,
  noObviousDuplicateSections: 5,
};

/** Deterministic checklist score; it is not a claim of scientific truth. */
export function assessDocumentQuality(signals: QualitySignals): QualityAssessment {
  const failedChecks = (Object.keys(WEIGHTS) as (keyof QualitySignals)[])
    .filter((key) => !signals[key]);
  const maximum = Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  const score = maximum - failedChecks.reduce((sum, key) => sum + WEIGHTS[key], 0);
  const percentage = Math.round((score / maximum) * 100);
  return {
    score,
    maximum,
    percentage,
    passed: percentage >= 90 && failedChecks.length === 0,
    failedChecks,
  };
}
