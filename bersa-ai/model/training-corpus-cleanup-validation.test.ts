import { describe, expect, it } from "vitest";
import { validateCompletedSourceDocument } from "./training-corpus-cleanup-validation";

const validDocument = {
  documentId: "db5b7231-e16a-49b3-a25c-71e66edbfe0c",
  dossierId: "general",
  candidateId: "6ce7a32fdc0ff17bcc2d200cfe6ebb389a9182ed016733b919e924aa14766c6f",
  sha256: "cb9bcd14cc0b82c0a9d54e10d8a05aa08ce2ada77eff26c3e9126ece49369f1e",
  storagePath: "quarantine/general/6ce7a32fdc0ff17bcc2d200cfe6ebb389a9182ed016733b919e924aa14766c6f/cb9bcd14cc0b82c0a9d54e10d8a05aa08ce2ada77eff26c3e9126ece49369f1e.txt",
  originalStoragePath: "original/general/6ce7a32fdc0ff17bcc2d200cfe6ebb389a9182ed016733b919e924aa14766c6f/fb621b46bdbd70fd23be78ed85db7f9028ec484a924a598e508870e3da9d1f17.bin",
};

describe("BERSA completed-training cleanup metadata", () => {
  it("accepts the camelCase RPC record and its original binary path", () => {
    expect(validateCompletedSourceDocument(validDocument)).toEqual(validDocument);
  });

  it("accepts a missing original file path without weakening the text path check", () => {
    const { originalStoragePath: _originalStoragePath, ...withoutOriginal } = validDocument;
    expect(validateCompletedSourceDocument(withoutOriginal).originalStoragePath).toBeNull();
  });

  it("rejects a malformed original filename extension", () => {
    expect(() => validateCompletedSourceDocument({
      ...validDocument,
      originalStoragePath: validDocument.originalStoragePath.replace(/\.bin$/, ".pdf"),
    })).toThrow(/nettoyage suspendu/i);
  });

  it("rejects path traversal and mismatched dossier or candidate segments", () => {
    expect(() => validateCompletedSourceDocument({
      ...validDocument,
      originalStoragePath: validDocument.originalStoragePath.replace("/general/", "/../"),
    })).toThrow(/nettoyage suspendu/i);
    expect(() => validateCompletedSourceDocument({
      ...validDocument,
      storagePath: validDocument.storagePath.replace("/general/", "/other/"),
    })).toThrow(/nettoyage suspendu/i);
  });

  it("rejects non-object RPC values", () => {
    expect(() => validateCompletedSourceDocument(null)).toThrow(/nettoyage suspendu/i);
    expect(() => validateCompletedSourceDocument("invalid")).toThrow(/nettoyage suspendu/i);
  });
});
