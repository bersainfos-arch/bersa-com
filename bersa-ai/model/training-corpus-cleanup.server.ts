/**
 * Remove source-stage documents only after BERSA-MICRO has completed training
 * and its immutable model candidate has been registered successfully.
 * The model weights, tokenizer, report and checkpoints live outside corpora/.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const BUCKET = "bersa-lm-storage";

interface CompletedSourceDocument {
  documentId: string;
  dossierId: string;
  candidateId: string;
  sha256: string;
  storagePath: string;
  originalStoragePath?: string | null;
}

async function listFilesRecursively(prefix: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin.storage.from(BUCKET)
      .list(prefix, { limit: 1000, offset });
    if (error) throw new Error("Inventaire du corpus après entraînement impossible : " + error.message);
    const page = data || [];
    for (const item of page) {
      if (!item?.name || item.name === "." || item.name === "..") continue;
      const path = prefix + "/" + item.name;
      if (item.id === null) files.push(...await listFilesRecursively(path));
      else files.push(path);
    }
    if (page.length < 1000) break;
  }
  return files;
}

async function removeInChunks(paths: string[]): Promise<number> {
  let removed = 0;
  const unique = [...new Set(paths)];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const chunk = unique.slice(offset, offset + 100);
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).remove(chunk);
    if (error) throw new Error("Nettoyage du stockage après entraînement incomplet : " + error.message);
    removed += Array.isArray(data) ? data.length : 0;
  }
  return removed;
}

/**
 * The call is intentionally placed after successful candidate registration.
 * If training fails, this function is never reached and the corpus remains intact.
 */
export async function cleanupBersaTrainingCorpusSources(corpusId: string): Promise<{
  documentsDeleted: number;
  storageObjectsDeleted: number;
}> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/.test(corpusId) || corpusId.includes("..")) {
    throw new Error("Identifiant du corpus invalide pour le nettoyage après entraînement.");
  }
  const { data, error } = await supabaseAdmin.rpc("bersa_list_training_completed_documents", {
    p_corpus_id: corpusId,
  });
  if (error) throw new Error("Lecture des documents entraînés impossible : " + error.message);
  const documents = Array.isArray(data) ? data as unknown as CompletedSourceDocument[] : [];
  for (const document of documents) {
    const documentId = typeof document.documentId === "string" ? document.documentId : "";
    const dossierId = typeof document.dossierId === "string" ? document.dossierId : "";
    const candidateId = typeof document.candidateId === "string" ? document.candidateId : "";
    const sha256 = typeof document.sha256 === "string" ? document.sha256 : "";
    const storagePath = typeof document.storagePath === "string" ? document.storagePath : "";
    const originalStoragePath = typeof document.originalStoragePath === "string"
      ? document.originalStoragePath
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
  }

  const [corporaFiles, nestedCorpusFiles] = await Promise.all([
    listFilesRecursively("corpora/" + corpusId),
    listFilesRecursively("bersa-ai/corpora/" + corpusId),
  ]);
  const corpusFiles = [...corporaFiles, ...nestedCorpusFiles];
  const sourceFiles = documents.flatMap((document) => [
    document.storagePath,
    ...(document.originalStoragePath ? [document.originalStoragePath] : []),
    "metadata/" + document.dossierId + "/" + document.candidateId + "/" + document.sha256 + ".json",
  ]);
  const removed = await removeInChunks([...corpusFiles, ...sourceFiles]);

  let deleted = 0;
  const ids = documents.map((document) => document.documentId);
  for (let offset = 0; offset < ids.length; offset += 500) {
    const chunk = ids.slice(offset, offset + 500);
    const { data: count, error: deleteError } = await supabaseAdmin.rpc("bersa_delete_training_completed_documents", {
      p_corpus_id: corpusId,
      p_document_ids: chunk,
    });
    if (deleteError) throw new Error("Fichiers entraînés nettoyés, mais le registre n'a pas pu être purgé : " + deleteError.message);
    const countValue = Number(count) || 0;
    if (countValue !== chunk.length) {
      throw new Error("Nettoyage partiel : " + countValue + " fiche(s) supprimée(s) sur " + chunk.length + ".");
    }
    deleted += countValue;
  }
  return { documentsDeleted: deleted, storageObjectsDeleted: removed };
}
