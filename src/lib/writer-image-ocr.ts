/**
 * OCR local à BERSA Writer pour le Scanner.
 * Le fichier reste dans le navigateur et n'est transmis à aucun service.
 */
import { createWorker } from "tesseract.js";

export async function recognizeWriterImage(file: File, maximumImageDimension = 1400): Promise<string> {
  if (!file || !file.type.startsWith("image/") || file.type === "image/svg+xml") {
    throw new Error("Sélectionnez une image prise en charge.");
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error("Image vide ou supérieure à 10 Mo.");
  }
  if (!Number.isSafeInteger(maximumImageDimension) || maximumImageDimension < 800 || maximumImageDimension > 3000) {
    throw new Error("Dimension OCR invalide.");
  }

  let input: File | HTMLCanvasElement = file;
  let canvas: HTMLCanvasElement | null = null;
  let bitmap: ImageBitmap | null = null;
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file);
      const longestSide = Math.max(bitmap.width, bitmap.height);
      if (longestSide > maximumImageDimension) {
        const scale = maximumImageDimension / longestSide;
        canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas indisponible pour préparer l’image.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        input = canvas;
      }
    }
    worker = await createWorker("fra+eng");
    const result = await worker.recognize(input);
    return result.data.text.trim();
  } finally {
    bitmap?.close();
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    if (worker) await worker.terminate();
  }
}
