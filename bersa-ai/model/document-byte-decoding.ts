/**
 * Lossless-first decoding for BERSA source documents.
 * Handles Unicode BOMs, declared HTML/XML charsets and common legacy web encodings.
 * The returned string is UTF-16 JS text; all downstream stages keep the same
 * code-unit count and re-encode it as UTF-8 before hashing/storage.
 */
export interface BersaDecodedDocumentBytes {
  readonly text: string;
  readonly encoding: string;
}

function declaredCharset(bytes: Uint8Array, contentType: string): string | undefined {
  const header = contentType.match(/charset\\s*=\\s*["']?([^;\\s"']+)/i)?.[1];
  if (header) return header.trim().toLowerCase();
  const sample = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const xml = sample.match(/<\\?xml[^>]+encoding\\s*=\\s*["']([^"']+)["']/i)?.[1];
  if (xml) return xml.trim().toLowerCase();
  const html = sample.match(/<meta[^>]+charset\\s*=\\s*["']?([^\\s"'/>;]+)/i)?.[1]
    ?? sample.match(/<meta[^>]+content=["'][^"']*charset=([^\\s"';]+)/i)?.[1];
  return html?.trim().toLowerCase();
}

export function decodeBersaDocumentBytes(
  input: Uint8Array,
  contentType = "text/plain",
): BersaDecodedDocumentBytes {
  if (!(input instanceof Uint8Array) || input.byteLength === 0) {
    throw new Error("BERSA document bytes are empty.");
  }
  if (input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(input.subarray(3)), encoding: "utf-8-bom" };
  }
  if (input[0] === 0xff && input[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le", { fatal: true }).decode(input.subarray(2)), encoding: "utf-16le-bom" };
  }
  if (input[0] === 0xfe && input[1] === 0xff) {
    return { text: new TextDecoder("utf-16be", { fatal: true }).decode(input.subarray(2)), encoding: "utf-16be-bom" };
  }
  const charset = declaredCharset(input, contentType);
  if (charset) {
    try {
      return { text: new TextDecoder(charset, { fatal: true }).decode(input), encoding: charset };
    } catch {
      // A wrong or unsupported declaration must not destroy the source bytes.
      // Continue with strict UTF-8 and then a reversible legacy single-byte decoder.
    }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(input), encoding: "utf-8" };
  } catch {
    try {
      return { text: new TextDecoder("windows-1252", { fatal: true }).decode(input), encoding: "windows-1252" };
    } catch {
      throw new Error("BERSA document encoding is unsupported; original bytes were preserved.");
    }
  }
}
