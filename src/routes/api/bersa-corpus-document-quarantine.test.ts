import { beforeEach, describe, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => {
  const documentId = "8a3b5c7d-1234-4234-9234-123456789abc";
  const candidateId = "a".repeat(64);
  const sha256 = "b".repeat(64);
  const document = {
    documentId,
    extractionStatus: "quarantined",
    storageBucket: "bersa-lm-storage",
    dossierId: "general",
    candidateId,
    sha256,
    storagePath: "quarantine/general/" + candidateId + "/" + sha256 + ".txt",
    originalStoragePath: "original/general/" + candidateId + "/" + "c".repeat(64) + ".bin",
  };
  return {
    documentId, candidateId, sha256, document,
    readRuntimeEnvironment: vi.fn(async () => ({})),
    authenticate: vi.fn(async () => ({ authenticated: true, identity: { userId: "f54939e1-c2fa-4c4e-9286-210c5ad4f9cd" } })),
    rpc: vi.fn(async (name: string) => name === "bersa_get_extracted_document"
      ? ({ data: document, error: null })
      : name === "bersa_delete_quarantined_document"
        ? ({ data: { deleted: true, candidateDeleted: true }, error: null })
        : ({ data: null, error: null })),
    storageList: vi.fn(async (path: string) => ({ data: path === "corpora"
      ? [{ name: "collection-a", id: null }]
      : [{ name: documentId + ".json", id: "index-file" }], error: null })),
    storageRemove: vi.fn(async (_paths: string[]) => ({ error: null as { message: string } | null })),
    storageDownload: vi.fn(async (_path: string) => ({ data: null, error: { message: "Object not found" } })),
    tableDelete: vi.fn(async () => ({ data: [{ document_id: documentId }], error: null })),
    selectLimit: vi.fn(async () => ({ data: [], error: null })),
  };
});

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));
vi.mock("@/lib/runtime-env.server", () => ({
  readRuntimeEnvironment: fixtures.readRuntimeEnvironment,
}));
vi.mock("@/lib/bersa-worker-auth", () => ({
  authenticateBersaWorkerRequest: fixtures.authenticate,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: fixtures.rpc,
    storage: {
      from: () => ({
        list: fixtures.storageList,
        remove: fixtures.storageRemove,
        download: fixtures.storageDownload,
      }),
    },
    from: () => {
      let mode = "select";
      const query: Record<string, (...args: unknown[]) => unknown> = {
        select: () => mode === "delete" ? fixtures.tableDelete() : query,
        eq: () => query,
        neq: () => query,
        limit: () => fixtures.selectLimit(),
        delete: () => { mode = "delete"; return query; },
      };
      return query;
    },
  },
}));
vi.mock("../../../bersa-ai/model/dossier-jsonl-ingestion.server", () => ({
  ingestBersaDossierJsonlToDedicatedStore: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/dossier-document-extraction", () => ({
  extractBersaDocumentText: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/document-byte-decoding", () => ({
  decodeBersaDocumentBytes: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/dossier-source-discovery", () => ({
  classifyBersaSourceDossier: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/source-candidate-discovery.server", () => ({
  syncBersaDiscoveredSourcesWithServer: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/dossier-pdf-extraction", () => ({
  extractBersaPdfText: vi.fn(),
}));
vi.mock("../../../bersa-ai/model/corpus-batch-store", () => ({
  markBersaCorpusRecordsRemoved: vi.fn(async () => 0),
}));
vi.mock("../../../bersa-ai/model/supabase-artifact-store.server", () => ({
  getBersaServerSupabaseArtifactStore: vi.fn(() => ({})),
}));
vi.mock("../../../bersa-ai/model/document-source-url", () => ({
  isAllowedTrustedDocumentRedirect: vi.fn(),
  isSafeBersaPublicHttpsUrl: vi.fn(),
}));

import { handleBersaCorpusDocumentQuarantine } from "./bersa-corpus-document-quarantine";

describe("BERSA corpus archive subrequest budget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects oversized archive requests before reading any document", async () => {
    const ids = [
      "8a3b5c7d-1234-4234-9234-123456789abc",
      "8a3b5c7d-1234-4234-9234-123456789abd",
      "8a3b5c7d-1234-4234-9234-123456789abe",
    ];
    const response = await handleBersaCorpusDocumentQuarantine(new Request(
      "https://bersa.test/api/bersa-corpus-document-quarantine",
      {
        method: "POST",
        headers: { authorization: "Bearer test", "content-type": "application/json" },
        body: JSON.stringify({ mode: "archive", collectionId: "collection-a", documentIds: ids }),
      },
    ));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("deux documents maximum");
    expect(fixtures.rpc).not.toHaveBeenCalled();
  });
});

describe("BERSA quarantine permanent deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixtures.rpc.mockImplementation(async (name: string) => name === "bersa_get_extracted_document"
      ? ({ data: fixtures.document, error: null })
      : name === "bersa_delete_quarantined_document"
        ? ({ data: { deleted: true, candidateDeleted: true }, error: null })
        : ({ data: null, error: null }));
    fixtures.storageList.mockImplementation(async (path: string) => ({ data: path === "corpora"
      ? [{ name: "collection-a", id: null }]
      : [{ name: fixtures.documentId + ".json", id: "index-file" }], error: null }));
    fixtures.storageRemove.mockResolvedValue({ error: null });
    fixtures.storageDownload.mockResolvedValue({ data: null, error: { message: "Object not found" } });
    fixtures.selectLimit.mockResolvedValue({ data: [], error: null });
  });

  it("removes the quarantine row, original, extracted text, metadata and indexed copy", async () => {
    const response = await handleBersaCorpusDocumentQuarantine(new Request(
      "https://bersa.test/api/bersa-corpus-document-quarantine",
      {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ documentId: fixtures.documentId }),
      },
    ));
    const result = await response.json() as { status?: string; storageCleaned?: boolean; removedIndexFiles?: number; removedFromTrainingCorpus?: boolean };
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ status: "deleted", storageCleaned: true, removedIndexFiles: 1 });
    const removedPaths = fixtures.storageRemove.mock.calls[0]?.[0] as string[];
    expect(removedPaths).toContain(fixtures.document.storagePath);
    expect(removedPaths).toContain(fixtures.document.originalStoragePath);
    expect(removedPaths).toContain("metadata/general/" + fixtures.candidateId + "/" + fixtures.sha256 + ".json");
    expect(removedPaths).toContain("corpora/collection-a/index/general/" + fixtures.documentId + ".json");
    expect(fixtures.rpc).toHaveBeenCalledWith("bersa_delete_quarantined_document", {
      p_document_id: fixtures.documentId, p_dossier_id: "general", p_candidate_id: fixtures.candidateId,
    });
  });

  it("keeps the quarantine registry row when storage cleanup fails", async () => {
    fixtures.storageRemove.mockResolvedValue({ error: { message: "storage unavailable" } });
    const response = await handleBersaCorpusDocumentQuarantine(new Request(
      "https://bersa.test/api/bersa-corpus-document-quarantine",
      {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ documentId: fixtures.documentId }),
      },
    ));
    expect(response.status).toBe(422);
    expect(fixtures.rpc.mock.calls.some(([name]) => name === "bersa_delete_quarantined_document")).toBe(false);
  });
});
