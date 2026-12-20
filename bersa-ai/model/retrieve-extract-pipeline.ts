/**
 * End-to-end quarantined retrieval and extraction pipeline.
 * It produces review material only; rights approval and corpus admission remain
 * separate, explicit operations.
 */
import { retrieveBersaDocument, type BersaTrustedEgress, type BersaControlledFetchOptions } from "./controlled-document-retrieval";
import { extractBersaDocumentText, type BersaDocumentExtractionOptions } from "./dossier-document-extraction";
import { extractBersaPdfText, type BersaPdfExtractionOptions } from "./dossier-pdf-extraction";
import type { BersaExtractedDocument } from "./dossier-document-extraction";
import { decodeBersaDocumentBytes } from "./document-byte-decoding";

export interface BersaRetrieveExtractOptions extends BersaControlledFetchOptions {
  readonly text?: BersaDocumentExtractionOptions;
  readonly pdf?: BersaPdfExtractionOptions;
}

export interface BersaQuarantinedDocument {
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly retrievedAt: string;
  readonly extraction: BersaExtractedDocument;
  readonly trainingEligible: false;
}

function isTextual(mediaType: string): boolean {
  return mediaType === "text/html" || mediaType === "application/xhtml+xml"
    || mediaType === "application/xml" || mediaType === "text/xml"
    || mediaType === "text/plain" || mediaType === "text/csv"
    || mediaType === "text/markdown" || mediaType === "text/tab-separated-values"
    || mediaType === "application/json";
}

/** Retrieve and extract a document without granting training rights. */
export async function retrieveAndExtractBersaDocument(
  url: string,
  transport: BersaTrustedEgress,
  options: BersaRetrieveExtractOptions,
): Promise<BersaQuarantinedDocument> {
  const retrieved = await retrieveBersaDocument(url, transport, options);
  let extraction: BersaExtractedDocument;
  if (retrieved.mediaType === "application/pdf") {
    extraction = await extractBersaPdfText(retrieved.bytes, options.pdf);
  } else if (retrieved.mediaType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const mammoth = await import("mammoth");
    const docx = await mammoth.extractRawText({ buffer: retrieved.bytes as never });
    extraction = extractBersaDocumentText(docx.value, "text/plain", options.text);
    if (docx.messages.length) {
      extraction = { ...extraction, warnings: [...extraction.warnings, ...docx.messages.map((item) => "DOCX : " + item.message)] };
    }
  } else if (isTextual(retrieved.mediaType)) {
    const decoded = decodeBersaDocumentBytes(retrieved.bytes, retrieved.sourceContentType || retrieved.mediaType);
    extraction = extractBersaDocumentText(decoded.text, retrieved.mediaType, options.text);
    if (decoded.encoding !== "utf-8") {
      extraction = { ...extraction, warnings: [...extraction.warnings, "Encodage source détecté : " + decoded.encoding + "."] };
    }
  } else {
    throw new Error("Unsupported BERSA document media type.");
  }
  return {
    requestedUrl: retrieved.requestedUrl,
    finalUrl: retrieved.finalUrl,
    mediaType: retrieved.mediaType,
    byteLength: retrieved.byteLength,
    retrievedAt: retrieved.retrievedAt,
    extraction,
    trainingEligible: false,
  };
}
