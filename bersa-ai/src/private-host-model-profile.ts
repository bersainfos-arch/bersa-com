import { BERSA_110M_CONFIG } from "../model/architecture";
import { BERSA_CAPACITY_CANDIDATES, type BersaCapacityCandidate } from "../model/capacity-planner";

/**
 * Resolves only architectures implemented and measured by the BERSA capacity
 * planner. The production default remains BERSA-LM-110M; smaller profiles are
 * opt-in pilot runtimes and never silently replace the production target.
 */
export function resolveBersaPrivateHostModelProfile(
  requestedModelName?: string | null,
): BersaCapacityCandidate {
  const modelName = requestedModelName?.trim() || BERSA_110M_CONFIG.name;
  const profile = BERSA_CAPACITY_CANDIDATES.find(
    (candidate) => candidate.config.name === modelName,
  );
  if (!profile) {
    throw new Error(`Unsupported BERSA private-host model profile: ${modelName}.`);
  }
  return profile;
}
