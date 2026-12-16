import { isAbsolute } from "node:path";

export interface BersaPrivateHostEnvironment {
  readonly artifactsDirectory: string;
  readonly internalToken: string;
}

/** Validates required private-host settings without logging or exposing secrets. */
export function readBersaPrivateHostEnvironment(
  environment: Record<string, string | undefined>,
): BersaPrivateHostEnvironment {
  const artifactsDirectory = environment["BERSA_MODEL_ARTIFACTS_DIR"]?.trim() ?? "";
  if (!artifactsDirectory || !isAbsolute(artifactsDirectory)) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR must be an absolute private-host path.");
  }
  const internalToken = environment["BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN"]?.trim() ?? "";
  if (internalToken.length < 32) {
    throw new Error("BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN must contain at least 32 characters.");
  }
  return { artifactsDirectory, internalToken };
}
