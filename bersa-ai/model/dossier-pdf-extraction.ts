/**
 * PDF text extraction for BERSA-LM corpus review.
 *
 * Uses the project's pdfjs-dist dependency. The extracted result remains
 * quarantined: PDF text is never automatically admitted to training.
 */
import type { BersaExtractedDocument } from "./dossier-document-extraction";

export interface BersaPdfTextItem {
  readonly str?: string;
  readonly hasEOL?: boolean;
}

export interface BersaPdfPage {
  getTextContent(): Promise<{ readonly items: readonly unknown[] }>;
  cleanup?(): void;
}

export interface BersaPdfDocument {
  readonly numPages: number;
  getPage(pageNumber: number): Promise<BersaPdfPage>;
  getMetadata?(): Promise<{ readonly info?: Readonly<Record<string, unknown>> }>;
  destroy?(): Promise<void> | void;
}

export interface BersaPdfParser {
  load(data: Uint8Array, options: { readonly maximumPages: number }): Promise<BersaPdfDocument>;
}

export interface BersaPdfExtractionOptions {
  readonly maximumBytes?: number;
  readonly maximumPages?: number;
  readonly maximumOutputCharacters?: number;
  readonly minimumTextCharacters?: number;
  readonly parser?: BersaPdfParser;
}

function pdfText(item: unknown): item is BersaPdfTextItem {
  return typeof item === "object" && item !== null && "str" in item
    && typeof (item as { str?: unknown }).str === "string";
}

function result(
  text: string,
  status: BersaExtractedDocument["extractionStatus"],
  warnings: readonly string[],
  pageCount?: number,
): BersaExtractedDocument {
  const normalized = text.replace(/[\u00a0\t ]+/g, " ").replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
  return {
    format: "plain-text", authors: [], text: normalized,
    characterCount: normalized.length,
    paragraphCount: normalized.split(/\n\s*\n/).filter((part) => part.trim().length >= 30).length,
    ...(typeof pageCount === "number" && Number.isSafeInteger(pageCount) && pageCount > 0 ? { pageCount } : {}),
    extractionStatus: status, trainingEligible: false, warnings,
  };
}

async function defaultPdfParser(): Promise<BersaPdfParser> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  return {
    async load(data, options) {
      const task = pdfjs.getDocument({
        data: new Uint8Array(data),
        useSystemFonts: true,
        disableFontFace: true,
        maxImageSize: 0,
        stopAtErrors: false,
        // PDF.js may use its bundled worker in supported runtimes. Callers
        // targeting restricted edge runtimes can inject a compatible parser.
      });
      const document = await task.promise;
      if (document.numPages > options.maximumPages) {
        await task.destroy();
        throw new Error("PDF page count exceeds the configured BERSA limit.");
      }
      return {
        numPages: document.numPages,
        async getPage(pageNumber) {
          const page = await document.getPage(pageNumber);
          return {
            getTextContent: () => page.getTextContent(),
            cleanup: () => page.cleanup(),
          };
        },
        getMetadata: async () => {
          const metadata = await document.getMetadata();
          return { info: metadata.info as unknown as Readonly<Record<string, unknown>> };
        },
        destroy: () => task.destroy(),
      };
    },
  };
}

/** Extract bounded text from a PDF byte stream; no OCR or rights inference. */
export async function extractBersaPdfText(
  input: Uint8Array,
  options: BersaPdfExtractionOptions = {},
): Promise<BersaExtractedDocument> {
  const maximumBytes = options.maximumBytes ?? 20_000_000;
  const maximumPages = options.maximumPages ?? 30_000;
  const maximumOutput = options.maximumOutputCharacters ?? 10_000_000;
  const minimumText = options.minimumTextCharacters ?? 200;
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1024 || maximumBytes > 50_000_000
    || !Number.isSafeInteger(maximumPages) || maximumPages < 1 || maximumPages > 30_000
    || !Number.isSafeInteger(maximumOutput) || maximumOutput < 200 || maximumOutput > 10_000_000
    || !Number.isSafeInteger(minimumText) || minimumText < 1 || minimumText > maximumOutput) {
    throw new Error("Invalid BERSA PDF extraction limits.");
  }
  if (!(input instanceof Uint8Array) || input.byteLength < 8) {
    return result("", "unsupported", ["Flux PDF absent ou trop court."]);
  }
  if (input.byteLength > maximumBytes) {
    return result("", "unsupported", ["PDF supérieur à la limite de taille autorisée."]);
  }
  // ISO 32000 permits the PDF header to appear within the first 1,024
  // bytes. Some mobile scanners prepend a small BOM or application marker;
  // normalize that prefix before handing the byte stream to PDF.js.
  const headerWindow = new TextDecoder("ascii").decode(input.subarray(0, Math.min(1024, input.byteLength)));
  const headerOffset = headerWindow.indexOf("%PDF-");
  if (headerOffset < 0) {
    return result("", "unsupported", ["Signature PDF introuvable dans les 1 024 premiers octets."]);
  }
  // Keep the original byte offsets intact. PDF cross-reference tables store
  // absolute offsets from the beginning of the file; stripping a scanner
  // prefix before parsing can invalidate an otherwise readable PDF.
  const pdfInput = input;

  const parser = options.parser ?? await defaultPdfParser();
  let document: BersaPdfDocument | undefined;
  const chunks: string[] = [];
  let title: string | undefined;
  let authors: string[] = [];
  let publicationDate: string | undefined;
  let metadataText: string | undefined;
  const warnings: string[] = [];
  let characters = 0;
  const sparseTextPages: number[] = [];
  try {
    document = await parser.load(pdfInput, { maximumPages });
    if (!Number.isSafeInteger(document.numPages) || document.numPages < 1
      || document.numPages > maximumPages) {
      throw new Error("PDF page count is invalid or exceeds the BERSA limit.");
    }
    const metadata = await document.getMetadata?.();
    const info = metadata?.info ?? {};
    title = typeof info["Title"] === "string" && info["Title"].trim() ? info["Title"].trim().slice(0, 500) : undefined;
    authors = typeof info["Author"] === "string" && info["Author"].trim()
      ? [info["Author"].trim().slice(0, 300)] : [];
    publicationDate = typeof info["CreationDate"] === "string" ? info["CreationDate"].slice(0, 100) : undefined;
    metadataText = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "Copyright", "Rights"]
      .map((key) => info[key]).filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
      .map((value) => value.slice(0, 2_000)).join("\n").slice(0, 12_000) || undefined;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const pageParts: string[] = [];
        for (const item of content.items) {
          if (!pdfText(item)) continue;
          const value = item.str?.trim();
          if (value) pageParts.push(value + (item.hasEOL ? "\n" : " "));
        }
        const pageText = pageParts.join("").trim();
        if (pageText.length < 500) sparseTextPages.push(pageNumber);
        if (pageText) {
          const remaining = maximumOutput - characters;
          if (remaining <= 0) {
            warnings.push("Texte limité au plafond configuré ; le PDF peut être incomplet.");
            break;
          }
          const accepted = pageText.slice(0, remaining);
          chunks.push(accepted);
          characters += accepted.length;
          if (accepted.length < pageText.length) {
            warnings.push("Texte limité au plafond configuré ; le PDF peut être incomplet.");
            break;
          }
        }
      } finally {
        page.cleanup?.();
      }
    }
  } catch (error) {
    return result("", "unsupported", [
      error instanceof Error ? error.message : "Échec de lecture du PDF.",
      "Aucun texte partiel n'a été conservé après une erreur de lecture.",
    ]);
  } finally {
    await document?.destroy?.();
  }

  if (sparseTextPages.length > 0) {
    warnings.push("Pages avec moins de 500 caractères de texte natif (" + sparseTextPages.slice(0, 30).join(", ")
      + (sparseTextPages.length > 30 ? ", …" : "") + ") : OCR requis pour vérifier les zones scannées.");
  }
  const text = chunks.join("\n\n");
  if (text.length < minimumText) {
    return result(text, "insufficient_text", [
      ...warnings,
      "Texte PDF insuffisant : le document peut être numérisé et nécessiter un OCR séparé.",
    ], document?.numPages);
  }
  const extracted = result(text, "extracted", warnings, document?.numPages);
  return { ...extracted, ...(title ? { title } : {}), authors,
    ...(publicationDate ? { publicationDate } : {}), ...(metadataText ? { metadataText } : {}) };
}
