/**
 * Server-injected Supabase RPC adapter for the authoritative BERSA model registry.
 * Never instantiate this with a browser client: SQL grants are service_role only.
 */
import type {
  BersaActiveModelPointer,
  BersaModelRegistryControlPlane,
  BersaModelValidationReport,
  BersaModelVersionRecord,
} from "./model-version-registry";

export interface BersaModelRegistryRpcClient {
  rpc(
    functionName: string,
    args: Readonly<Record<string, unknown>>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Supabase returned an invalid BERSA ${label}.`);
  }
  return value as Record<string, unknown>;
}

function parsePointer(value: unknown, modelName: string): BersaActiveModelPointer {
  const pointer = objectValue(value, "active-model pointer");
  if (pointer["format"] !== "BERSA-ACTIVE-MODEL"
    || pointer["schemaVersion"] !== 1
    || pointer["modelName"] !== modelName
    || typeof pointer["versionId"] !== "string"
    || typeof pointer["changedAt"] !== "string"
    || !Number.isFinite(Date.parse(pointer["changedAt"]))
    || !Number.isSafeInteger(Number(pointer["revision"]))
    || Number(pointer["revision"]) < 1
    || (pointer["reason"] !== "promotion" && pointer["reason"] !== "rollback")) {
    throw new Error(`Supabase returned an inconsistent BERSA active-model pointer (revision=${String(pointer["revision"])}, reason=${String(pointer["reason"])}).`);
  }
  return pointer as unknown as BersaActiveModelPointer;
}

function parseVersion(value: unknown, modelName: string, versionId: string): BersaModelVersionRecord {
  const version = objectValue(value, "model-version record");
  if (version["format"] !== "BERSA-MODEL-VERSION"
    || version["schemaVersion"] !== 1
    || version["modelName"] !== modelName
    || version["versionId"] !== versionId
    || version["status"] !== "active"
    || !version["validation"] || typeof version["validation"] !== "object") {
    throw new Error("Supabase returned an inconsistent BERSA model-version record.");
  }
  return version as unknown as BersaModelVersionRecord;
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

/** All state transitions execute in PostgreSQL; Storage is only the artifact payload store. */
export function createBersaSupabaseModelRegistry(
  client: BersaModelRegistryRpcClient,
): BersaModelRegistryControlPlane {
  async function readState(modelName: string): Promise<{ revision: number; pointer: BersaActiveModelPointer | null; version: BersaModelVersionRecord | null }> {
    if (typeof modelName !== "string" || !modelName.trim()) {
      throw new Error("BERSA model name is required.");
    }
    const value = await invoke(client, "bersa_get_active_model_version", { p_model_name: modelName });
    if (value === null) return { revision: 0, pointer: null, version: null };
    const state = objectValue(value, "registry state");
    const revision = state["revision"];
    if (!Number.isSafeInteger(revision) || Number(revision) < 0) {
      throw new Error("Supabase returned an invalid BERSA registry revision.");
    }
    if (state["pointer"] === null) {
      if (state["version"] !== null) throw new Error("BERSA registry has a version without an active pointer.");
      return { revision: Number(revision), pointer: null, version: null };
    }
    const pointer = parsePointer(state["pointer"], modelName);
    const version = parseVersion(state["version"], modelName, pointer.versionId);
    if (pointer.revision !== revision) {
      throw new Error("BERSA registry pointer revision does not match the registry revision.");
    }
    return { revision: Number(revision), pointer, version };
  }

  return {
    async getActive(modelName) {
      const state = await readState(modelName);
      return state.pointer && state.version
        ? { pointer: state.pointer, version: state.version }
        : null;
    },

    async getRevision(modelName) {
      return (await readState(modelName)).revision;
    },

    async registerVersion(record) {
      await invoke(client, "bersa_register_model_version", { p_record: record });
    },

    async validateVersion(modelName, versionId, report: BersaModelValidationReport) {
      await invoke(client, "bersa_validate_model_version", {
        p_model_name: modelName,
        p_version_id: versionId,
        p_validation: report,
      });
    },

    async transitionActive(modelName, versionId, expectedRevision, reason) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new Error("BERSA expected registry revision must be a non-negative safe integer.");
      }
      const value = await invoke(client, "bersa_transition_active_model", {
        p_model_name: modelName,
        p_version_id: versionId,
        p_expected_revision: expectedRevision,
        p_reason: reason,
      });
      return parsePointer(value, modelName);
    },
  };
}
