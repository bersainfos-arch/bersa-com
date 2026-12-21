/**
 * Browser-side OCR for BERSA-LM document extraction.
 *
 * Runs only after an operator selects a local file. It never uploads the file
 * and never makes a document trainable.
 */
import { createWorker } from "tesseract.js";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";

export interface BersaOcrOptions {
  readonly maximumBytes?: number;
  readonly maximumPdfPages?: number;
  readonly maximumImageDimension?: number;
  readonly maximumOutputCharacters?: number;
  readonly forceOcrAllPages?: boolean;
  readonly onProgress?: (progress: number, status: string) => void;
}

export interface BersaOcrResult {
  readonly text: string;
  readonly pagesScanned: number;
  readonly totalPages: number;
  readonly warnings: readonly string[];
  readonly trainingEligible: false;
}

type OcrWorker = Awaited<ReturnType<typeof createWorker>>;

// Keep Tesseract's language data and worker alive for subsequent documents.
// Recreating it on every run forces the browser to reload/reinitialize the models.
let sharedWorkerPromise: Promise<OcrWorker> | null = null;
let activeProgressCallback: BersaOcrOptions["onProgress"];
let activePageIndex = 0;
let activePageCount = 1;
let ocrQueue: Promise<void> = Promise.resolve();

function getSharedOcrWorker(): Promise<OcrWorker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = createWorker("fra+eng", 1, {
      logger: (event) => {
        if (typeof event.progress === "number") {
          const pageProgress = clampProgress(event.progress);
          const overallProgress = (activePageIndex + pageProgress) / Math.max(1, activePageCount);
          activeProgressCallback?.(clampProgress(overallProgress), event.status || "OCR en cours");
        } else if (event.status) {
          activeProgressCallback?.(0, event.status);
        }
      },
    }).catch((error) => {
      sharedWorkerPromise = null;
      throw error;
    });
  }
  return sharedWorkerPromise;
}

function clampProgress(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function mergeNativeAndOcrPageText(nativeText: string, ocrText: string): string {
  const native = nativeText.trim();
  const recognized = ocrText.trim();
  if (!native) return recognized;
  if (!recognized) return native;
  const compact = (value: string) => value.toLocaleLowerCase().replace(/[\s\p{P}]+/gu, "");
  const nativeCompact = compact(native);
  const ocrCompact = compact(recognized);
  if (nativeCompact.includes(ocrCompact)) return native;
  if (ocrCompact.includes(nativeCompact)) return recognized;
  return native + "\n" + recognized;
}

async function recognizeWithWorker(
  worker: Awaited<ReturnType<typeof createWorker>>,
  image: File | HTMLCanvasElement,
): Promise<{ text: string; confidence: number }> {
  const result = await worker.recognize(image);
  return {
    text: result.data.text.trim(),
    confidence: Number.isFinite(result.data.confidence) ? result.data.confidence : 0,
  };
}

/**
 * OCR an image or the first bounded pages of a PDF in the user's browser.
 */
async function runBersaDocumentOcrInternal(
  file: File,
  options: BersaOcrOptions = {},
): Promise<BersaOcrResult> {
  const maximumBytes = options.maximumBytes ?? 47 * 1024 * 1024;
  const maximumPdfPages = options.maximumPdfPages ?? 30_000;
  const maximumDimension = options.maximumImageDimension ?? 1600;
  const maximumOutputCharacters = options.maximumOutputCharacters ?? 10_000_000;
  if (!file || file.size <= 0 || file.size > maximumBytes) {
    throw new Error("Fichier vide ou supérieur à la limite OCR configurée.");
  }
  if (!Number.isSafeInteger(maximumPdfPages) || maximumPdfPages < 1 || maximumPdfPages > 30_000
    || !Number.isSafeInteger(maximumDimension) || maximumDimension < 800 || maximumDimension > 3000
    || !Number.isSafeInteger(maximumOutputCharacters) || maximumOutputCharacters < 200 || maximumOutputCharacters > 10_000_000) {
    throw new Error("Paramètres OCR BERSA invalides.");
  }

  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isImage = file.type.startsWith("image/") && file.type !== "image/svg+xml";
  if (!isPdf && !isImage) {
    throw new Error("Format OCR non pris en charge : choisissez un PDF ou une image.");
  }

  activeProgressCallback = options.onProgress;
  activePageIndex = 0;
  activePageCount = 1;
  options.onProgress?.(0, isImage
    ? "Préparation de l’image avant reconnaissance…"
    : "Lecture du texte PDF intégré…");

  // Load Tesseract only when actual OCR is needed. Text-based PDFs can be
  // extracted directly by PDF.js and should not pay the language-model startup
  // cost on a phone. The shared worker remains cached for later scanned pages.
  let worker: OcrWorker | null = null;
  const getWorker = async (): Promise<OcrWorker> => {
    if (!worker) worker = await getSharedOcrWorker();
    return worker;
  };

  const recognized: string[] = [];
  const warnings: string[] = [];
  let pagesScanned = 0;
  let totalPages = 0;
  let recognizedCharacters = 0;
  const shortNativePages: Array<{ pageNumber: number; text: string }> = [];
  const recognizedPageIndexes = new Map<number, number>();
  try {
    if (isImage) {
      let imageInput: File | HTMLCanvasElement = file;
      let resizedCanvas: HTMLCanvasElement | null = null;
      let bitmap: ImageBitmap | null = null;
      try {
        // Decode and downscale oversized phone photos before OCR. This cuts
        // pixel count dramatically without changing the stored original file.
        if (typeof createImageBitmap === "function") {
          bitmap = await createImageBitmap(file);
          const longestSide = Math.max(bitmap.width, bitmap.height);
          if (longestSide > maximumDimension) {
            const scale = maximumDimension / longestSide;
            resizedCanvas = document.createElement("canvas");
            resizedCanvas.width = Math.max(1, Math.round(bitmap.width * scale));
            resizedCanvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = resizedCanvas.getContext("2d", { alpha: false });
            if (!context) throw new Error("Canvas indisponible pour optimiser l’image OCR.");
            context.drawImage(bitmap, 0, 0, resizedCanvas.width, resizedCanvas.height);
            imageInput = resizedCanvas;
          }
        }
        const result = await recognizeWithWorker(await getWorker(), imageInput);
        const imageText = result.text.slice(0, maximumOutputCharacters);
        recognized.push(imageText);
        pagesScanned = 1;
        totalPages = 1;
        if (result.text.length > maximumOutputCharacters) warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
        if (result.confidence < 45) warnings.push("Confiance OCR faible : vérification visuelle indispensable.");
      } finally {
        bitmap?.close();
        if (resizedCanvas) {
          resizedCanvas.width = 1;
          resizedCanvas.height = 1;
        }
      }
    } else {
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Accept the PDF header within the first 1,024 bytes, matching the
      // server-side extractor. Some scanners prepend a short marker/BOM.
      const headerWindow = new TextDecoder("ascii").decode(bytes.subarray(0, Math.min(1024, bytes.byteLength)));
      const headerOffset = headerWindow.indexOf("%PDF-");
      if (headerOffset < 0) throw new Error("En-tête PDF introuvable dans les 1 024 premiers octets. L’original reste conservé en quarantaine.");
      // Do not strip scanner prefixes: PDF cross-reference offsets are
      // absolute from byte zero, so trimming can break valid PDFs.
      const loadingTask = pdfjs.getDocument({ data: bytes, useSystemFonts: true });
      const pdf = await loadingTask.promise;
      try {
        totalPages = pdf.numPages;
        const count = Math.min(pdf.numPages, maximumPdfPages);
        activePageCount = count;
        if (pdf.numPages > count) {
          warnings.push("OCR limité aux " + count + " premières pages sur " + pdf.numPages + ". Les pages restantes doivent être vérifiées.");
        }
        for (let pageNumber = 1; pageNumber <= count; pageNumber += 1) {
          activePageIndex = pageNumber - 1;
          options.onProgress?.(activePageIndex / count, "Préparation de la page " + pageNumber + "/" + count);
          const page = await pdf.getPage(pageNumber);
          let stopAfterCurrentPage = false;
          let pageSucceeded = false;
          try {
            let pageText = "";
            // Fast path: use the embedded PDF text layer first. Born-digital PDFs
            // do not need expensive canvas rendering and Tesseract recognition.
            const textContent = await page.getTextContent();
            const nativeText = textContent.items
              .map((item) => "str" in item && typeof item.str === "string" ? item.str : "")
              .filter(Boolean)
              .join(" ")
              .replace(/\s+/g, " ")
              .trim();
            let confidence = 100;
            if (!options.forceOcrAllPages && nativeText.length >= 500) {
              pageText = nativeText;
              if (nativeText.length < 200) shortNativePages.push({ pageNumber, text: nativeText });
              options.onProgress?.(pageNumber / count, "Texte PDF natif extrait · page " + pageNumber + "/" + count);
            } else {
              const base = page.getViewport({ scale: 1 });
              // A 1 400 px ceiling reduces mobile pixel work while preserving
              // enough detail for normal scanned documents.
              const scale = Math.max(0.5, Math.min(2.4, Math.min(2200, maximumDimension) / Math.max(base.width, base.height)));
              const viewport = page.getViewport({ scale });
              const canvas = document.createElement("canvas");
              try {
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                const context = canvas.getContext("2d", { alpha: false });
                if (!context) throw new Error("Canvas indisponible pour l’OCR PDF.");
                await page.render({ canvas, canvasContext: context, viewport }).promise;
                const result = await recognizeWithWorker(await getWorker(), canvas);
                // Preserve short native fragments (page numbers, headings,
                // footnotes) instead of discarding them when OCR is needed for
                // the scanned body of the same page. OCR sees the rendered page,
                // not the PDF text layer, so the two representations are distinct.
                pageText = [nativeText, result.text].filter(Boolean).join("\n");
                confidence = result.confidence;
              } finally {
                // Release large phone canvas backing stores even when rendering
                // or Tesseract fails on this page.
                canvas.width = 1;
                canvas.height = 1;
              }
            }
            if (pageText) {
              const labelledPageText = "[Page " + pageNumber + "]\n" + pageText;
              const separatorLength = recognized.length ? 2 : 0;
              const remainingCharacters = maximumOutputCharacters - recognizedCharacters - separatorLength;
              if (remainingCharacters <= 0) {
                warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
                stopAfterCurrentPage = true;
              } else if (labelledPageText.length > remainingCharacters) {
                recognized.push(labelledPageText.slice(0, remainingCharacters));
                recognizedCharacters += remainingCharacters + separatorLength;
                warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
                stopAfterCurrentPage = true;
              } else {
                recognizedPageIndexes.set(pageNumber, recognized.length);
                recognized.push(labelledPageText);
                recognizedCharacters += labelledPageText.length + separatorLength;
              }
            }
            if (confidence < 45) warnings.push("Confiance OCR faible à la page " + pageNumber + ".");
            pageSucceeded = true;
          } catch (error) {
            // Retry a failed page once with a fresh PDF.js page and a smaller
            // render surface. Transient canvas/Tesseract failures on mobile
            // must not permanently turn an otherwise readable PDF into a
            // partial corpus document.
            const firstDetail = error instanceof Error ? error.message.slice(0, 120) : "erreur de lecture inconnue";
            let retryPage: Awaited<ReturnType<typeof pdf.getPage>> | null = null;
            let retryCanvas: HTMLCanvasElement | null = null;
            try {
              retryPage = await pdf.getPage(pageNumber);
              const retryBase = retryPage.getViewport({ scale: 1 });
              const retryScale = Math.max(0.5, Math.min(1.6, 1600 / Math.max(retryBase.width, retryBase.height)));
              const retryViewport = retryPage.getViewport({ scale: retryScale });
              retryCanvas = document.createElement("canvas");
              retryCanvas.width = Math.ceil(retryViewport.width);
              retryCanvas.height = Math.ceil(retryViewport.height);
              const retryContext = retryCanvas.getContext("2d", { alpha: false });
              if (!retryContext) throw new Error("Canvas indisponible pendant la seconde tentative.");
              await retryPage.render({ canvas: retryCanvas, canvasContext: retryContext, viewport: retryViewport }).promise;
              const retryResult = await recognizeWithWorker(await getWorker(), retryCanvas);
              if (!retryResult.text.trim()) throw new Error("Aucun texte reconnu à la seconde tentative.");
              const labelledRetryText = "[Page " + pageNumber + "]\\n" + retryResult.text.trim();
              const separatorLength = recognized.length ? 2 : 0;
              const remainingCharacters = maximumOutputCharacters - recognizedCharacters - separatorLength;
              if (remainingCharacters <= 0) {
                warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
                stopAfterCurrentPage = true;
              } else {
                recognized.push(labelledRetryText.slice(0, remainingCharacters));
                recognizedCharacters += Math.min(labelledRetryText.length, remainingCharacters) + separatorLength;
                if (labelledRetryText.length > remainingCharacters) {
                  warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
                  stopAfterCurrentPage = true;
                }
                warnings.push("Page " + pageNumber + " récupérée après une seconde tentative OCR.");
                if (retryResult.confidence < 45) warnings.push("Confiance OCR faible à la page " + pageNumber + ".");
                pageSucceeded = true;
              }
            } catch (retryError) {
              const retryDetail = retryError instanceof Error ? retryError.message.slice(0, 120) : "erreur inconnue";
              warnings.push("Page " + pageNumber + " ignorée après deux tentatives PDF/OCR : "
                + firstDetail + " · " + retryDetail);
            } finally {
              if (retryCanvas) {
                retryCanvas.width = 1;
                retryCanvas.height = 1;
              }
              retryPage?.cleanup();
            }
          } finally {
            // PDF.js page resources are released even if extraction or OCR fails.
            page.cleanup();
          }
          if (pageSucceeded) pagesScanned += 1;
          if (stopAfterCurrentPage) break;
        }

        // A PDF can expose a short selectable-text fragment on every page.
        // Those fragments must not suppress OCR when the complete document
        // still falls below the 200-character usable-text threshold.
        if (recognizedCharacters < 200 && shortNativePages.length > 0) {
          for (const nativePage of shortNativePages) {
            activePageIndex = nativePage.pageNumber - 1;
            options.onProgress?.(activePageIndex / count, "Complément OCR de la page " + nativePage.pageNumber + "/" + count);
            const page = await pdf.getPage(nativePage.pageNumber);
            try {
              const base = page.getViewport({ scale: 1 });
              const scale = Math.max(0.5, Math.min(1.75, Math.min(1400, maximumDimension) / Math.max(base.width, base.height)));
              const viewport = page.getViewport({ scale });
              const canvas = document.createElement("canvas");
              let ocrText = "";
              try {
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                const context = canvas.getContext("2d", { alpha: false });
                if (!context) throw new Error("Canvas indisponible pour le complément OCR PDF.");
                await page.render({ canvas, canvasContext: context, viewport }).promise;
                const result = await recognizeWithWorker(await getWorker(), canvas);
                ocrText = result.text;
                if (result.confidence < 45) warnings.push("Confiance OCR faible à la page " + nativePage.pageNumber + ".");
              } finally {
                canvas.width = 1;
                canvas.height = 1;
              }
              const index = recognizedPageIndexes.get(nativePage.pageNumber);
              if (index !== undefined && ocrText.trim()) {
                const combined = "[Page " + nativePage.pageNumber + "]\n" + nativePage.text + "\n" + ocrText.trim();
                const otherLength = recognized.reduce((total, item, itemIndex) => total + (itemIndex === index ? 0 : item.length), 0)
                  + Math.max(0, recognized.length - 1) * 2;
                const remaining = Math.max(0, maximumOutputCharacters - otherLength);
                recognized[index] = combined.slice(0, remaining);
                recognizedCharacters = recognized.reduce((total, item) => total + item.length, 0)
                  + Math.max(0, recognized.length - 1) * 2;
                if (combined.length > remaining) {
                  warnings.push("OCR limité au plafond de " + maximumOutputCharacters.toLocaleString() + " caractères ; le document peut être incomplet.");
                  break;
                }
              }
            } finally {
              page.cleanup();
            }
            if (recognizedCharacters >= 200) break;
          }
        }
      } finally {
        await loadingTask.destroy();
      }
    }
  } finally {
    activeProgressCallback = undefined;
  }

  const text = recognized.join("\n\n");
  if (text.length < 20) warnings.push("Aucun texte OCR exploitable détecté. Vérifiez la qualité du fichier original.");
  options.onProgress?.(1, "Extraction du texte terminée");
  return { text, pagesScanned, totalPages, warnings, trainingEligible: false };
}


// Serialize OCR requests so one document cannot steal another document's
// progress updates or overwhelm low-memory mobile devices.
export function runBersaDocumentOcr(
  file: File,
  options: BersaOcrOptions = {},
): Promise<BersaOcrResult> {
  const task = ocrQueue.then(() => runBersaDocumentOcrInternal(file, options));
  ocrQueue = task.then(() => undefined, () => undefined);
  return task;
}
