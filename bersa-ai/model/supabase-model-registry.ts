/**
 * Server-injected Supabase RPC adapter for the authoritative BERSA model registry.
 * Never instantiate this with a browser client: the SQL functions are granted
 * exclusively to service_role and must be called from trusted server code.
 */
import type {
  BersaActiveModelPointer,
  BersaModelRegistryControlPlane,
  BersaModelVersionRecord,
} from "./model-version-registry";

export interface BersaModelRegistryRpcClient {
  rpc(
    functionName: string,
    args: Readonly<Record<string, unknown>>,
  ): PromiseLike<{
    data: unknown;
    error: { message: string } | null;
  }>;
}

interface ActiveModelResult {
  pointer: BersaActiveModelPointer & { revision: number };
  version: BersaModelVersionRecord;
}

function parseActiveResult(value: unknown, modelName: string): ActiveModelResult | null {
  if (value === null) return null;
  if (!value || typeof value !== "object") {
    throw new Error("Supabase returned an invalid BERSA active-model registry result.");
  }
  const result = value as { pointer?: unknown; version?: unknown };
  if (!result.pointer || typeof result.pointer !== "object"
    || !result.version || typeof result.version !== "object") {
    throw new Error("Supabase returned an incomplete BERSA active-model registry result.");
  }
  const pointer = result.pointer as Record<string, unknown>;
  const version = result.version as Record<string, unknown>;
  if (pointer["format"] !== "BERSA-ACTIVE-MODEL"
    || pointer["schemaVersion"] !== 1
    || pointer["modelName"] !== modelName
    || typeof pointer["versionId"] !== "string"
    || typeof pointer["changedAt"] !== "string"
    || !Number.isFinite(Date.parse(pointer["changedAt"]))
    || !Number.isSafeInteger(pointer["revision"])
    || Number(pointer["revision"]) < 1
    || version["format"] !== "BERSA-MODEL-VERSION"
    || version["schemaVersion"] !== 1
    || version["modelName"] !== modelName
    || version["versionId"] !== pointer["versionId"]
    || version["status"] !== "active") {
    throw new Error("Supabase returned an inconsistent BERSA active-model registry result.");
  }
  return {
    pointer: pointer as unknown as ActiveModelResult["pointer"],
    version: version as unknown as BersaModelVersionRecord,
  };
}

async function invoke(
  client: BersaModelRegistryRpcClient,
  functionName: string,
  args: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  const { data, error } = await client.rpc(functionName, args);
  if (error) throw new Error(`BERSA model registry RPC ${functionName} failed: ${error.message}`);
  return data;
}

/** Read-only adapter. A missing database row returns null; RPC errors never fall back to Storage. */
export function createBersaSupabaseModelRegistry(
  client: BersaModelRegistryRpcClient,
): BersaModelRegistryControlPlane {
  return {
    async getActive(modelName: string) {
      if (typeof modelName !== "string" || !modelName.trim()) {
        throw new Error("BERSA model name is required.");
      }
      const value = await invoke(client, "bersa_get_active_model_version", {
        p_model_name: modelName,
      });
      return parseActiveResult(value, modelName);
    },
  };
}
