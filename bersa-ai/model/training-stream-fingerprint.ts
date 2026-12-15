/**
 * Bounded-memory corpus fingerprinting for BERSA batch sessions.
 * Re-reads a deterministic source instead of collecting the corpus in an array.
 */
import type { BersaModelConfig } from "./architecture";
import type { BersaTrainingExample } from "./dataset";

export function fingerprintBersaTrainingStream(
  readTrainingExamples: () => Iterable<BersaTrainingExample>,
  readValidationExamples: () => Iterable<BersaTrainingExample>,
  config: BersaModelConfig,
  batchSize: number,
  seed: number,
): string {
  let hash = 0x811c9dc5;
  const update = (value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= 0xff;
    hash = Math.imul(hash, 0x01000193);
  };
  const updateExample = (example: BersaTrainingExample) => {
    update(example.recordId);
    update(example.language);
    update(example.dossierId ?? "general");
    update(example.inputTokenIds.join(","));
    update(example.targetTokenIds.join(","));
  };
  update(JSON.stringify(config));
  update(String(batchSize));
  update(String(seed));
  let count = 0;
  for (const example of readTrainingExamples()) {
    updateExample(example);
    count += 1;
  }
  if (count === 0) throw new Error("Training split is empty.");
  update("VALIDATION-SPLIT");
  for (const example of readValidationExamples()) updateExample(example);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
