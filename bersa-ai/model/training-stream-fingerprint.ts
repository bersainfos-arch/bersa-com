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
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  const update = (value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      hashA ^= code;
      hashA = Math.imul(hashA, 0x01000193);
      hashB = Math.imul(hashB ^ code, 0x85ebca6b);
    }
    hashA ^= 0xff;
    hashA = Math.imul(hashA, 0x01000193);
    hashB = Math.imul(hashB ^ 0xff, 0xc2b2ae35);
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
  return (hashA >>> 0).toString(16).padStart(8, "0")
    + (hashB >>> 0).toString(16).padStart(8, "0");
}
