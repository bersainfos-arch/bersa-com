import { describe, expect, it } from "vitest";
import { decodeBersaDocumentBytes } from "./document-byte-decoding";

describe("BERSA document byte decoding", () => {
  it("preserves UTF-8 accents and non-Latin scripts", () => {
    const text = "École — Kinshasa — العربية — हिन्दी — 中文 — አማርኛ";
    expect(decodeBersaDocumentBytes(new TextEncoder().encode(text)).text).toBe(text);
  });
  it("recognizes UTF-8 and UTF-16 BOMs", () => {
    expect(decodeBersaDocumentBytes(new Uint8Array([0xef,0xbb,0xbf,...new TextEncoder().encode("Été")])).text).toBe("Été");
    expect(decodeBersaDocumentBytes(new Uint8Array([0xff,0xfe,0xc9,0x00,0x74,0x00,0xe9,0x00])).text).toBe("Été");
    expect(decodeBersaDocumentBytes(new Uint8Array([0xfe,0xff,0x00,0xc9,0x00,0x74,0x00,0xe9])).text).toBe("Été");
  });
  it("uses a declared Windows-1252 charset", () => {
    expect(decodeBersaDocumentBytes(new Uint8Array([0xc9,0x74,0xe9]), "text/plain; charset=windows-1252").text).toBe("Été");
  });
  it("recovers common legacy text without replacing accented characters", () => {
    expect(decodeBersaDocumentBytes(new Uint8Array([0xc9,0x74,0xe9])).text).toBe("Été");
  });
  it("honors declared non-Western legacy encodings instead of guessing Windows-1252", () => {
    expect(decodeBersaDocumentBytes(new Uint8Array([0xcf,0xf0,0xe8,0xe2,0xe5,0xf2]), "text/plain; charset=windows-1251").text).toBe("Привет");
  });
  it("honors an XML encoding declaration", () => {
    const bytes = new Uint8Array([0x3c,0x3f,0x78,0x6d,0x6c,0x20,0x76,0x65,0x72,0x73,0x69,0x6f,0x6e,0x3d,0x22,0x31,0x2e,0x30,0x22,0x20,0x65,0x6e,0x63,0x6f,0x64,0x69,0x6e,0x67,0x3d,0x22,0x77,0x69,0x6e,0x64,0x6f,0x77,0x73,0x2d,0x31,0x32,0x35,0x32,0x22,0x3f,0x3e,0xc9]);
    expect(decodeBersaDocumentBytes(bytes, "application/xml").text.endsWith("É")).toBe(true);
  });
});
