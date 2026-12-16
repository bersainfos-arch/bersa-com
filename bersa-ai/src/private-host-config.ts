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
  const supabaseUrl = environment["SUPABASE_URL"]?.trim() ?? "";
  const serviceRoleKey = environment["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ?? "";
  let parsedSupabaseUrl: URL;
  try { parsedSupabaseUrl = new URL(supabaseUrl); }
  catch { throw new Error("SUPABASE_URL must be a valid HTTPS URL for the private model registry."); }
  if (parsedSupabaseUrl.protocol !== "https:" || parsedSupabaseUrl.username || parsedSupabaseUrl.password
    || parsedSupabaseUrl.search || parsedSupabaseUrl.hash) {
    throw new Error("SUPABASE_URL must be a valid HTTPS URL without credentials, query or fragment.");
  }
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required on the private BERSA host.");
  }
  const internalToken = environment["BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN"]?.trim() ?? "";
  if (internalToken.length < 32) {
    throw new Error("BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN must contain at least 32 characters.");
  }
  return { artifactsDirectory, internalToken };
}
