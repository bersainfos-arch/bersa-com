/** Resolve common document MIME types when public hosts return application/octet-stream. */
export function resolveBersaDocumentMediaType(
  declaredType: string,
  sourceUrl: string,
  contentDisposition: string,
  bytes: Uint8Array,
): string {
  const declared = (String(declaredType || "").split(";")[0] ?? "").trim().toLowerCase();
  const genericBinaryTypes = new Set([
    "", "application/octet-stream", "binary/octet-stream",
    "application/zip", "application/x-zip-compressed",
  ]);
  if (!genericBinaryTypes.has(declared)) return declared;

  const filename = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
    ?? contentDisposition.match(/filename="?([^";\r\n]+)"?/i)?.[1]
    ?? "";
  const path = (() => { try { return new URL(sourceUrl).pathname; } catch { return (sourceUrl.split(/[?#]/)[0] ?? sourceUrl); } })();
  const extension = (filename || path).toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? "";

  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return "application/pdf";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";

  const byExtension: Record<string, string> = {
    html: "text/html", htm: "text/html", xhtml: "application/xhtml+xml",
    txt: "text/plain", jsonl: "text/plain", tex: "text/plain", bib: "text/plain", bibtex: "text/plain", rst: "text/plain", yaml: "text/plain", yml: "text/plain", log: "text/plain", ini: "text/plain", toml: "text/plain", sql: "text/plain", css: "text/plain", js: "text/plain", ts: "text/plain", py: "text/plain", r: "text/plain", sh: "text/plain", md: "text/markdown", markdown: "text/markdown",
    csv: "text/csv", xml: "application/xml", rtf: "application/rtf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    odt: "application/vnd.oasis.opendocument.text",
    ods: "application/vnd.oasis.opendocument.spreadsheet",
    odp: "application/vnd.oasis.opendocument.presentation",
    epub: "application/epub+zip",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    webp: "image/webp", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
    svg: "image/svg+xml",
  };
  const inferred = byExtension[extension];
  if (inferred === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    return isZip ? inferred : declared || "application/octet-stream";
  }
  return inferred || declared || "application/octet-stream";
}
