import { BERSA_CAPACITY_CANDIDATES, type BersaCapacityCandidate } from "../model/capacity-planner";

const DEFAULT_PRIVATE_HOST_MODEL = "BERSA-MICRO";

/**
 * Resolves only architectures implemented and measured by the BERSA capacity
 * planner. BERSA-MICRO is the first pilot profile; larger profiles require
 * an explicit selection and independent capacity/quality validation.
 */
export function resolveBersaPrivateHostModelProfile(
  requestedModelName?: string | null,
): BersaCapacityCandidate {
  const modelName = requestedModelName?.trim() || DEFAULT_PRIVATE_HOST_MODEL;
  const profile = BERSA_CAPACITY_CANDIDATES.find(
    (candidate) => candidate.config.name === modelName,
  );
  if (!profile) {
    throw new Error(`Unsupported BERSA private-host model profile: ${modelName}.`);
  }
  return profile;
}
