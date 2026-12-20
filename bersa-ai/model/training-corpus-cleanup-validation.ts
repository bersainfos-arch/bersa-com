/**
 * Strictly validate the exact metadata returned by the completed-training RPC.
 * Kept dependency-free so the storage deletion guard can be tested in isolation.
 */
export interface CompletedSourceDocument {
  documentId: string;
  dossierId: string;
  candidateId: string;
  sha256: string;
  storagePath: string;
  originalStoragePath?: string | null;
}

export function validateCompletedSourceDocument(input: unknown): CompletedSourceDocument {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Métadonnées d'un document entraîné incohérentes : nettoyage suspendu pour protéger les fichiers.");
  }
  const value = input as Record<string, unknown>;
  const documentId = typeof value["documentId"] === "string" ? value["documentId"] : "";
  const dossierId = typeof value["dossierId"] === "string" ? value["dossierId"] : "";
  const candidateId = typeof value["candidateId"] === "string" ? value["candidateId"] : "";
  const sha256 = typeof value["sha256"] === "string" ? value["sha256"] : "";
  const storagePath = typeof value["storagePath"] === "string" ? value["storagePath"] : "";
  const originalStoragePath = typeof value["originalStoragePath"] === "string"
    ? value["originalStoragePath"]
    : null;
  const originalParts = originalStoragePath?.split("/") ?? [];
  const originalFilename = originalParts[3] ?? "";
  const validOriginalPath = originalStoragePath === null || (
    originalParts.length === 4
    && originalParts[0] === "original"
    && originalParts[1] === dossierId
    && originalParts[2] === candidateId
    && originalFilename.endsWith(".bin")
    && /^[a-f0-9]{64}$/.test(originalFilename.slice(0, -4))
  );
  const validMetadata = /^[0-9a-f-]{36}$/i.test(documentId)
    && /^[a-z-]+$/.test(dossierId)
    && /^[a-f0-9]{64}$/.test(candidateId)
    && /^[a-f0-9]{64}$/.test(sha256)
    && storagePath === "quarantine/" + dossierId + "/" + candidateId + "/" + sha256 + ".txt"
    && validOriginalPath;
  if (!validMetadata) {
    throw new Error(
      "Métadonnées d'un document entraîné incohérentes : nettoyage suspendu pour protéger les fichiers (document "
      + (documentId || "sans identifiant") + ").",
    );
  }
  return {
    documentId,
    dossierId,
    candidateId,
    sha256,
    storagePath,
    originalStoragePath,
  };
}
