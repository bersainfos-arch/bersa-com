/**
 * Server-only JSONL ingestion composition for a BERSA-controlled filesystem host.
 * Rights evidence is always read from the authoritative PostgreSQL ledger.
 */
import { createBersaFilesystemArtifactStore } from "./filesystem-artifact-store.server";
import { getServerBersaSourceRightsReviewRegistry } from "./source-rights-review-registry.server";
import {
  ingestBersaDossierJsonlToStore,
  type BersaJsonlStoreIngestionOptions,
} from "./dossier-jsonl-ingestion";

function getBersaFilesystemStore() {
  const rootDirectory = process.env["BERSA_MODEL_ARTIFACTS_DIR"]?.trim();
  if (!rootDirectory) {
    throw new Error("BERSA_MODEL_ARTIFACTS_DIR is required on the private BERSA host.");
  }
  return createBersaFilesystemArtifactStore({ rootDirectory });
}

export type BersaFilesystemJsonlIngestionOptions = Omit<
  BersaJsonlStoreIngestionOptions,
  "store" | "rightsEvidenceProvider"
>;

/** Not exposed as a public route and never accepts a caller-supplied rights provider. */
export function ingestBersaDossierJsonlToPrivateFilesystem(
  dossierId: string,
  chunks: AsyncIterable<string>,
  options: BersaFilesystemJsonlIngestionOptions,
) {
  return ingestBersaDossierJsonlToStore(dossierId, chunks, {
    ...options,
    store: getBersaFilesystemStore(),
    rightsEvidenceProvider: getServerBersaSourceRightsReviewRegistry(),
  });
}
