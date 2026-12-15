import { createHash } from "node:crypto";
import type { BersaImageCorpusRegistryEntry } from "./corpus-registry";
import { selectApprovedBersaImageCandidates } from "./corpus-registry";

export const BERSA_IMAGE_CORPUS_MANIFEST_VERSION = "BERSA-IMAGE-CORPUS-MANIFEST-V1";

export interface BersaImageCorpusManifestRecord {
  readonly candidateId: string;
  readonly sourceUri: string;
  readonly assetSha256: string;
  readonly caption: string;
  readonly creator: string;
  readonly rightsHolder: string;
  readonly rightsBasis: string;
  readonly licenseOrPermissionId: string;
  readonly evidenceReference: string;
  readonly attributionRequired: boolean;
  readonly attributionText: string | null;
  readonly reviewerId: string;
  readonly reviewNote: string;
  readonly reviewedAt: string;
}

export interface BersaImageCorpusManifest {
  readonly format: typeof BERSA_IMAGE_CORPUS_MANIFEST_VERSION;
  readonly modelArchitecture: "BERSA-IMAGE-BASE-V1";
  readonly createdAt: string;
  readonly recordCount: number;
  readonly records: readonly BersaImageCorpusManifestRecord[];
  readonly manifestSha256: string;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function canonicalPayload(
  manifest: Omit<BersaImageCorpusManifest, "manifestSha256">,
): string {
  return JSON.stringify({
    format: manifest.format,
    modelArchitecture: manifest.modelArchitecture,
    createdAt: manifest.createdAt,
    recordCount: manifest.recordCount,
    records: manifest.records.map((record) => ({
      candidateId: record.candidateId,
      sourceUri: record.sourceUri,
      assetSha256: record.assetSha256,
      caption: record.caption,
      creator: record.creator,
      rightsHolder: record.rightsHolder,
      rightsBasis: record.rightsBasis,
      licenseOrPermissionId: record.licenseOrPermissionId,
      evidenceReference: record.evidenceReference,
      attributionRequired: record.attributionRequired,
      attributionText: record.attributionText,
      reviewerId: record.reviewerId,
      reviewNote: record.reviewNote,
      reviewedAt: record.reviewedAt,
    })),
  });
}

/** Builds a deterministic, review-gated manifest; it never fetches image bytes. */
export function createBersaImageCorpusManifest(
  entries: readonly BersaImageCorpusRegistryEntry[],
  createdAt: string,
): BersaImageCorpusManifest {
  const timestamp = new Date(createdAt);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error("BERSA Image manifest requires a valid creation timestamp.");
  }
  const approved = selectApprovedBersaImageCandidates(entries);
  const candidateIds = new Set<string>();
  const records: BersaImageCorpusManifestRecord[] = approved.map(({ candidate, reviewerId, reviewNote, reviewedAt }) => {
    if (candidateIds.has(candidate.candidateId)) {
      throw new Error(`Duplicate BERSA Image candidate identifier: ${candidate.candidateId}`);
    }
    candidateIds.add(candidate.candidateId);
    if (!reviewerId?.trim() || !reviewNote?.trim() || !reviewedAt) {
      throw new Error("Approved BERSA Image record is missing review evidence.");
    }
    return Object.freeze({
      candidateId: candidate.candidateId,
      sourceUri: candidate.sourceUri,
      assetSha256: candidate.assetSha256.toLowerCase(),
      caption: candidate.caption,
      creator: candidate.creator,
      rightsHolder: candidate.rightsHolder,
      rightsBasis: candidate.rightsBasis,
      licenseOrPermissionId: candidate.licenseOrPermissionId,
      evidenceReference: candidate.evidenceReference,
      attributionRequired: candidate.attributionRequired,
      attributionText: candidate.attributionText ?? null,
      reviewerId,
      reviewNote,
      reviewedAt,
    });
  }).sort((left, right) => left.candidateId.localeCompare(right.candidateId));

  const payload: Omit<BersaImageCorpusManifest, "manifestSha256"> = {
    format: BERSA_IMAGE_CORPUS_MANIFEST_VERSION,
    modelArchitecture: "BERSA-IMAGE-BASE-V1" as const,
    createdAt: timestamp.toISOString(),
    recordCount: records.length,
    records: Object.freeze(records),
  };
  return Object.freeze({ ...payload, manifestSha256: sha256(canonicalPayload(payload)) });
}

/** Detects edits to a serialized manifest before it is used by a training job. */
export function verifyBersaImageCorpusManifest(
  manifest: BersaImageCorpusManifest,
): boolean {
  try {
    if (!manifest || manifest.format !== BERSA_IMAGE_CORPUS_MANIFEST_VERSION
      || manifest.modelArchitecture !== "BERSA-IMAGE-BASE-V1"
      || !Array.isArray(manifest.records)
      || !Number.isSafeInteger(manifest.recordCount)
      || manifest.recordCount !== manifest.records.length
      || !/^[a-f0-9]{64}$/.test(manifest.manifestSha256)
      || !Number.isFinite(new Date(manifest.createdAt).getTime())) return false;

    const ids = new Set<string>();
    const digests = new Set<string>();
    let previousId = "";
    for (const record of manifest.records) {
      if (!record || typeof record !== "object"
        || typeof record.candidateId !== "string" || !record.candidateId.trim()
        || ids.has(record.candidateId)
        || typeof record.sourceUri !== "string" || !isHttpsUrl(record.sourceUri)
        || typeof record.evidenceReference !== "string" || !isHttpsUrl(record.evidenceReference)
        || typeof record.assetSha256 !== "string" || !/^[a-f0-9]{64}$/.test(record.assetSha256)
        || typeof record.caption !== "string" || !record.caption.trim()
        || typeof record.creator !== "string" || !record.creator.trim()
        || typeof record.rightsHolder !== "string" || !record.rightsHolder.trim()
        || !["public-domain", "open-license", "direct-permission"].includes(record.rightsBasis)
        || typeof record.licenseOrPermissionId !== "string" || !record.licenseOrPermissionId.trim()
        || typeof record.attributionRequired !== "boolean"
        || (record.attributionRequired && (typeof record.attributionText !== "string" || !record.attributionText.trim()))
        || (!record.attributionRequired && record.attributionText !== null
          && typeof record.attributionText !== "string")
        || typeof record.reviewerId !== "string" || !record.reviewerId.trim()
        || typeof record.reviewNote !== "string" || !record.reviewNote.trim()
        || typeof record.reviewedAt !== "string"
        || !Number.isFinite(new Date(record.reviewedAt).getTime())) return false;
      if (record.candidateId.localeCompare(previousId) < 0) return false;
      if (digests.has(record.assetSha256)) return false;
      ids.add(record.candidateId);
      digests.add(record.assetSha256);
      previousId = record.candidateId;
    }
    const { manifestSha256: _hash, ...payload } = manifest;
    return sha256(canonicalPayload(payload)) === manifest.manifestSha256;
  } catch {
    return false;
  }
}
