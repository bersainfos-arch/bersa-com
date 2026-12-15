/**
 * Conservative routing for multi-stage reasoning.
 * Simple conversational requests stay on the single-pass streaming path.
 */
const DEEP_REASONING_PATTERNS = [
  /\b(analyse approfondie|analyse critique|étude comparative|comparaison détaillée)\b/i,
  /\b(conçois|concevoir|élabore|élaborer|construis|construire|stratégie complète|plan détaillé)\b/i,
  /\b(avantages et inconvénients|causes et conséquences|enjeux et perspectives)\b/i,
  /\b(démontre|argumente|évalue|diagnostique|audite|résous)\b/i,
  /\b(plusieurs dimensions|sous plusieurs angles|étape par étape|de manière exhaustive)\b/i,
];

export function requiresDeepReasoning(question: string): boolean {
  const normalized = question.trim();
  if (!normalized) return false;
  const markers = DEEP_REASONING_PATTERNS.filter((pattern) => pattern.test(normalized)).length;
  const questionCount = (normalized.match(/[?？]/g) ?? []).length;
  const enumeratedParts = (normalized.match(/(?:^|\n)\s*(?:[1-9][.)]|[-•])\s+/gm) ?? []).length;
  return markers >= 1 || questionCount >= 3 || enumeratedParts >= 3 || normalized.length >= 700;
}
