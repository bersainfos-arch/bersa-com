export type WriterCrop = Readonly<{
  top: number;
  right: number;
  bottom: number;
  left: number;
}>;

export type WriterCropHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export type WriterCropBounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export const EMPTY_WRITER_CROP: WriterCrop = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

const MAX_SIDE_CROP = 90;
const MIN_VISIBLE_PERCENT = 10;

function finitePercent(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(MAX_SIDE_CROP, parsed)) : 0;
}

export function normalizeWriterCrop(value: Partial<WriterCrop> | null | undefined): WriterCrop {
  let top = finitePercent(value?.top);
  let right = finitePercent(value?.right);
  let bottom = finitePercent(value?.bottom);
  let left = finitePercent(value?.left);

  if (left + right > 100 - MIN_VISIBLE_PERCENT) {
    const scale = (100 - MIN_VISIBLE_PERCENT) / (left + right);
    left *= scale;
    right *= scale;
  }
  if (top + bottom > 100 - MIN_VISIBLE_PERCENT) {
    const scale = (100 - MIN_VISIBLE_PERCENT) / (top + bottom);
    top *= scale;
    bottom *= scale;
  }
  return { top, right, bottom, left };
}

export function parseWriterCrop(value: unknown): WriterCrop {
  if (typeof value !== "string") return normalizeWriterCrop(value as Partial<WriterCrop> | null);
  const [top = 0, right = 0, bottom = 0, left = 0] = value.split(",").map(Number);
  return normalizeWriterCrop({ top, right, bottom, left });
}

export function serializeWriterCrop(value: Partial<WriterCrop>): string {
  const crop = normalizeWriterCrop(value);
  return [crop.top, crop.right, crop.bottom, crop.left].map(part => Math.round(part * 10) / 10).join(",");
}

export function updateWriterCropFromDrag(
  initial: WriterCrop,
  handle: WriterCropHandle,
  deltaXPercent: number,
  deltaYPercent: number,
): WriterCrop {
  const crop = { ...normalizeWriterCrop(initial) };
  const dx = Number.isFinite(deltaXPercent) ? deltaXPercent : 0;
  const dy = Number.isFinite(deltaYPercent) ? deltaYPercent : 0;
  if (handle.includes("w")) crop.left += dx;
  if (handle.includes("e")) crop.right -= dx;
  if (handle.includes("n")) crop.top += dy;
  if (handle.includes("s")) crop.bottom -= dy;
  return normalizeWriterCrop(crop);
}

export function cropWriterImageToAspect(width: number, height: number, cropValue: WriterCrop, targetRatio: number): WriterCrop {
  const crop = normalizeWriterCrop(cropValue);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isFinite(targetRatio) || targetRatio <= 0) return crop;
  let { top, right, bottom, left } = crop;
  const sourceRatio = width / height;
  const visibleWidth = 1 - (left + right) / 100;
  const visibleHeight = 1 - (top + bottom) / 100;
  const visibleRatio = sourceRatio * visibleWidth / visibleHeight;
  if (visibleRatio > targetRatio) {
    const targetWidth = targetRatio * visibleHeight / sourceRatio;
    const nextTotal = Math.max(left + right, Math.min(90, (1 - targetWidth) * 100));
    const extra = nextTotal - left - right;
    left += extra / 2;
    right += extra / 2;
  } else if (visibleRatio < targetRatio) {
    const targetHeight = sourceRatio * visibleWidth / targetRatio;
    const nextTotal = Math.max(top + bottom, Math.min(90, (1 - targetHeight) * 100));
    const extra = nextTotal - top - bottom;
    top += extra / 2;
    bottom += extra / 2;
  }
  return normalizeWriterCrop({ top, right, bottom, left });
}

export function writerCropBounds(width: number, height: number, cropValue: WriterCrop): WriterCropBounds {
  const crop = normalizeWriterCrop(cropValue);
  const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
  const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
  return {
    x: safeWidth * crop.left / 100,
    y: safeHeight * crop.top / 100,
    width: safeWidth * (100 - crop.left - crop.right) / 100,
    height: safeHeight * (100 - crop.top - crop.bottom) / 100,
  };
}

export function normalizeWriterRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  return ((Math.round(degrees / 90) * 90) % 360 + 360) % 360;
}

/** Renvoie les facteurs de symétrie horizontale et verticale d'une image Writer. */
export function writerImageFlipScale(flipH: boolean, flipV: boolean): [number, number] {
  return [flipH ? -1 : 1, flipV ? -1 : 1];
}

/** Normalise les effets CSS utilisables par le canvas d’export PDF. */
export function writerImageCanvasEffects(filter: unknown, opacity: unknown): { filter: string; alpha: number } {
  const cssFilter = typeof filter === "string" && filter.trim() ? filter.trim() : "none";
  const parsedOpacity = typeof opacity === "number" ? opacity : Number(opacity);
  const alpha = Number.isFinite(parsedOpacity) ? Math.max(0, Math.min(1, parsedOpacity)) : 1;
  return { filter: cssFilter, alpha };
}


export function resizeWriterImageWidth(currentWidth: number, delta: number, minWidth = 40, maxWidth = 2400): number {
  const width = Number.isFinite(currentWidth) ? currentWidth : minWidth;
  const change = Number.isFinite(delta) ? delta : 0;
  return Math.max(minWidth, Math.min(maxWidth, width + change));
}

/** Lit une dimension d'image provenant d'un attribut HTML ou d'un style CSS sûr.
 * Les valeurs numériques restent en pixels ; les unités CSS courantes sont conservées.
 */
export function parseWriterImageDimension(value: unknown): number | string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }
  const match = raw.match(/^(\d+(?:\.\d+)?)(px|%|cm|mm|in|pt|pc|rem|em)$/i);
  if (!match) return null;
  const numeric = Number(match[1]);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  if (match[2] === "%" && numeric > 100) return null;
  return raw;
}
/** Convertit une dimension importée en pixels d’affichage, en tenant compte
 * des pourcentages relatifs au papier et des unités physiques usuelles.
 */
export function resolveWriterImageDimension(value: unknown, referencePx: number, fontSizePx = 16): number | null {
  const parsed = parseWriterImageDimension(value);
  if (parsed == null) return null;
  if (typeof parsed === "number") return parsed;
  const match = parsed.match(/^(\d+(?:\.\d+)?)(px|%|cm|mm|in|pt|pc|rem|em)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  const factors: Record<string, number> = {
    px: 1,
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    in: 96,
    pt: 96 / 72,
    pc: 16,
    rem: fontSizePx,
    em: fontSizePx,
  };
  const result = unit === "%" ? referencePx * amount / 100 : amount * (factors[unit] || 1);
  return Number.isFinite(result) && result > 0 ? result : null;
}



/** Estime la couleur du fond à partir de points répartis sur les quatre bords.
 * La médiane par canal résiste mieux qu'une moyenne des quatre coins aux
 * objets, ombres et pixels aberrants présents au bord d'une photo.
 */
export function estimateWriterBackgroundColor(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): [number, number, number] | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || pixels.length < width * height * 4) return null;
  const samples: Array<[number, number, number]> = [];
  const count = Math.min(32, Math.max(width, height));
  const read = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    if (pixels[offset + 3]! < 16) return;
    samples.push([pixels[offset]!, pixels[offset + 1]!, pixels[offset + 2]!]);
  };
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const x = Math.round(t * (width - 1));
    const y = Math.round(t * (height - 1));
    read(x, 0);
    read(x, height - 1);
    read(0, y);
    read(width - 1, y);
  }
  if (!samples.length) return null;
  const median = (channel: 0 | 1 | 2) => {
    const values = samples.map(sample => sample[channel]).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle]! : Math.round((values[middle - 1]! + values[middle]!) / 2);
  };
  return [median(0), median(1), median(2)];
}
