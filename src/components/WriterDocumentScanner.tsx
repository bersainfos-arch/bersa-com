import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  Camera, Images, Files, Scan, Crop, Maximize, RotateCw, ScanLine, Eraser,
  Sun, Contrast, WandSparkles, Palette, FileImage, RefreshCw, Languages,
  Copy, FilePenLine, FilePlus, CopyPlus, Trash2, FileText, Download, Save,
  Share2, ChevronLeft, ChevronRight, ArrowUp, ArrowDown,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { Document, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { toast } from "sonner";

type ScanPage = { id: string; name: string; dataUrl: string; originalDataUrl: string };
type ScanLanguage = "fra" | "eng" | "fra+eng" | "spa" | "deu" | "por";
export type ScannerPaperFormat = "a4" | "a3" | "letter" | "legal";
type ScannerImageMode = "fit" | "fill" | "free";
export type ScannerFilterMode = "original" | "color" | "magic" | "grayscale" | "blackWhite" | "whiteboard";
const SCANNER_FILTERS: { value: ScannerFilterMode; label: string }[] = [
  { value: "original", label: "Original" }, { value: "color", label: "Couleur" },
  { value: "magic", label: "Auto" }, { value: "grayscale", label: "Gris" },
  { value: "blackWhite", label: "Noir & blanc" }, { value: "whiteboard", label: "Tableau blanc" },
];
const PAPER_FORMATS: Record<ScannerPaperFormat, { label: string; width: number; height: number; docxWidth: number; docxHeight: number }> = {
  a4: { label: "A4", width: 210, height: 297, docxWidth: 11906, docxHeight: 16838 },
  a3: { label: "A3", width: 297, height: 420, docxWidth: 16838, docxHeight: 23811 },
  letter: { label: "Letter", width: 215.9, height: 279.4, docxWidth: 12240, docxHeight: 15840 },
  legal: { label: "Legal", width: 215.9, height: 355.6, docxWidth: 12240, docxHeight: 20160 },
};

const LANGUAGES: { value: ScanLanguage; label: string }[] = [
  { value: "fra+eng", label: "Français + anglais" },
  { value: "fra", label: "Français" },
  { value: "eng", label: "Anglais" },
  { value: "spa", label: "Espagnol" },
  { value: "deu", label: "Allemand" },
  { value: "por", label: "Portugais" },
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image illisible"));
    image.src = src;
  });
}

export function applyScannerFilterPixels(pixels: Uint8ClampedArray, mode: ScannerFilterMode, strength = 55): Uint8ClampedArray {
  if (mode === "original") return pixels;
  const amount = Math.max(0, Math.min(100, Number.isFinite(strength) ? strength : 55)) / 100;
  const luminance = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
  let threshold = 128;
  if (mode === "blackWhite") {
    const histogram = new Array<number>(256).fill(0);
    let total = 0, sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const y = Math.max(0, Math.min(255, Math.round(luminance(pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0))));
      histogram[y] = (histogram[y] ?? 0) + 1; total += 1; sum += y;
    }
    let backgroundWeight = 0, backgroundSum = 0, maxVariance = -1;
    for (let value = 0; value < 256; value += 1) {
      backgroundWeight += histogram[value] ?? 0;
      if (!backgroundWeight) continue;
      const foregroundWeight = total - backgroundWeight;
      if (!foregroundWeight) break;
      backgroundSum += value * (histogram[value] ?? 0);
      const meanBackground = backgroundSum / backgroundWeight;
      const meanForeground = (sum - backgroundSum) / foregroundWeight;
      const variance = backgroundWeight * foregroundWeight * (meanBackground - meanForeground) ** 2;
      if (variance > maxVariance) { maxVariance = variance; threshold = value; }
    }
    threshold = Math.max(40, Math.min(220, threshold + Math.round((amount - 0.5) * 80)));
  }
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] ?? 0, g = pixels[i + 1] ?? 0, b = pixels[i + 2] ?? 0;
    const y = luminance(r, g, b);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), saturation = max - min;
    if (mode === "grayscale") {
      pixels[i] = pixels[i + 1] = pixels[i + 2] = y;
    } else if (mode === "blackWhite") {
      const value = y > threshold ? 255 : 0;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
    } else if (mode === "color" || (mode === "whiteboard" && saturation >= 38)) {
      const factor = 1 + amount * (mode === "color" ? 0.18 : 0.2);
      pixels[i] = Math.max(0, Math.min(255, y + (r - y) * factor));
      pixels[i + 1] = Math.max(0, Math.min(255, y + (g - y) * factor));
      pixels[i + 2] = Math.max(0, Math.min(255, y + (b - y) * factor));
    } else if (mode === "magic") {
      const factor = 1.04 + amount * 0.28;
      const lift = y > 155 && saturation < 42 ? (y - 155) / 100 * (4 + amount * 14) : 0;
      pixels[i] = Math.max(0, Math.min(255, (r - 128) * factor + 128 + lift));
      pixels[i + 1] = Math.max(0, Math.min(255, (g - 128) * factor + 128 + lift));
      pixels[i + 2] = Math.max(0, Math.min(255, (b - 128) * factor + 128 + lift));
    } else if (mode === "whiteboard") {
      const white = y > 205 ? 255 : Math.min(255, y + (255 - y) * amount * 0.72);
      pixels[i] = pixels[i + 1] = pixels[i + 2] = white;
    }
  }
  return pixels;
}

async function renderScannerFilter(src: string, mode: ScannerFilterMode, strength: number): Promise<string> {
  if (mode === "original") return src;
  const image = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas indisponible");
  context.drawImage(image, 0, 0);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  applyScannerFilterPixels(frame.data, mode, strength);
  context.putImageData(frame, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.94);
}

async function readCompressedScanFile(file: File): Promise<ScanPage> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas indisponible");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    return { id: crypto.randomUUID(), name: file.name || "Page", dataUrl, originalDataUrl: dataUrl };
  } finally { URL.revokeObjectURL(url); }
}

async function transformPage(page: ScanPage, action: "rotate" | "gray" | "clean" | "enhance" | "sepia" | "crop", crop?: { top: number; right: number; bottom: number; left: number }): Promise<string> {
  const image = await loadImage(page.dataUrl);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas indisponible");
  const rotation = action === "rotate" ? 90 : 0;
  const cropBox = crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const sx = Math.round(image.width * cropBox.left / 100);
  const sy = Math.round(image.height * cropBox.top / 100);
  const sw = Math.max(1, image.width - sx - Math.round(image.width * cropBox.right / 100));
  const sh = Math.max(1, image.height - sy - Math.round(image.height * cropBox.bottom / 100));
  canvas.width = rotation ? sh : sw;
  canvas.height = rotation ? sw : sh;
  ctx.save();
  if (rotation) {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(image, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
  } else {
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  ctx.restore();
  if (action === "gray" || action === "clean" || action === "enhance" || action === "sepia") {
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = frame.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i] ?? 0, g = pixels[i + 1] ?? 0, b = pixels[i + 2] ?? 0;
      if (action === "gray" || action === "clean" || action === "enhance") {
        let y = 0.299 * r + 0.587 * g + 0.114 * b;
        if (action === "clean") y = y > 170 ? 255 : y < 90 ? 0 : y;
        if (action === "enhance") y = Math.max(0, Math.min(255, (y - 128) * 1.22 + 138));
        pixels[i] = pixels[i + 1] = pixels[i + 2] = y;
      } else {
        pixels[i] = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
        pixels[i + 1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
        pixels[i + 2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
      }
    }
    ctx.putImageData(frame, 0, 0);
  }
  return canvas.toDataURL("image/jpeg", 0.92);
}

async function detectDocumentBounds(page: ScanPage): Promise<{ top: number; right: number; bottom: number; left: number } | null> {
  const image = await loadImage(page.dataUrl);
  const canvas = document.createElement("canvas");
  const width = Math.min(500, image.width);
  const scale = width / image.width;
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width: w, height: h } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const sample = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
  };
  const corner = (sample(2, 2) + sample(w - 3, 2) + sample(2, h - 3) + sample(w - 3, h - 3)) / 4;
  const threshold = Math.max(18, Math.min(65, Math.abs(corner - 150) * 0.35 + 22));
  let minX = w, minY = h, maxX = -1, maxY = -1;
  const step = Math.max(1, Math.floor(Math.min(w, h) / 250));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    if (Math.abs(sample(x, y) - corner) > threshold) {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  const padX = Math.round(w * 0.012), padY = Math.round(h * 0.012);
  minX = Math.max(0, minX - padX); minY = Math.max(0, minY - padY);
  maxX = Math.min(w - 1, maxX + padX); maxY = Math.min(h - 1, maxY + padY);
  return {
    left: Math.max(0, Math.round(minX / w * 100)),
    top: Math.max(0, Math.round(minY / h * 100)),
    right: Math.max(0, Math.round((w - maxX) / w * 100)),
    bottom: Math.max(0, Math.round((h - maxY) / h * 100)),
  };
}


export function isSupportedScannerImage(file: Pick<File, "type" | "name">): boolean {
  const supportedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (supportedMimeTypes.has(file.type.toLowerCase())) return true;
  // Certains sélecteurs Android renvoient un type MIME vide : l’extension sert alors de secours.
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

export type ScannerCropMargins = { top: number; right: number; bottom: number; left: number };
export type ScannerCropCorner = "topLeft" | "topRight" | "bottomRight" | "bottomLeft";

export function updateScannerCropFromCorner(crop: ScannerCropMargins, corner: ScannerCropCorner, x: number, y: number): ScannerCropMargins {
  const px = Math.max(0, Math.min(100, Number.isFinite(x) ? x : 0));
  const py = Math.max(0, Math.min(100, Number.isFinite(y) ? y : 0));
  if (corner === "topLeft") return { ...crop, left: Math.min(px, 90 - crop.right), top: Math.min(py, 90 - crop.bottom) };
  if (corner === "topRight") return { ...crop, right: Math.min(100 - px, 90 - crop.left), top: Math.min(py, 90 - crop.bottom) };
  if (corner === "bottomRight") return { ...crop, right: Math.min(100 - px, 90 - crop.left), bottom: Math.min(100 - py, 90 - crop.top) };
  return { ...crop, left: Math.min(px, 90 - crop.right), bottom: Math.min(100 - py, 90 - crop.top) };
}

export type ScannerPerspectivePoint = { x: number; y: number };
export type ScannerPerspectiveCorners = { topLeft: ScannerPerspectivePoint; topRight: ScannerPerspectivePoint; bottomRight: ScannerPerspectivePoint; bottomLeft: ScannerPerspectivePoint };

export function mapScannerPerspectivePoint(corners: ScannerPerspectiveCorners, u: number, v: number, width: number, height: number): ScannerPerspectivePoint {
  const { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } = corners;
  return {
    x: ((1-u)*(1-v)*tl.x + u*(1-v)*tr.x + u*v*br.x + (1-u)*v*bl.x) * width / 100,
    y: ((1-u)*(1-v)*tl.y + u*(1-v)*tr.y + u*v*br.y + (1-u)*v*bl.y) * height / 100,
  };
}

function drawWarpTriangle(ctx: CanvasRenderingContext2D, image: HTMLImageElement, source: [ScannerPerspectivePoint, ScannerPerspectivePoint, ScannerPerspectivePoint], destination: [ScannerPerspectivePoint, ScannerPerspectivePoint, ScannerPerspectivePoint]) {
  const [s0,s1,s2] = source, [d0,d1,d2] = destination;
  const denominator = s0.x*(s1.y-s2.y) + s1.x*(s2.y-s0.y) + s2.x*(s0.y-s1.y);
  if (Math.abs(denominator) < 0.0001) return;
  const a = (d0.x*(s1.y-s2.y) + d1.x*(s2.y-s0.y) + d2.x*(s0.y-s1.y)) / denominator;
  const c = (d0.x*(s2.x-s1.x) + d1.x*(s0.x-s2.x) + d2.x*(s1.x-s0.x)) / denominator;
  const e = (d0.x*(s1.x*s2.y-s2.x*s1.y) + d1.x*(s2.x*s0.y-s0.x*s2.y) + d2.x*(s0.x*s1.y-s1.x*s0.y)) / denominator;
  const b = (d0.y*(s1.y-s2.y) + d1.y*(s2.y-s0.y) + d2.y*(s0.y-s1.y)) / denominator;
  const d = (d0.y*(s2.x-s1.x) + d1.y*(s0.x-s2.x) + d2.y*(s1.x-s0.x)) / denominator;
  const f = (d0.y*(s1.x*s2.y-s2.x*s1.y) + d1.y*(s2.x*s0.y-s0.x*s2.y) + d2.y*(s0.x*s1.y-s1.x*s0.y)) / denominator;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(d0.x,d0.y); ctx.lineTo(d1.x,d1.y); ctx.lineTo(d2.x,d2.y); ctx.closePath(); ctx.clip();
  ctx.setTransform(a,b,c,d,e,f); ctx.drawImage(image,0,0); ctx.restore();
}

async function applyPerspectiveTransform(page: ScanPage, corners: ScannerPerspectiveCorners): Promise<string> {
  const image = await loadImage(page.dataUrl);
  const length = (p: ScannerPerspectivePoint, q: ScannerPerspectivePoint) => Math.hypot((q.x-p.x)*image.width/100,(q.y-p.y)*image.height/100);
  const horizontal = (length(corners.topLeft,corners.topRight)+length(corners.bottomLeft,corners.bottomRight))/2;
  const vertical = (length(corners.topLeft,corners.bottomLeft)+length(corners.topRight,corners.bottomRight))/2;
  const scale = Math.min(1,1800/Math.max(horizontal,vertical));
  const width=Math.max(1,Math.round(horizontal*scale)), height=Math.max(1,Math.round(vertical*scale));
  const canvas=document.createElement("canvas"); canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext("2d"); if(!ctx) throw new Error("Canvas indisponible");
  ctx.fillStyle="#fff"; ctx.fillRect(0,0,width,height);
  const grid=10;
  for(let row=0;row<grid;row++) for(let col=0;col<grid;col++) {
    const u0=col/grid,u1=(col+1)/grid,v0=row/grid,v1=(row+1)/grid;
    const s00=mapScannerPerspectivePoint(corners,u0,v0,image.width,image.height),s10=mapScannerPerspectivePoint(corners,u1,v0,image.width,image.height);
    const s01=mapScannerPerspectivePoint(corners,u0,v1,image.width,image.height),s11=mapScannerPerspectivePoint(corners,u1,v1,image.width,image.height);
    const d00={x:u0*width,y:v0*height},d10={x:u1*width,y:v0*height},d01={x:u0*width,y:v1*height},d11={x:u1*width,y:v1*height};
    drawWarpTriangle(ctx,image,[s00,s10,s11],[d00,d10,d11]);
    drawWarpTriangle(ctx,image,[s00,s11,s01],[d00,d11,d01]);
  }
  return canvas.toDataURL("image/jpeg",0.92);
}

export function isValidScannerPerspectiveCorners(c: ScannerPerspectiveCorners): boolean {
  const points=[c.topLeft,c.topRight,c.bottomRight,c.bottomLeft];
  if(points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>100||p.y<0||p.y>100)) return false;
  const cross=points.map((p,i)=>{const n=points[(i+1)%4]!,m=points[(i+2)%4]!;return (n.x-p.x)*(m.y-n.y)-(n.y-p.y)*(m.x-n.x);});
  return cross.every(v=>v>0)||cross.every(v=>v<0);
}

async function renderPageOnPaper(page: ScanPage, paperFormat: ScannerPaperFormat, imageMode: ScannerImageMode, freeZoom: number, freeX: number, freeY: number): Promise<string> {
  const image = await loadImage(page.dataUrl);
  const paper = PAPER_FORMATS[paperFormat];
  const base = 1600;
  const scale = base / Math.max(paper.width, paper.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(paper.width * scale));
  canvas.height = Math.max(1, Math.round(paper.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponible");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const fit = Math.min(canvas.width / image.width, canvas.height / image.height);
  const cover = Math.max(canvas.width / image.width, canvas.height / image.height);
  const drawScale = imageMode === "fill" ? cover : fit * (imageMode === "free" ? freeZoom / 100 : 1);
  const drawWidth = image.width * drawScale;
  const drawHeight = image.height * drawScale;
  const offsetX = (canvas.width - drawWidth) / 2 + (imageMode === "free" ? freeX / 100 * canvas.width : 0);
  const offsetY = (canvas.height - drawHeight) / 2 + (imageMode === "free" ? freeY / 100 * canvas.height : 0);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, canvas.width, canvas.height); ctx.clip();
  ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
  ctx.restore();
  return canvas.toDataURL("image/jpeg", 0.92);
}

async function renderScannerPreviewForExport(
  dataUrl: string,
  margins: ScannerCropMargins,
  applyCrop: boolean,
  brightness: number,
  contrast: number,
): Promise<string> {
  const image = await loadImage(dataUrl);
  const left = applyCrop ? Math.max(0, Math.min(90, margins.left)) : 0;
  const right = applyCrop ? Math.max(0, Math.min(90, margins.right)) : 0;
  const top = applyCrop ? Math.max(0, Math.min(90, margins.top)) : 0;
  const bottom = applyCrop ? Math.max(0, Math.min(90, margins.bottom)) : 0;
  if (left + right >= 90 || top + bottom >= 90) {
    throw new Error("Recadrage invalide : conservez au moins 10 % de l’image.");
  }
  const sx = Math.round(image.width * left / 100);
  const sy = Math.round(image.height * top / 100);
  const sw = Math.max(1, Math.round(image.width * (100 - left - right) / 100));
  const sh = Math.max(1, Math.round(image.height * (100 - top - bottom) / 100));
  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas indisponible pour préparer le scan.");
  context.filter = "brightness(" + brightness + "%) contrast(" + contrast + "%)";
  context.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvas.toDataURL("image/jpeg", 0.94);
}

async function buildScanPdf(pages: ScanPage[], recognizedText = "", paperFormat: ScannerPaperFormat = "a4", imageMode: ScannerImageMode = "fit", freeZoom = 100, freeX = 0, freeY = 0): Promise<Blob> {
  const firstData = await renderPageOnPaper(pages[0]!, paperFormat, imageMode, freeZoom, freeX, freeY);
  const first = await loadImage(firstData);
  const paper = PAPER_FORMATS[paperFormat];
  const pdf = new jsPDF({ orientation: first.width > first.height ? "landscape" : "portrait", unit: "mm", format: paperFormat, compress: true });
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!page) continue;
    const pageData = index === 0 ? firstData : await renderPageOnPaper(page, paperFormat, imageMode, freeZoom, freeX, freeY);
    const image = index === 0 ? first : await loadImage(pageData);
    const landscape = image.width > image.height;
    if (index) pdf.addPage(paperFormat, landscape ? "landscape" : "portrait");
    const width = landscape ? paper.height : paper.width, height = landscape ? paper.width : paper.height;
    const ratio = Math.min(width / image.width, height / image.height);
    const drawW = image.width * ratio, drawH = image.height * ratio;
    pdf.addImage(pageData, "JPEG", (width - drawW) / 2, (height - drawH) / 2, drawW, drawH, undefined, "FAST");
  }
  if (recognizedText.trim()) {
    pdf.addPage(paperFormat, "portrait");
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    const lines = pdf.splitTextToSize(recognizedText, 180);
    let y = 18;
    for (const line of lines) {
      if (y > paper.height - 17) { pdf.addPage(paperFormat, "portrait"); y = 18; }
      pdf.text(line, 15, y);
      y += 5;
    }
  }
  return pdf.output("blob");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Keep the object URL alive long enough for Android browsers to begin the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

function openScanDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("bersa-writer-scanner", 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("documents")) request.result.createObjectStore("documents");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Stockage indisponible"));
  });
}

async function persistScanPages(pages: ScanPage[], text: string) {
  const db = await openScanDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("documents", "readwrite");
      tx.objectStore("documents").put({ pages, text, savedAt: new Date().toISOString() }, "last-scan");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Échec de sauvegarde"));
      tx.onabort = () => reject(tx.error ?? new Error("Sauvegarde annulée"));
    });
  } finally { db.close(); }
}

async function restoreScanPages(): Promise<{ pages: ScanPage[]; text: string } | null> {
  const db = await openScanDatabase();
  try {
    const value = await new Promise<{ pages: ScanPage[]; text: string } | undefined>((resolve, reject) => {
      const request = db.transaction("documents", "readonly").objectStore("documents").get("last-scan");
      request.onsuccess = () => resolve(request.result as { pages: ScanPage[]; text: string } | undefined);
      request.onerror = () => reject(request.error ?? new Error("Lecture impossible"));
    });
    return value?.pages?.length ? value : null;
  } finally { db.close(); }
}

export function WriterDocumentScanner({ editor }: { editor: Editor }) {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [paperFormat, setPaperFormat] = useState<ScannerPaperFormat>("a4");
  const [imageMode, setImageMode] = useState<ScannerImageMode>("fit");
  const [freeZoom, setFreeZoom] = useState(100);
  const [freeX, setFreeX] = useState(0);
  const [freeY, setFreeY] = useState(0);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [scanText, setScanText] = useState("");
  const [language, setLanguage] = useState<ScanLanguage>("fra+eng");
  const [crop, setCrop] = useState({ top: 0, right: 0, bottom: 0, left: 0 });
  const [showCrop, setShowCrop] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [filterMode, setFilterMode] = useState<ScannerFilterMode>("original");
  const [filterStrength, setFilterStrength] = useState(55);
  const [filterPreview, setFilterPreview] = useState<string | null>(null);
  const [cropFocus, setCropFocus] = useState({ x: 50, y: 50 });
  const [straightenAngle, setStraightenAngle] = useState(0);
  const [showPerspective, setShowPerspective] = useState(false);
  const [perspectiveCorners, setScannerPerspectiveCorners] = useState<ScannerPerspectiveCorners>({ topLeft: { x: 3, y: 3 }, topRight: { x: 97, y: 3 }, bottomRight: { x: 97, y: 97 }, bottomLeft: { x: 3, y: 97 } });
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const multiRef = useRef<HTMLInputElement>(null);
  const draggingPerspectiveCorner = useRef<keyof ScannerPerspectiveCorners | null>(null);
  const draggingCropCorner = useRef<ScannerCropCorner | null>(null);
  const current = pages[active];
  useEffect(() => {
    let cancelled = false;
    void restoreScanPages().then(saved => {
      if (!cancelled && saved) {
        setPages(saved.pages);
        setScanText(saved.text || "");
        toast.info("Dernier scan local restauré.");
      }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  const title = useMemo(() => current?.name.replace(/\.[^.]+$/, "") || "Scan_BERSA", [current]);
  useEffect(() => {
    let cancelled = false;
    if (!current || filterMode === "original") { setFilterPreview(null); return; }
    void renderScannerFilter(current.dataUrl, filterMode, filterStrength)
      .then(preview => { if (!cancelled) setFilterPreview(preview); })
      .catch(() => { if (!cancelled) setFilterPreview(null); });
    return () => { cancelled = true; };
  }, [current?.dataUrl, filterMode, filterStrength]);

  const resetPagePreview = () => {
    setCrop({ top: 0, right: 0, bottom: 0, left: 0 });
    setShowCrop(false);
    setBrightness(100);
    setContrast(100);
    setFilterMode("original");
    setFilterPreview(null);
    setFilterStrength(55);
    setStraightenAngle(0);
    setShowPerspective(false);
    setScannerPerspectiveCorners({
      topLeft: { x: 3, y: 3 },
      topRight: { x: 97, y: 3 },
      bottomRight: { x: 97, y: 97 },
      bottomLeft: { x: 3, y: 97 },
    });
  };

  const commitCurrentPreview = async (): Promise<ScanPage | null> => {
    if (!current) return null;
    if (filterMode === "original" && !showCrop && brightness === 100 && contrast === 100) return current;
    let dataUrl = filterMode === "original"
      ? current.dataUrl
      : await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
    if (showCrop || brightness !== 100 || contrast !== 100) {
      dataUrl = await renderScannerPreviewForExport(dataUrl, crop, showCrop, brightness, contrast);
    }
    return { ...current, dataUrl };
  };

  const selectPage = async (target: number) => {
    if (target < 0 || target >= pages.length || target === active || busy) return;
    setBusy(true);
    try {
      const committed = await commitCurrentPreview();
      if (committed) setPages(previous => previous.map(page => page.id === committed.id ? committed : page));
      setActive(target);
      resetPagePreview();
    } catch {
      toast.error("Impossible d’enregistrer les réglages de la page avant de changer de page.");
    } finally {
      setBusy(false);
    }
  };

  const addFiles = async (files: FileList | File[]) => {
    const incoming = Array.from(files).filter(isSupportedScannerImage);
    if (!incoming.length) { toast.error("Format non pris en charge. Choisissez une image JPG, PNG ou WebP."); return; }
    if (incoming.length > 10 || incoming.some(file => file.size > 10 * 1024 * 1024) || incoming.reduce((total, file) => total + file.size, 0) > 60 * 1024 * 1024) {
      toast.error("Limite mobile : 10 pages par import, 10 Mo par image et 60 Mo au total."); return;
    }
    setBusy(true);
    try {
      const committed = await commitCurrentPreview();
      if (committed) setPages(previous => previous.map(page => page.id === committed.id ? committed : page));
      const loaded: ScanPage[] = [];
      for (const file of incoming) loaded.push(await readCompressedScanFile(file));
      setPages(previous => [...previous, ...loaded]);
      setActive(pages.length);
      setScanText("");
      resetPagePreview();
      setImageMode("fit"); setFreeZoom(100); setFreeX(0); setFreeY(0);
      toast.success(loaded.length > 1 ? loaded.length + " pages ajoutées." : "Image ajoutée au Scanner.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import impossible.");
    } finally { setBusy(false); }
  };

  const replaceCurrent = (next: ScanPage) => setPages(previous => previous.map((page, index) => index === active ? next : page));
  const apply = async (action: "rotate" | "gray" | "clean" | "enhance" | "sepia" | "crop") => {
    if (!current) { toast.info("Ajoutez d’abord une page."); return; }
    if (action === "crop" && (crop.top + crop.bottom >= 90 || crop.left + crop.right >= 90)) {
      toast.error("Conservez au moins 10 % de l’image visible."); return;
    }
    setBusy(true);
    try {
      const sourceDataUrl = filterMode === "original" ? current.dataUrl : await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
      const dataUrl = await transformPage({ ...current, dataUrl: sourceDataUrl }, action, action === "crop" ? crop : undefined);
      replaceCurrent({ ...current, dataUrl });
      setScanText("");
      setBrightness(100); setContrast(100);
      setFilterMode("original"); setFilterPreview(null);
      if (action === "crop") { setCrop({ top: 0, right: 0, bottom: 0, left: 0 }); setShowCrop(false); }
      toast.success("Modification appliquée à la page.");
    } catch { toast.error("Le traitement de l’image a échoué."); }
    finally { setBusy(false); }
  };

  const applySelectedFilter = async () => {
    if (!current || filterMode === "original") return;
    setBusy(true);
    try {
      const dataUrl = await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
      replaceCurrent({ ...current, dataUrl });
      setFilterMode("original"); setFilterPreview(null); setScanText("");
      toast.success("Filtre appliqué au document. L’original reste restaurable.");
    } catch { toast.error("Impossible d’appliquer ce filtre."); }
    finally { setBusy(false); }
  };

  const runOcr = async () => {
    if (!current) { toast.info("Ajoutez d’abord une page."); return; }
    setBusy(true); setScanText("");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(language);
      try {
        const results: string[] = [];
        for (let index = 0; index < pages.length; index += 1) {
          const page = pages[index];
          if (!page) continue;
          const result = await worker.recognize(page.dataUrl);
          const value = result.data.text.trim();
          if (value) results.push(pages.length > 1 ? "Page " + (index + 1) + "\n" + value : value);
        }
        setScanText(results.join("\n\n"));
        if (results.length) toast.success("Reconnaissance terminée. Vérifiez le texte avant insertion." );
        else toast.info("Aucun texte lisible détecté.");
      } finally { await worker.terminate(); }
    } catch (error) {
      console.error("Scanner OCR failed", error);
      toast.error("OCR indisponible. Vérifiez la connexion et réessayez.");
    } finally { setBusy(false); }
  };

  const applyAdjustments = async () => {
    if (!current) return;
    setBusy(true);
    try {
      const sourceDataUrl = filterMode === "original" ? current.dataUrl : await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
      const image = await loadImage(sourceDataUrl);
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponible");
      context.filter = "brightness(" + brightness + "%) contrast(" + contrast + "%)";
      context.drawImage(image, 0, 0);
      replaceCurrent({ ...current, dataUrl: canvas.toDataURL("image/jpeg", 0.92) });
      setFilterMode("original"); setFilterPreview(null);
      setScanText("");
      setBrightness(100); setContrast(100);
      toast.success("Luminosité et contraste appliqués.");
    } catch { toast.error("Réglage de l’image impossible."); }
    finally { setBusy(false); }
  };

  const applyPerspective = async () => {
    if (!current) return;
    if (!isValidScannerPerspectiveCorners(perspectiveCorners)) { toast.error("Les quatre coins doivent former un quadrilatère convexe."); return; }
    setBusy(true);
    try {
      const sourceDataUrl = filterMode === "original" ? current.dataUrl : await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
      const dataUrl = await applyPerspectiveTransform({ ...current, dataUrl: sourceDataUrl }, perspectiveCorners);
      replaceCurrent({ ...current, dataUrl });
      setFilterMode("original"); setFilterPreview(null);
      setScanText("");
      setShowPerspective(false);
      setScannerPerspectiveCorners({ topLeft: { x: 3, y: 3 }, topRight: { x: 97, y: 3 }, bottomRight: { x: 97, y: 97 }, bottomLeft: { x: 3, y: 97 } });
      toast.success("Correction de perspective appliquée.");
    } catch { toast.error("Correction de perspective impossible."); }
    finally { setBusy(false); }
  };

  const straighten = async () => {
    if (!current || straightenAngle === 0) return;
    setBusy(true);
    try {
      const sourceDataUrl = filterMode === "original" ? current.dataUrl : await renderScannerFilter(current.dataUrl, filterMode, filterStrength);
      const image = await loadImage(sourceDataUrl);
      const radians = straightenAngle * Math.PI / 180;
      const width = Math.ceil(Math.abs(image.width * Math.cos(radians)) + Math.abs(image.height * Math.sin(radians)));
      const height = Math.ceil(Math.abs(image.height * Math.cos(radians)) + Math.abs(image.width * Math.sin(radians)));
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponible");
      context.translate(width / 2, height / 2);
      context.rotate(radians);
      context.drawImage(image, -image.width / 2, -image.height / 2);
      replaceCurrent({ ...current, dataUrl: canvas.toDataURL("image/jpeg", 0.92) });
      setScanText("");
      setStraightenAngle(0);
      toast.success("Redressement appliqué.");
    } catch { toast.error("Redressement impossible."); }
    finally { setBusy(false); }
  };

  const restoreOriginal = () => {
    if (!current) return;
    replaceCurrent({ ...current, dataUrl: current.originalDataUrl });
    setFilterMode("original"); setFilterPreview(null);
    setScanText("");
    setBrightness(100); setContrast(100);
    toast.success("Image originale restaurée.");
  };

  const saveLocal = async () => {
    if (!pages.length) { toast.info("Aucune page à enregistrer."); return; }
    try { const exportPages = await preparePagesForExport(); await persistScanPages(exportPages, scanText); toast.success("Document enregistré localement sur cet appareil."); }
    catch { toast.error("Stockage local indisponible ou espace insuffisant."); }
  };

  const preparePagesForExport = async (): Promise<ScanPage[]> => {
    if (!pages.length) return [];
    return Promise.all(pages.map(async (page) => {
      if (page.id !== current?.id) return page;
      let dataUrl = filterMode === "original"
        ? page.dataUrl
        : await renderScannerFilter(page.dataUrl, filterMode, filterStrength);
      if (showCrop || brightness !== 100 || contrast !== 100) {
        dataUrl = await renderScannerPreviewForExport(
          dataUrl, crop, showCrop, brightness, contrast,
        );
      }
      return { ...page, dataUrl };
    }));
  };

  const exportPdf = async () => {
    if (!pages.length) { toast.info("Ajoutez d’abord une page."); return; }
    setBusy(true);
    try {
      const exportPages = await preparePagesForExport();
      const blob = await buildScanPdf(exportPages, scanText, paperFormat, imageMode, freeZoom, freeX, freeY);
      downloadBlob(blob, title + ".pdf");
      toast.success("PDF téléchargé.");
    } catch { toast.error("Création du PDF impossible."); }
    finally { setBusy(false); }
  };

  const exportWord = async () => {
    if (!pages.length) { toast.info("Ajoutez d’abord une page."); return; }
    setBusy(true);
    try {
      const children: Paragraph[] = [];
      const exportPages = await preparePagesForExport();
      for (let index = 0; index < exportPages.length; index += 1) {
        const page = exportPages[index];
        if (!page) continue;
        const renderedPage = await renderPageOnPaper(page, paperFormat, imageMode, freeZoom, freeX, freeY);
        const image = await loadImage(renderedPage);
        const ratio = Math.min(540 / image.width, 760 / image.height);
        const response = await fetch(renderedPage);
        const bytes = new Uint8Array(await response.arrayBuffer());
        children.push(new Paragraph({ pageBreakBefore: index > 0, children: [new ImageRun({ data: bytes, type: "jpg", transformation: { width: Math.max(1, Math.round(image.width * ratio)), height: Math.max(1, Math.round(image.height * ratio)) } })] }));
      }
      if (scanText.trim()) {
        children.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: "Texte reconnu et modifiable", bold: true, size: 28 })] }));
        for (const line of scanText.split(/\r?\n/)) children.push(new Paragraph({ children: [new TextRun({ text: line || " " })] }));
      }
      const paper = PAPER_FORMATS[paperFormat];
      const blob = await Packer.toBlob(new Document({ sections: [{ properties: { page: { size: { width: paper.docxWidth, height: paper.docxHeight } } }, children }] }));
      downloadBlob(blob, title + ".docx");
      toast.success("Document Word téléchargé.");
    } catch { toast.error("Création du document Word impossible."); }
    finally { setBusy(false); }
  };

  const exportText = () => {
    if (!scanText.trim()) { toast.info("Lancez d’abord la reconnaissance du texte."); return; }
    downloadBlob(new Blob([scanText], { type: "text/plain;charset=utf-8" }), title + ".txt");
    toast.success("Fichier TXT téléchargé.");
  };

  const share = async () => {
    if (!pages.length) { toast.info("Ajoutez d’abord une page."); return; }
    try {
      const exportPages = await preparePagesForExport();
      const blob = await buildScanPdf(exportPages, scanText, paperFormat, imageMode, freeZoom, freeX, freeY);
      const file = new File([blob], title + ".pdf", { type: "application/pdf" });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ title, text: scanText || "Document numérisé avec BERSA Writer", files: [file] });
      } else {
        downloadBlob(blob, title + ".pdf");
        toast.info("Le partage de fichiers n’est pas disponible ici : le PDF a été téléchargé.");
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") toast.error("Partage impossible sur cet appareil.");
    }
  };

  const openInWriter = async () => {
    if (!pages.length) { toast.info("Ajoutez d’abord une page à numériser."); return; }
    setBusy(true);
    try {
      const writerContent: Array<Record<string, unknown>> = [];
      for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];
        if (!page) continue;
        let source = page;
        if (page.id === current?.id) {
          let sourceDataUrl = filterMode === "original"
            ? page.dataUrl
            : await renderScannerFilter(page.dataUrl, filterMode, filterStrength);
          if (showCrop || brightness !== 100 || contrast !== 100) {
            sourceDataUrl = await renderScannerPreviewForExport(
              sourceDataUrl, crop, showCrop, brightness, contrast,
            );
          }
          source = { ...page, dataUrl: sourceDataUrl };
        }
        const renderedPage = await renderPageOnPaper(source, paperFormat, imageMode, freeZoom, freeX, freeY);
        if (index > 0) writerContent.push({ type: "pageBreak" });
        writerContent.push({
          type: "image",
          attrs: {
            src: renderedPage,
            alt: "Page numérisée " + (index + 1) + " — " + page.name,
            title: page.name,
            width: "100%",
          },
        });
      }
      if (scanText.trim()) {
        writerContent.push({ type: "pageBreak" });
        writerContent.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Texte reconnu — modifiable" }] });
        for (const line of scanText.split(/\r?\n/)) {
          writerContent.push({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] });
        }
      }
      const inserted = editor.chain().focus().insertContent(writerContent).run();
      if (!inserted) throw new Error("Writer n’a pas accepté le document numérisé.");
      toast.success(pages.length > 1
        ? pages.length + " pages ouvertes dans BERSA Writer."
        : "Document ouvert dans BERSA Writer.");
    } catch (error) {
      console.error("Scanner to Writer insertion failed", error);
      toast.error(error instanceof Error ? error.message : "Impossible d’ouvrir le scan dans Writer.");
    } finally {
      setBusy(false);
    }
  };

  const movePage = async (direction: -1 | 1) => {
    const target = active + direction;
    if (target < 0 || target >= pages.length || busy) return;
    setBusy(true);
    try {
      const committed = await commitCurrentPreview();
      setPages(previous => {
        const next = [...previous];
        if (committed) {
          const index = next.findIndex(page => page.id === committed.id);
          if (index >= 0) next[index] = committed;
        }
        [next[active], next[target]] = [next[target]!, next[active]!];
        return next;
      });
      setScanText("");
      setActive(target);
      resetPagePreview();
    } catch {
      toast.error("Impossible de conserver les réglages avant de déplacer la page.");
    } finally {
      setBusy(false);
    }
  };

  const duplicateCurrentPage = async () => {
    if (!current || busy) return;
    setBusy(true);
    try {
      const committed = await commitCurrentPreview();
      if (!committed) return;
      const copy: ScanPage = {
        ...committed,
        id: crypto.randomUUID(),
        name: committed.name.replace(/(\.[^.]+)$/, " — copie$1"),
      };
      setPages(previous => {
        const next = previous.map(page => page.id === committed.id ? committed : page);
        return [...next.slice(0, active + 1), copy, ...next.slice(active + 1)];
      });
      setScanText("");
      setActive(active + 1);
      resetPagePreview();
      toast.success("Page dupliquée avec ses réglages.");
    } catch {
      toast.error("Impossible de conserver les réglages avant de dupliquer la page.");
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || !current;
  return (
    <div className="writer-mobile-panel-content writer-mobile-scan-panel" aria-label="Scanner">
      <input ref={cameraRef} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" capture="environment" aria-label="Photographier un document" className="sr-only" onChange={event => { if (event.target.files?.length) void addFiles(event.target.files); event.target.value = ""; }} />
      <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Choisir des images dans la galerie" className="sr-only" onChange={event => { if (event.target.files?.length) void addFiles(event.target.files); event.target.value = ""; }} />
      <input ref={multiRef} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple aria-label="Sélectionner plusieurs pages à scanner" className="sr-only" onChange={event => { if (event.target.files?.length) addFiles(event.target.files); event.target.value = ""; }} />

      <section className="writer-fit-group" aria-label="Capture et numérisation">
        <h4>1. Capture et numérisation</h4>
        <div className="writer-fit-tool-grid writer-fit-three">
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()}><Camera /><span>Photographier</span></button>
          <button type="button" disabled={busy} onClick={() => galleryRef.current?.click()}><Images /><span>Galerie</span></button>
          <button type="button" disabled={busy} onClick={() => multiRef.current?.click()}><Files /><span>Pages multiples</span></button>
        </div>
        <div className="writer-mobile-scan-status" role="status">{pages.length} page(s) · {current ? "Page " + (active + 1) + " sélectionnée" : "Aucune page importée"}</div>
        {current && <>
          <div className="writer-scan-paper-toolbar" aria-label="Format et disposition du papier">
            <label>Format du papier
              <select value={paperFormat} onChange={event => setPaperFormat(event.target.value as ScannerPaperFormat)}>
                {Object.entries(PAPER_FORMATS).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
              </select>
            </label>
            <div className="writer-scan-image-modes" role="group" aria-label="Disposition de l’image">
              <button type="button" className={imageMode === "fit" ? "active" : ""} onClick={() => setImageMode("fit")}>Ajuster</button>
              <button type="button" className={imageMode === "fill" ? "active" : ""} onClick={() => setImageMode("fill")}>Remplir</button>
              <button type="button" className={imageMode === "free" ? "active" : ""} onClick={() => setImageMode("free")}>Libre</button>
            </div>
          </div>
          <div className="writer-scan-preview-wrap">
          <div className="writer-scan-paper-stage">
            <div className={"writer-scan-paper writer-scan-paper-" + paperFormat} style={{ aspectRatio: PAPER_FORMATS[paperFormat].width + " / " + PAPER_FORMATS[paperFormat].height }}>
              <img src={filterPreview || current.dataUrl} alt={"Document sur papier " + PAPER_FORMATS[paperFormat].label + " · " + current.name} className={"writer-scan-preview writer-scan-preview-" + imageMode} style={{ objectFit: imageMode === "fill" ? "cover" : "contain", filter: "brightness(" + brightness + "%) contrast(" + contrast + "%)", clipPath: showCrop ? "inset(" + crop.top + "% " + crop.right + "% " + crop.bottom + "% " + crop.left + "%)" : undefined, transform: imageMode === "free" ? "translate(" + freeX + "%, " + freeY + "%) scale(" + freeZoom / 100 + ")" : undefined }} />
            </div>
          </div>
          {imageMode === "free" && <div className="writer-scan-free-controls" aria-label="Position et taille de l’image">
            <label>Zoom · {freeZoom}%<input type="range" min="50" max="200" step="5" value={freeZoom} onChange={event => setFreeZoom(Number(event.target.value))} /></label>
            <label>Horizontal · {freeX}%<input type="range" min="-50" max="50" step="1" value={freeX} onChange={event => setFreeX(Number(event.target.value))} /></label>
            <label>Vertical · {freeY}%<input type="range" min="-50" max="50" step="1" value={freeY} onChange={event => setFreeY(Number(event.target.value))} /></label>
            <button type="button" onClick={() => { setFreeZoom(100); setFreeX(0); setFreeY(0); }}>Réinitialiser la position</button>
          </div>}
          {showCrop && <svg className="writer-scan-perspective-overlay writer-scan-crop-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Déplacer les coins du recadrage"
            onPointerMove={event => {
              const corner = draggingCropCorner.current;
              if (!corner) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100));
              const y = Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100));
              setCrop(previous => updateScannerCropFromCorner(previous, corner, x, y));
              setCropFocus({ x, y });
            }}
            onPointerUp={event => { draggingCropCorner.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
            onPointerCancel={() => { draggingCropCorner.current = null; }}>
            <polygon points={crop.left + "," + crop.top + " " + (100 - crop.right) + "," + crop.top + " " + (100 - crop.right) + "," + (100 - crop.bottom) + " " + crop.left + "," + (100 - crop.bottom)} />
            {([{ key: "topLeft", x: crop.left, y: crop.top, label: "Haut gauche" }, { key: "topRight", x: 100 - crop.right, y: crop.top, label: "Haut droite" }, { key: "bottomRight", x: 100 - crop.right, y: 100 - crop.bottom, label: "Bas droite" }, { key: "bottomLeft", x: crop.left, y: 100 - crop.bottom, label: "Bas gauche" }] as const).map(({ key, x, y, label }) =>
              <circle key={key} data-corner={key} cx={x} cy={y} r="3.2" aria-label={label}
                onPointerDown={event => { event.preventDefault(); draggingCropCorner.current = key; event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId); }} />)}
          </svg>}
          {showCrop && <div className="writer-scan-crop-magnifier" style={{ backgroundImage: "url(" + JSON.stringify(current.dataUrl) + ")", backgroundPosition: cropFocus.x + "% " + cropFocus.y + "%", left: "clamp(0px, calc(" + cropFocus.x + "% - 44px), calc(100% - 88px))", top: "clamp(0px, calc(" + cropFocus.y + "% - 116px), calc(100% - 88px))" }} aria-label="Loupe de précision du recadrage"><span>Loupe</span></div>}
          {showPerspective && <svg className="writer-scan-perspective-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" role="group" aria-label="Déplacer les quatre coins du document"
            onPointerMove={event => {
              const corner = draggingPerspectiveCorner.current;
              if (!corner) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(100, (event.clientX - rect.left) / rect.width * 100));
              const y = Math.max(0, Math.min(100, (event.clientY - rect.top) / rect.height * 100));
              setScannerPerspectiveCorners(previous => ({ ...previous, [corner]: { x, y } }));
            }}
            onPointerUp={event => { draggingPerspectiveCorner.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
            onPointerCancel={() => { draggingPerspectiveCorner.current = null; }}>
            <polygon points={[perspectiveCorners.topLeft, perspectiveCorners.topRight, perspectiveCorners.bottomRight, perspectiveCorners.bottomLeft].map(point => point.x + "," + point.y).join(" ")} />
            {([{ key: "topLeft", label: "Haut gauche" }, { key: "topRight", label: "Haut droite" }, { key: "bottomRight", label: "Bas droite" }, { key: "bottomLeft", label: "Bas gauche" }] as const).map(({ key, label }) =>
              <circle key={key} data-corner={key} cx={perspectiveCorners[key].x} cy={perspectiveCorners[key].y} r="2.8" aria-label={label}
                onPointerDown={event => { event.preventDefault(); draggingPerspectiveCorner.current = key; event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId); }} />)}
          </svg>}
          </div>
        </>}
      </section>

      <section className="writer-fit-group" aria-label="Détection et correction">
        <h4>2. Détection et correction</h4>
        <div className="writer-fit-tool-grid writer-fit-three">
          <button type="button" disabled={disabled} onClick={async () => { if (!current) return; setBusy(true); try { const bounds = await detectDocumentBounds(current); if (!bounds) { toast.info("Bords non détectés avec certitude. Utilisez le recadrage manuel."); return; } setCrop(bounds); setScannerPerspectiveCorners({ topLeft: { x: bounds.left, y: bounds.top }, topRight: { x: 100 - bounds.right, y: bounds.top }, bottomRight: { x: 100 - bounds.right, y: 100 - bounds.bottom }, bottomLeft: { x: bounds.left, y: 100 - bounds.bottom } }); setShowCrop(true); setShowPerspective(false); toast.success("Contours estimés. Vérifiez les coins avant toute correction."); } catch { toast.error("Détection des bords impossible."); } finally { setBusy(false); } }}><Scan /><span>Détecter les bords</span></button>
          <button type="button" disabled={disabled} onClick={() => { setShowCrop(value => !value); setShowPerspective(false); }}><Crop /><span>Recadrer</span></button>
          <button type="button" disabled={disabled} onClick={() => { setShowPerspective(value => !value); setShowCrop(false); }}><Maximize /><span>Perspective</span></button>
          <button type="button" disabled={disabled} onClick={() => void apply("rotate")}><RotateCw /><span>Rotation</span></button>
          <button type="button" disabled={disabled || straightenAngle === 0} onClick={() => void straighten()}><ScanLine /><span>Redresser</span></button>
          <button type="button" disabled={disabled} onClick={() => void apply("clean")}><Eraser /><span>Nettoyer</span></button>
        </div>
        {current && <label className="writer-scan-angle">Angle de redressement · {straightenAngle}°
          <input type="range" min="-10" max="10" step="0.5" value={straightenAngle} onChange={event => setStraightenAngle(Number(event.target.value))} />
        </label>}
        {showPerspective && current && <div className="writer-scan-perspective">
          <p>Ajustez les quatre coins du document (coordonnées en %).</p>
          {([{ key: "topLeft", label: "Haut gauche" }, { key: "topRight", label: "Haut droite" }, { key: "bottomRight", label: "Bas droite" }, { key: "bottomLeft", label: "Bas gauche" }] as const).map(({ key, label }) => <div className="writer-scan-perspective-point" key={key}><strong>{label}</strong><label>X <input type="number" min="0" max="100" value={perspectiveCorners[key].x} onChange={event => setScannerPerspectiveCorners(previous => ({ ...previous, [key]: { ...previous[key], x: Math.max(0, Math.min(100, Number(event.target.value) || 0)) } }))} /></label><label>Y <input type="number" min="0" max="100" value={perspectiveCorners[key].y} onChange={event => setScannerPerspectiveCorners(previous => ({ ...previous, [key]: { ...previous[key], y: Math.max(0, Math.min(100, Number(event.target.value) || 0)) } }))} /></label></div>)}
          <button type="button" disabled={busy} onClick={() => void applyPerspective()}>Appliquer la perspective</button>
        </div>}
        {showCrop && current && <div className="writer-scan-crop-controls">
          <p>Recadrage manuel · aperçu immédiat. Ajustez les marges puis appliquez.</p>
          {(["top", "right", "bottom", "left"] as const).map(side => <label key={side}>{({ top: "Haut", right: "Droite", bottom: "Bas", left: "Gauche" })[side]}<input type="number" min="0" max="90" inputMode="numeric" value={crop[side]} onChange={event => setCrop(previous => ({ ...previous, [side]: Math.max(0, Math.min(90, Number(event.target.value) || 0)) }))} /></label>)}
          <button type="button" disabled={busy} onClick={() => void apply("crop")}>Appliquer le recadrage</button>
        </div>}
      </section>

      <section className="writer-fit-group" aria-label="Amélioration de l’image">
        <h4>3. Amélioration de l’image</h4>
        <div className="writer-scan-adjust">
          <label>Luminosité · {brightness}%<input type="range" min="50" max="160" value={brightness} disabled={disabled} onChange={event => setBrightness(Number(event.target.value))} /></label>
          <label>Contraste · {contrast}%<input type="range" min="50" max="200" value={contrast} disabled={disabled} onChange={event => setContrast(Number(event.target.value))} /></label>
        </div>
        <div className="writer-scan-filter-panel" aria-label="Filtres de document">
          <div className="writer-scan-filter-options" role="group" aria-label="Mode de couleur du document">
            {SCANNER_FILTERS.map(filter => <button key={filter.value} type="button" disabled={disabled} aria-pressed={filterMode === filter.value} className={filterMode === filter.value ? "active" : ""} onClick={() => setFilterMode(filter.value)}>{filter.label}</button>)}
          </div>
          {filterMode !== "original" && <label className="writer-scan-filter-strength">Intensité · {filterStrength}%
            <input type="range" min="0" max="100" step="5" value={filterStrength} disabled={disabled} onChange={event => setFilterStrength(Number(event.target.value))} />
          </label>}
          <div className="writer-fit-tool-grid writer-fit-three">
            <button type="button" disabled={disabled || filterMode === "original"} onClick={() => void applySelectedFilter()}><Palette /><span>Appliquer le filtre</span></button>
            <button type="button" disabled={disabled || (brightness === 100 && contrast === 100)} onClick={() => void applyAdjustments()}><Sun /><span>Appliquer lumière</span></button>
            <button type="button" disabled={disabled} onClick={() => { setFilterMode("original"); setFilterPreview(null); setBrightness(100); setContrast(100); toast.success("Aperçu original restauré."); }}><RefreshCw /><span>Annuler aperçu</span></button>
            <button type="button" disabled={disabled} onClick={() => void apply("enhance")}><WandSparkles /><span>Améliorer</span></button>
            <button type="button" disabled={disabled} onClick={() => void apply("clean")}><Contrast /><span>Contraste texte</span></button>
            <button type="button" disabled={!current} onClick={restoreOriginal}><FileImage /><span>Restaurer original</span></button>
          </div>
        </div>
      </section>

      <section className="writer-fit-group" aria-label="Reconnaissance et extraction">
        <h4>4. Reconnaissance et extraction</h4>
        <label className="writer-scan-language">Langue<select value={language} onChange={event => setLanguage(event.target.value as ScanLanguage)} disabled={busy}>{LANGUAGES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <div className="writer-fit-tool-grid writer-fit-three">
          <button type="button" disabled={disabled} onClick={() => void runOcr()}><Languages /><span>OCR / Texte</span></button>
          <button type="button" disabled={!scanText.trim()} onClick={async () => { try { await navigator.clipboard.writeText(scanText); toast.success("Texte copié."); } catch { toast.error("Copie impossible sur cet appareil."); } }}><Copy /><span>Copier texte</span></button>
          <button type="button" disabled={!scanText.trim()} onClick={() => document.getElementById("writer-scan-text")?.focus()}><FilePenLine /><span>Modifier texte</span></button>
          <button type="button" disabled={!scanText.trim()} onClick={() => { const blocks = scanText.split(/\r?\n/).map(line => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })); editor.chain().focus().insertContent(blocks).run(); toast.success("Texte inséré dans Writer."); }}><FilePlus /><span>Insérer dans Writer</span></button>
        </div>
        <textarea id="writer-scan-text" aria-label="Texte reconnu" className="writer-scan-textarea" rows={5} value={scanText} onChange={event => setScanText(event.target.value)} placeholder="Le texte reconnu apparaîtra ici. Vous pourrez le corriger avant de l’insérer." />
      </section>

      <section className="writer-fit-group" aria-label="Gestion des pages">
        <h4>5. Gestion des pages</h4>
        <div className="writer-fit-tool-grid writer-fit-three">
          <button type="button" disabled={!current || active === 0} onClick={() => void movePage(-1)}><ArrowUp /><span>Réorganiser</span></button>
          <button type="button" disabled={!current || active === pages.length - 1} onClick={() => void movePage(1)}><ArrowDown /><span>Descendre</span></button>
          <button type="button" disabled={disabled} onClick={() => void duplicateCurrentPage()}><CopyPlus /><span>Dupliquer</span></button>
          <button type="button" disabled={disabled} onClick={() => { setPages(previous => previous.filter((_, index) => index !== active)); setActive(Math.max(0, active - 1)); setScanText(""); resetPagePreview(); toast.success("Page supprimée."); }}><Trash2 /><span>Supprimer</span></button>
        </div>
        {pages.length > 0 && <div className="writer-scan-page-list">{pages.map((page, index) => <button type="button" key={page.id} className={index === active ? "selected" : ""} onClick={() => void selectPage(index)} disabled={busy}><img src={page.dataUrl} alt="" /><span>Page {index + 1}</span></button>)}</div>}
      </section>

      <section className="writer-fit-group" aria-label="Enregistrement et exportation">
        <h4>6. Enregistrement et exportation</h4>
        <div className="writer-fit-tool-grid writer-fit-three">
          <button type="button" disabled={disabled} onClick={() => void openInWriter()} aria-label="Ouvrir le document scanné dans BERSA Writer"><FileImage /><span>Ouvrir le scan dans Writer</span></button>
          <button type="button" disabled={disabled} onClick={() => void exportPdf()}><FileText /><span>PDF</span></button>
          <button type="button" disabled={disabled} onClick={() => void exportWord()}><FileText /><span>Word</span></button>
          <button type="button" disabled={!scanText.trim()} onClick={exportText}><FileText /><span>TXT</span></button>
          <button type="button" disabled={disabled} onClick={() => void exportPdf()}><Download /><span>Télécharger</span></button>
          <button type="button" disabled={disabled} onClick={() => void saveLocal()}><Save /><span>Enregistrer sur l’appareil</span></button>
          <button type="button" disabled={disabled} onClick={() => void share()}><Share2 /><span>Partager</span></button>
        </div>
        {busy && <p className="writer-mobile-panel-note" role="status">Traitement en cours… Gardez le panneau ouvert.</p>}
      </section>
    </div>
  );
}
