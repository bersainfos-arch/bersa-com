/**
 * Immutable BERSA model version records and controlled active-version pointer.
 * Promotion requires an explicit validation report; this module does not
 * pretend that registering an artifact means the model has been trained.
 */
import { decodeBersaArtifactManifest, type BersaArtifactStore, verifyBersaArtifactShards } from "./artifact-store";

export type BersaModelVersionStatus = "candidate" | "validated" | "active" | "archived";

export interface BersaModelValidationReport {
  /** Integrity/reproducibility result; not by itself a model-quality approval. */
  readonly passed: boolean;
  /** True only after an explicit research-team quality policy has passed. */
  readonly promotionEligible: boolean;
  readonly evaluatedAt: string;
  readonly validationExamples: number;
  readonly validationLoss: number;
  readonly validationPerplexity: number;
  readonly languageCoverage: readonly string[];
  readonly dossierCoverage: readonly string[];
  readonly notes?: string;
}

export interface BersaModelVersionRecord {
  readonly format: "BERSA-MODEL-VERSION";
  readonly schemaVersion: 1;
  readonly versionId: string;
  readonly modelName: string;
  readonly artifactPrefix: string;
  readonly artifactManifestKey: string;
  /** SHA-256 of the exact manifest.json bytes published with this version. */
  readonly artifactManifestSha256: string;
  /** SHA-256 of the exact tokenizer.json bytes published with this version. */
  readonly tokenizerSha256: string;
  /** Optional SHA-256-pinned aggregate training/evaluation report. */
  readonly trainingReportKey?: string;
  readonly trainingReportSha256?: string;
  readonly createdAt: string;
  readonly status: BersaModelVersionStatus;
  readonly parentVersionId: string | null;
  readonly validation: BersaModelValidationReport | null;
}

export interface BersaActiveModelPointer {
  readonly format: "BERSA-ACTIVE-MODEL";
  readonly schemaVersion: 1;
  readonly modelName: string;
  readonly versionId: string;
  readonly changedAt: string;
  readonly reason: "promotion" | "rollback";
  /** Previous pointer target, retained so incomplete archival can be reconciled. */
  readonly previousVersionId?: string | null;
  /** Monotonic PostgreSQL registry revision when the transactional control plane is used. */
  readonly revision?: number;
}

export interface BersaModelRegistryControlPlane {
  getActive(modelName: string): Promise<{ pointer: BersaActiveModelPointer; version: BersaModelVersionRecord } | null>;
  getRevision(modelName: string): Promise<number>;
  registerVersion(record: BersaModelVersionRecord): Promise<void>;
  validateVersion(modelName: string, versionId: string, report: BersaModelValidationReport): Promise<void>;
  transitionActive(
    modelName: string,
    versionId: string,
    expectedRevision: number,
    reason: "promotion" | "rollback",
  ): Promise<BersaActiveModelPointer>;
}

function validateId(value: string, label: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(value)) {
    throw new Error(`${label} must contain 3 to 80 safe characters.`);
  }
  return value;
}

function keyFor(versionId: string): string {
  return `model-versions/${versionId}/version.json`;
}

function parseJson<T>(bytes: Uint8Array, label: string): T {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

async function readVersion(store: BersaArtifactStore, versionId: string): Promise<BersaModelVersionRecord> {
  const bytes = await store.get(keyFor(versionId));
  if (!bytes) throw new Error(`BERSA model version not found: ${versionId}.`);
  const record = parseJson<BersaModelVersionRecord>(bytes, "Model version record");
  if (record.format !== "BERSA-MODEL-VERSION" || record.schemaVersion !== 1
    || record.versionId !== versionId || !["candidate", "validated", "active", "archived"].includes(record.status)
    || typeof record.artifactPrefix !== "string" || !record.artifactPrefix
    || typeof record.artifactManifestKey !== "string" || !record.artifactManifestKey
    || typeof record.artifactManifestSha256 !== "string"
    || !/^[a-f0-9]{64}$/.test(record.artifactManifestSha256)
    || typeof record.tokenizerSha256 !== "string"
    || !/^[a-f0-9]{64}$/.test(record.tokenizerSha256)
    || ((record.trainingReportKey === undefined) !== (record.trainingReportSha256 === undefined))
    || (record.trainingReportKey !== undefined && (typeof record.trainingReportKey !== "string"
      || !record.trainingReportKey.startsWith(record.artifactPrefix.replace(/\/+$/g, "") + "/")
      || !/^[a-f0-9]{64}$/.test(record.trainingReportSha256 ?? "")))) {
    throw new Error("BERSA model version record is invalid.");
  }
  return record;
}

/** Read an immutable candidate/version record for diagnostics without changing registry state. */
export async function getBersaModelVersionRecord(
  store: BersaArtifactStore,
  versionId: string,
): Promise<BersaModelVersionRecord> {
  return readVersion(store, validateId(versionId, "versionId"));
}

async function writeVersion(store: BersaArtifactStore, record: BersaModelVersionRecord): Promise<void> {
  await store.put(keyFor(record.versionId), new TextEncoder().encode(JSON.stringify(record)), {
    "content-type": "application/json",
    "bersa-format": "model-version-v1",
    "bersa-mutable": "true",
  });
}

function validateTimestamp(value: string, label: string): void {
  if (typeof value !== "string" || !value.trim() || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} must be a valid timestamp.`);
  }
}

function validatePassingReport(report: BersaModelValidationReport): void {
  // Admission requires real, non-empty held-out evidence and coverage.
  // Loss/perplexity remain diagnostics; do not impose arbitrary sample or score cutoffs.
  if (!report || report.passed !== true || typeof report.promotionEligible !== "boolean"
    || !Number.isSafeInteger(report.validationExamples) || report.validationExamples < 1
    || !Number.isFinite(report.validationLoss) || report.validationLoss < 0
    || !Number.isFinite(report.validationPerplexity) || report.validationPerplexity < 1
    || !Array.isArray(report.languageCoverage) || report.languageCoverage.length === 0
    || !Array.isArray(report.dossierCoverage) || report.dossierCoverage.length === 0) {
    throw new Error("A passing report with real validation examples and language/dossier coverage is required.");
  }
  validateTimestamp(report.evaluatedAt, "Validation report timestamp");
  for (const [values, label] of [
    [report.languageCoverage, "language"],
    [report.dossierCoverage, "dossier"],
  ] as const) {
    if (values.some((value) => typeof value !== "string" || !value.trim())
      || new Set(values).size !== values.length) {
      throw new Error(`Validation report contains empty or duplicate ${label} coverage.`);
    }
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", copy.buffer)))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function assertArtifactManifestExists(store: BersaArtifactStore, record: BersaModelVersionRecord): Promise<void> {
  const manifestBytes = await store.get(record.artifactManifestKey);
  if (!manifestBytes) {
    throw new Error("The BERSA model artifact manifest is missing; activation was refused.");
  }
  if (await sha256Hex(manifestBytes) !== record.artifactManifestSha256) {
    throw new Error("The BERSA model artifact manifest changed after registration; activation was refused.");
  }
  await verifyBersaArtifactShards(store, record.artifactPrefix, manifestBytes);
  const tokenizerBytes = await store.get(`${record.artifactPrefix.replace(/\/+$/g, "")}/tokenizer.json`);
  if (!tokenizerBytes || await sha256Hex(tokenizerBytes) !== record.tokenizerSha256) {
    throw new Error("The BERSA tokenizer artifact is missing or changed after registration; activation was refused.");
  }
  if (record.trainingReportKey) {
    const reportBytes = await store.get(record.trainingReportKey);
    if (!reportBytes || await sha256Hex(reportBytes) !== record.trainingReportSha256) {
      throw new Error("The BERSA candidate training report is missing or changed after registration; activation was refused.");
    }
  }
}

async function readActive(store: BersaArtifactStore, modelName: string): Promise<BersaActiveModelPointer | null> {
  const bytes = await store.get(`model-versions/active/${encodeURIComponent(modelName)}.json`);
  if (!bytes) return null;
  const pointer = parseJson<BersaActiveModelPointer>(bytes, "Active model pointer");
  if (pointer.format !== "BERSA-ACTIVE-MODEL" || pointer.schemaVersion !== 1
    || pointer.modelName !== modelName
    || (pointer.previousVersionId !== undefined && pointer.previousVersionId !== null
      && (typeof pointer.previousVersionId !== "string"
        || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(pointer.previousVersionId)))) {
    throw new Error("BERSA active model pointer is invalid.");
  }
  return pointer;
}

/** Register a version only after its immutable quantized artifact was published. */
export async function registerBersaModelVersion(
  store: BersaArtifactStore,
  input: {
    versionId: string;
    modelName: string;
    artifactPrefix: string;
    artifactManifestKey: string;
    parentVersionId?: string | null;
    trainingReportKey?: string;
    createdAt?: string;
  },
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<BersaModelVersionRecord> {
  const versionId = validateId(input.versionId, "Version ID");
  if (!input.modelName.trim() || !input.artifactPrefix.trim() || !input.artifactManifestKey.trim()) {
    throw new Error("Model name and artifact references are required.");
  }
  if (await store.get(keyFor(versionId))) throw new Error("BERSA model version IDs are immutable and cannot be reused.");
  const expectedManifestKey = `${input.artifactPrefix.replace(/\/+$/g, "")}/manifest.json`;
  if (input.artifactManifestKey !== expectedManifestKey) {
    throw new Error("The model manifest key must match the artifact prefix.");
  }
  const parentVersionId = input.parentVersionId ? validateId(input.parentVersionId, "Parent version ID") : null;
  if (parentVersionId) {
    const parent = await readVersion(store, parentVersionId);
    if (parent.modelName !== input.modelName) throw new Error("Parent version belongs to a different model.");
  }
  const manifestBytes = await store.get(input.artifactManifestKey);
  if (!manifestBytes) throw new Error("The referenced BERSA model artifact manifest does not exist.");
  const manifest = decodeBersaArtifactManifest(manifestBytes);
  if (manifest.modelName !== input.modelName) {
    throw new Error("The artifact manifest model name does not match the registered model.");
  }
  await verifyBersaArtifactShards(store, input.artifactPrefix, manifestBytes);
  const manifestDigestInput = new Uint8Array(manifestBytes.byteLength);
  manifestDigestInput.set(manifestBytes);
  const artifactManifestSha256 = Array.from(new Uint8Array(
    await crypto.subtle.digest("SHA-256", manifestDigestInput.buffer),
  )).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const tokenizerBytes = await store.get(input.artifactPrefix.replace(/\/+$/g, "") + "/tokenizer.json");
  if (!tokenizerBytes || tokenizerBytes.byteLength === 0) {
    throw new Error("The tokenizer artifact must exist before a BERSA model version can be registered.");
  }
  const tokenizerSha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", (() => { const copy = new Uint8Array(tokenizerBytes.byteLength); copy.set(tokenizerBytes); return copy.buffer; })())))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  let trainingReportSha256: string | undefined;
  if (input.trainingReportKey !== undefined) {
    const expectedReportKey = input.artifactPrefix.replace(/\/+$/g, "") + "/training-report.json";
    if (input.trainingReportKey !== expectedReportKey) {
      throw new Error("The BERSA training report key must match the candidate artifact prefix.");
    }
    const reportBytes = await store.get(input.trainingReportKey);
    if (!reportBytes || reportBytes.byteLength === 0) {
      throw new Error("The BERSA candidate training report must exist before version registration.");
    }
    trainingReportSha256 = await sha256Hex(reportBytes);
  }
  const record: BersaModelVersionRecord = {
    format: "BERSA-MODEL-VERSION",
    schemaVersion: 1,
    versionId,
    modelName: input.modelName,
    artifactPrefix: input.artifactPrefix,
    artifactManifestKey: input.artifactManifestKey,
    artifactManifestSha256,
    tokenizerSha256,
    ...(input.trainingReportKey !== undefined && trainingReportSha256 !== undefined
      ? { trainingReportKey: input.trainingReportKey, trainingReportSha256 } : {}),
    createdAt: input.createdAt ?? new Date().toISOString(),
    status: "candidate",
    parentVersionId,
    validation: null,
  };
  await writeVersion(store, record);
  if (controlPlane) await controlPlane.registerVersion(record);
  return record;
}

/** Attach explicit held-out evaluation evidence to a candidate version. */
export async function validateBersaModelVersion(
  store: BersaArtifactStore,
  versionIdValue: string,
  report: BersaModelValidationReport,
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<BersaModelVersionRecord> {
  const versionId = validateId(versionIdValue, "Version ID");
  const record = await readVersion(store, versionId);
  if (record.status !== "candidate" && record.status !== "validated") {
    throw new Error("Only inactive candidate or validated model versions can be revalidated.");
  }
  validatePassingReport(report);
  const updated: BersaModelVersionRecord = {
    ...record,
    status: "validated",
    validation: {
      ...report,
      languageCoverage: [...report.languageCoverage],
      dossierCoverage: [...report.dossierCoverage],
    },
  };
  await writeVersion(store, updated);
  if (controlPlane) await controlPlane.validateVersion(record.modelName, versionId, updated.validation!);
  return updated;
}

/** Promote only a version carrying an explicit passing validation report. */
export async function promoteBersaModelVersion(
  store: BersaArtifactStore,
  versionIdValue: string,
  changedAt = new Date().toISOString(),
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<BersaActiveModelPointer> {
  const versionId = validateId(versionIdValue, "Version ID");
  const candidate = await readVersion(store, versionId);
  if (candidate.status !== "validated" || !candidate.validation?.passed
    || candidate.validation.promotionEligible !== true) {
    throw new Error("Only a validated BERSA model version with an explicit passing model-quality gate can be promoted.");
  }
  validatePassingReport(candidate.validation);
  validateTimestamp(changedAt, "Activation timestamp");
  await assertArtifactManifestExists(store, candidate);
  if (controlPlane) {
    const expectedRevision = await controlPlane.getRevision(candidate.modelName);
    return controlPlane.transitionActive(candidate.modelName, versionId, expectedRevision, "promotion");
  }
  const previous = await readActive(store, candidate.modelName);
  if (previous) {
    const previousRecord = await readVersion(store, previous.versionId);
    if (previousRecord.status !== "active" || previousRecord.modelName !== candidate.modelName) {
      throw new Error("Current active model pointer is inconsistent; promotion was refused.");
    }
  }
  await writeVersion(store, { ...candidate, status: "active" });
  const pointer: BersaActiveModelPointer = {
    format: "BERSA-ACTIVE-MODEL",
    schemaVersion: 1,
    modelName: candidate.modelName,
    versionId,
    changedAt,
    reason: "promotion",
    previousVersionId: previous?.versionId ?? null,
  };
  try {
    await store.put(`model-versions/active/${encodeURIComponent(candidate.modelName)}.json`,
      new TextEncoder().encode(JSON.stringify(pointer)), {
        "content-type": "application/json",
        "bersa-format": "active-model-v1",
        "bersa-mutable": "true",
      });
  } catch (error) {
    try {
      await writeVersion(store, { ...candidate, status: "validated" });
    } catch {
      throw new Error("Promotion pointer write failed and candidate status compensation failed; registry reconciliation is required.");
    }
    throw error;
  }
  if (previous && previous.versionId !== versionId) {
    try {
      const oldRecord = await readVersion(store, previous.versionId);
      await writeVersion(store, { ...oldRecord, status: "archived" });
    } catch {
      throw new Error("Promotion committed: the active pointer changed, but previous-version archival is pending registry reconciliation.");
    }
  }
  return pointer;
}

/** Restore a previous validated or archived version without deleting newer versions. */
export async function rollbackBersaModelVersion(
  store: BersaArtifactStore,
  modelName: string,
  targetVersionIdValue: string,
  changedAt = new Date().toISOString(),
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<BersaActiveModelPointer> {
  const targetVersionId = validateId(targetVersionIdValue, "Version ID");
  const target = await readVersion(store, targetVersionId);
  if (target.modelName !== modelName || !target.validation?.passed
    || target.validation.promotionEligible !== true
    || (target.status !== "archived" && target.status !== "validated" && target.status !== "active")) {
    throw new Error("Rollback target must have explicit passing model-quality approval for this model.");
  }
  validatePassingReport(target.validation);
  validateTimestamp(changedAt, "Rollback timestamp");
  await assertArtifactManifestExists(store, target);
  if (controlPlane) {
    const expectedRevision = await controlPlane.getRevision(modelName);
    return controlPlane.transitionActive(modelName, targetVersionId, expectedRevision, "rollback");
  }
  const previous = await readActive(store, modelName);
  if (previous) {
    const previousRecord = await readVersion(store, previous.versionId);
    if (previousRecord.status !== "active" || previousRecord.modelName !== modelName) {
      throw new Error("Current active model pointer is inconsistent; rollback was refused.");
    }
  }
  await writeVersion(store, { ...target, status: "active" });
  const pointer: BersaActiveModelPointer = {
    format: "BERSA-ACTIVE-MODEL",
    schemaVersion: 1,
    modelName,
    versionId: targetVersionId,
    changedAt,
    reason: "rollback",
    previousVersionId: previous?.versionId ?? null,
  };
  try {
    await store.put(`model-versions/active/${encodeURIComponent(modelName)}.json`,
      new TextEncoder().encode(JSON.stringify(pointer)), {
        "content-type": "application/json",
        "bersa-format": "active-model-v1",
        "bersa-mutable": "true",
      });
  } catch (error) {
    try {
      await writeVersion(store, { ...target, status: target.status });
    } catch {
      throw new Error("Rollback pointer write failed and target status compensation failed; registry reconciliation is required.");
    }
    throw error;
  }
  if (previous && previous.versionId !== targetVersionId) {
    try {
      const oldRecord = await readVersion(store, previous.versionId);
      await writeVersion(store, { ...oldRecord, status: "archived" });
    } catch {
      throw new Error("Rollback committed: the active pointer changed, but previous-version archival is pending registry reconciliation.");
    }
  }
  return pointer;
}

/**
 * Repairs status metadata after a partial promotion/rollback. The active
 * pointer is authoritative; its previousVersionId identifies the record
 * that may still need to be archived after an interrupted write.
 */
export async function reconcileBersaModelVersionRegistry(
  store: BersaArtifactStore,
  modelName: string,
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<{ pointer: BersaActiveModelPointer; version: BersaModelVersionRecord } | null> {
  if (controlPlane) return controlPlane.getActive(modelName);
  const pointer = await readActive(store, modelName);
  if (!pointer) return null;
  const active = await readVersion(store, pointer.versionId);
  if (active.modelName !== modelName) {
    throw new Error("Active model pointer references a version for another model.");
  }
  if (active.status !== "active") {
    await writeVersion(store, { ...active, status: "active" });
  }
  if (pointer.previousVersionId && pointer.previousVersionId !== pointer.versionId) {
    const previous = await readVersion(store, pointer.previousVersionId);
    if (previous.modelName !== modelName) {
      throw new Error("Previous model pointer references a version for another model.");
    }
    if (previous.status === "active") {
      await writeVersion(store, { ...previous, status: "archived" });
    }
  }
  return getActiveBersaModelVersion(store, modelName);
}

export async function getActiveBersaModelVersion(
  store: BersaArtifactStore,
  modelName: string,
  controlPlane?: BersaModelRegistryControlPlane,
): Promise<{ pointer: BersaActiveModelPointer; version: BersaModelVersionRecord } | null> {
  if (controlPlane) return controlPlane.getActive(modelName);
  const pointer = await readActive(store, modelName);
  if (!pointer) return null;
  const version = await readVersion(store, pointer.versionId);
  if (version.status !== "active" || version.modelName !== modelName) {
    throw new Error("Active model pointer and version record are inconsistent.");
  }
  return { pointer, version };
}
