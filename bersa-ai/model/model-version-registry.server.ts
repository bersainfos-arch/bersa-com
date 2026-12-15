/**
 * Server-only façade for all BERSA model-version registry mutations.
 * Training and administration routes should use this façade instead of calling
 * the Storage-only registry helpers directly.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  getActiveBersaModelVersion,
  promoteBersaModelVersion,
  registerBersaModelVersion,
  rollbackBersaModelVersion,
  validateBersaModelVersion,
  type BersaModelValidationReport,
} from "./model-version-registry";
import { getServerBersaModelRegistry } from "./supabase-model-registry.server";

export function createServerBersaModelVersionRegistry(store: BersaArtifactStore) {
  const controlPlane = getServerBersaModelRegistry();

  return {
    register(input: Parameters<typeof registerBersaModelVersion>[1]) {
      return registerBersaModelVersion(store, input, controlPlane);
    },

    validate(versionId: string, report: BersaModelValidationReport) {
      return validateBersaModelVersion(store, versionId, report, controlPlane);
    },

    promote(versionId: string, changedAt?: string) {
      return promoteBersaModelVersion(store, versionId, changedAt, controlPlane);
    },

    rollback(modelName: string, versionId: string, changedAt?: string) {
      return rollbackBersaModelVersion(store, modelName, versionId, changedAt, controlPlane);
    },

    getActive(modelName: string) {
      return getActiveBersaModelVersion(store, modelName, controlPlane);
    },
  };
}
