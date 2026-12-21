import { describe, expect, it } from "vitest";
import {
  BERSA_MAX_DOCUMENT_CHARACTERS,
  isWithinBersaDocumentCharacterLimit,
} from "./document-limits";

describe("BERSA per-document character limit", () => {
  it("sets the limit to ten million characters for each document", () => {
    expect(BERSA_MAX_DOCUMENT_CHARACTERS).toBe(10_000_000);
  });

  it("accepts a document exactly at the limit", () => {
    expect(isWithinBersaDocumentCharacterLimit("a".repeat(10_000_000))).toBe(true);
  });

  it("rejects a document one character above the limit", () => {
    expect(isWithinBersaDocumentCharacterLimit("a".repeat(10_000_001))).toBe(false);
  });

  it("does not impose a shared limit across separate documents", () => {
    const first = "a".repeat(10_000_000);
    const second = "b".repeat(10_000_000);
    expect(isWithinBersaDocumentCharacterLimit(first)).toBe(true);
    expect(isWithinBersaDocumentCharacterLimit(second)).toBe(true);
  });
});
