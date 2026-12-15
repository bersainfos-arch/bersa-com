/**
 * Immutable, checksummed persistence for BERSA's provenance-aware knowledge index.
 * The artifact store is provider-neutral; no AI inference provider is required.
 */
import type { BersaArtifactStore } from "./artifact-store";
import {
  buildBersaKnowledgeIndex,
  type BersaKnowledgeIndex,
} from "./knowledge-index";

interface BersaKnowledgeManifest {
  readonly format: "BERSA-KNOWLEDGE-MANIFEST";
  readonly version: 1;
  readonly indexId: string;
  readonly dataKey: string;
  readonly byteLength: number;
  readonly checksum: number;
  readonly sourceCount: number;
  readonly conceptCount: number;
  readonly relationCount: number;
  readonly createdAt: string;
}

export interface BersaKnowledgeLoadOptions {
  readonly maximumBytes?: number;
  readonly maximumSources?: number;
  readonly maximumConcepts?: number;
  readonly maximumRelations?: number;
}

function validateId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,79}$/.test(value)) {
    throw new Error("Knowledge index ID must contain 3 to 80 safe characters.");
  }
  return value;
}

function checksum(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function parseManifest(bytes: Uint8Array): BersaKnowledgeManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("BERSA knowledge manifest is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("BERSA knowledge manifest is invalid.");
  const manifest = parsed as BersaKnowledgeManifest;
  if (manifest.format !== "BERSA-KNOWLEDGE-MANIFEST" || manifest.version !== 1
    || typeof manifest.indexId !== "string" || typeof manifest.dataKey !== "string"
    || !Number.isSafeInteger(manifest.byteLength) || manifest.byteLength <= 0
    || !Number.isSafeInteger(manifest.checksum) || manifest.checksum < 0
    || !Number.isSafeInteger(manifest.sourceCount) || manifest.sourceCount < 0
    || !Number.isSafeInteger(manifest.conceptCount) || manifest.conceptCount < 0
    || !Number.isSafeInteger(manifest.relationCount) || manifest.relationCount < 0
    || !manifest.dataKey.startsWith(`knowledge-indexes/${manifest.indexId}/revisions/`)) {
    throw new Error("BERSA knowledge manifest fields are invalid.");
  }
  validateId(manifest.indexId);
  if (!Number.isFinite(Date.parse(manifest.createdAt))) {
    throw new Error("BERSA knowledge manifest timestamp is invalid.");
  }
  return manifest;
}

/** Save an immutable knowledge snapshot; publish its manifest only after data. */
export async function saveBersaKnowledgeIndex(
  store: BersaArtifactStore,
  indexIdValue: string,
  index: BersaKnowledgeIndex,
): Promise<BersaKnowledgeManifest> {
  const indexId = validateId(indexIdValue);
  const manifestKey = `knowledge-indexes/${indexId}/manifest.json`;
  if (await store.get(manifestKey)) {
    throw new Error("BERSA knowledge index IDs are immutable and cannot be reused.");
  }
  const validated = buildBersaKnowledgeIndex(index, index.createdAt);
  const payload = new TextEncoder().encode(JSON.stringify(validated));
  const dataKey = `knowledge-indexes/${indexId}/revisions/index.json`;
  await store.put(dataKey, payload, {
    "content-type": "application/json",
    "bersa-format": "knowledge-index-v1",
  });
  const manifest: BersaKnowledgeManifest = {
    format: "BERSA-KNOWLEDGE-MANIFEST",
    version: 1,
    indexId,
    dataKey,
    byteLength: payload.length,
    checksum: checksum(payload),
    sourceCount: validated.sources.length,
    conceptCount: validated.concepts.length,
    relationCount: validated.relations.length,
    createdAt: validated.createdAt,
  };
  await store.put(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)), {
    "content-type": "application/json",
    "bersa-format": "knowledge-manifest-v1",
  });
  return manifest;
}

/** Load, checksum and structurally revalidate a knowledge snapshot within limits. */
export async function loadBersaKnowledgeIndex(
  store: BersaArtifactStore,
  indexIdValue: string,
  options: BersaKnowledgeLoadOptions = {},
): Promise<BersaKnowledgeIndex> {
  const indexId = validateId(indexIdValue);
  const maximumBytes = options.maximumBytes ?? 32 * 1024 * 1024;
  const maximumSources = options.maximumSources ?? 50_000;
  const maximumConcepts = options.maximumConcepts ?? 250_000;
  const maximumRelations = options.maximumRelations ?? 500_000;
  for (const limit of [maximumBytes, maximumSources, maximumConcepts, maximumRelations]) {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error("BERSA knowledge loading limits must be positive safe integers.");
    }
  }
  const manifestBytes = await store.get(`knowledge-indexes/${indexId}/manifest.json`);
  if (!manifestBytes) throw new Error("BERSA knowledge index was not found.");
  const manifest = parseManifest(manifestBytes);
  if (manifest.indexId !== indexId || manifest.byteLength > maximumBytes
    || manifest.sourceCount > maximumSources || manifest.conceptCount > maximumConcepts
    || manifest.relationCount > maximumRelations) {
    throw new Error("BERSA knowledge index exceeds configured limits or has mismatched identity.");
  }
  const payload = await store.get(manifest.dataKey);
  if (!payload || payload.length !== manifest.byteLength || checksum(payload) !== manifest.checksum) {
    throw new Error("BERSA knowledge index payload is missing or corrupted.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    throw new Error("BERSA knowledge index payload is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("BERSA knowledge index payload is invalid.");
  const candidate = parsed as BersaKnowledgeIndex;
  if (candidate.sources?.length !== manifest.sourceCount
    || candidate.concepts?.length !== manifest.conceptCount
    || candidate.relations?.length !== manifest.relationCount) {
    throw new Error("BERSA knowledge index content does not match its manifest.");
  }
  return buildBersaKnowledgeIndex(candidate, candidate.createdAt);
}
