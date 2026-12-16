/**
 * Read-only readiness check for the dedicated BERSA Supabase control plane.
 * It verifies the private artifact bucket and the three SQL RPC migrations.
 * It does not create buckets, apply migrations, or mutate corpus/model data.
 */
export interface BersaSupabaseReadinessClient {
  readonly storage: {
    getBucket(name: string): Promise<{
      readonly data: { readonly id?: string; readonly name?: string; readonly public?: boolean } | null;
      readonly error: { readonly message: string } | null;
    }>;
  };
  rpc(
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly data: unknown; readonly error: { readonly message: string } | null }>;
}

export interface BersaSupabaseReadinessReport {
  readonly ready: true;
  readonly bucketName: string;
  readonly bucketPrivate: true;
  readonly verifiedMigrations: readonly ["0021", "0022", "0023"];
  readonly checks: readonly string[];
}

async function requireRpc(
  client: BersaSupabaseReadinessClient,
  name: string,
  args: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const result = await client.rpc(name, args);
  if (result.error) {
    throw new Error(`BERSA Supabase readiness: RPC ${name} unavailable (${result.error.message}). Apply/check migrations 0021–0023.`);
  }
  return result.data;
}

export async function verifyBersaSupabaseReadiness(
  client: BersaSupabaseReadinessClient,
  bucketName: string,
): Promise<BersaSupabaseReadinessReport> {
  if (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(bucketName)
    || ["books", "community"].includes(bucketName)) {
    throw new Error("BERSA Supabase readiness: invalid or reserved dedicated bucket name.");
  }

  const bucketResult = await client.storage.getBucket(bucketName);
  if (bucketResult.error || !bucketResult.data) {
    throw new Error(`BERSA Supabase readiness: dedicated bucket "${bucketName}" is missing or inaccessible (${bucketResult.error?.message ?? "not found"}).`);
  }
  if (bucketResult.data.public !== false) {
    throw new Error("BERSA Supabase readiness: the dedicated model artifact bucket must be private.");
  }

  const modelRegistry = await requireRpc(client, "bersa_get_active_model_version", {
    p_model_name: "BERSA-MICRO",
  });
  if (modelRegistry !== null && (typeof modelRegistry !== "object" || Array.isArray(modelRegistry))) {
    throw new Error("BERSA Supabase readiness: model registry RPC returned an invalid response.");
  }

  const sourceCandidates = await requireRpc(client, "bersa_list_source_candidates", {
    p_dossier_id: "general",
    p_limit: 1,
  });
  if (!Array.isArray(sourceCandidates)) {
    throw new Error("BERSA Supabase readiness: source candidate registry RPC returned an invalid response.");
  }

  const rightsReview = await requireRpc(client, "bersa_get_source_rights_review", {
    p_dossier_id: "general",
    p_candidate_id: "0".repeat(64),
  });
  if (rightsReview !== null && (typeof rightsReview !== "object" || Array.isArray(rightsReview))) {
    throw new Error("BERSA Supabase readiness: rights-review ledger RPC returned an invalid response.");
  }

  return {
    ready: true,
    bucketName,
    bucketPrivate: true,
    verifiedMigrations: ["0021", "0022", "0023"],
    checks: [
      "dedicated-private-storage-bucket",
      "model-version-registry-0021",
      "source-candidate-registry-0022",
      "source-rights-review-ledger-0023",
    ],
  };
}
