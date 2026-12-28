import { describe, expect, it } from "vitest";
import {
  normalizeWriterCrop,
  cropWriterImageToAspect,
  estimateWriterBackgroundColor,
  normalizeWriterRotation,
  parseWriterCrop,
  resolveWriterImageDimension,
  resizeWriterImageWidth,
  serializeWriterCrop,
  updateWriterCropFromDrag,
  writerCropBounds,
} from "./writer-image-model";

describe("BERSA Writer image model", () => {
  it("estimates a solid background from all four edges while ignoring corner outliers", () => {
    const width = 7, height = 7;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      pixels[i * 4] = 245;
      pixels[i * 4 + 1] = 246;
      pixels[i * 4 + 2] = 247;
      pixels[i * 4 + 3] = 255;
    }
    const corners: Array<[number, number, number, number]> = [
      [0, 0, 255, 0], [6, 0, 0, 255], [0, 6, 0, 0], [6, 6, 0, 0],
    ];
    for (const [x, y, red, green] of corners) {
      const offset = (y * width + x) * 4;
      pixels[offset] = red;
      pixels[offset + 1] = green;
      pixels[offset + 2] = 0;
    }
    expect(estimateWriterBackgroundColor(pixels, width, height)).toEqual([245, 246, 247]);
    expect(estimateWriterBackgroundColor(new Uint8ClampedArray(4), 0, 1)).toBeNull();
  });

  it("normalizes invalid crop values and keeps at least ten percent visible", () => {
    expect(normalizeWriterCrop({ top: -5, right: 80, bottom: 30, left: 80 })).toEqual({
      top: 0, right: 45, bottom: 30, left: 45,
    });
    expect(normalizeWriterCrop({ top: Number.NaN, right: Infinity, bottom: -1, left: 12 })).toEqual({
      top: 0, right: 0, bottom: 0, left: 12,
    });
  });

  it("parses and serializes crop values consistently", () => {
    expect(parseWriterCrop("10,20,5,15")).toEqual({ top: 10, right: 20, bottom: 5, left: 15 });
    expect(serializeWriterCrop({ top: 10.04, right: 20, bottom: 5, left: 15 })).toBe("10,20,5,15");
  });

  it("moves all eight crop handles in the expected directions", () => {
    const initial = { top: 10, right: 10, bottom: 10, left: 10 };
    expect(updateWriterCropFromDrag(initial, "nw", 5, 6)).toEqual({ top: 16, right: 10, bottom: 10, left: 15 });
    expect(updateWriterCropFromDrag(initial, "n", 5, 6)).toEqual({ top: 16, right: 10, bottom: 10, left: 10 });
    expect(updateWriterCropFromDrag(initial, "e", 5, 6)).toEqual({ top: 10, right: 5, bottom: 10, left: 10 });
    expect(updateWriterCropFromDrag(initial, "sw", 5, 6)).toEqual({ top: 10, right: 10, bottom: 4, left: 15 });
  });

  it("never lets the crop remove the entire visible image", () => {
    const next = updateWriterCropFromDrag({ top: 0, right: 0, bottom: 0, left: 0 }, "e", -500, 0);
    expect(next.left + next.right).toBeLessThanOrEqual(90);
    expect(writerCropBounds(400, 200, next).width).toBeGreaterThanOrEqual(40);
  });

  it("crops to a requested aspect ratio without changing source dimensions", () => {
    const wide = cropWriterImageToAspect(1600, 900, { top: 0, right: 0, bottom: 0, left: 0 }, 1);
    expect(wide.left).toBeCloseTo(21.875, 2);
    expect(wide.right).toBeCloseTo(21.875, 2);
    expect(wide.top).toBe(0);
    expect(wide.bottom).toBe(0);
    const tall = cropWriterImageToAspect(900, 1600, { top: 0, right: 0, bottom: 0, left: 0 }, 1);
    expect(tall.top).toBeCloseTo(21.875, 2);
    expect(tall.bottom).toBeCloseTo(21.875, 2);
    expect(tall.left).toBe(0);
    expect(tall.right).toBe(0);
  });

  it("calculates the visible image bounds from percentages", () => {
    expect(writerCropBounds(400, 200, { top: 10, right: 20, bottom: 5, left: 15 })).toEqual({
      x: 60, y: 20, width: 260, height: 170,
    });
  });

  it("résout les dimensions importées en pourcentage et en unités physiques", () => {
    expect(resolveWriterImageDimension("50%", 600)).toBe(300);
    expect(resolveWriterImageDimension("320px", 600)).toBe(320);
    expect(resolveWriterImageDimension("2.54cm", 600)).toBeCloseTo(96, 5);
    expect(resolveWriterImageDimension("72pt", 600)).toBeCloseTo(96, 5);
    expect(resolveWriterImageDimension("auto", 600)).toBeNull();
  });

  it("reconnaît toutes les unités de dimension prises en charge sans altérer leur valeur", () => {
    expect(resolveWriterImageDimension("25.4mm", 600)).toBeCloseTo(96, 5);
    expect(resolveWriterImageDimension("1in", 600)).toBe(96);
    expect(resolveWriterImageDimension("6pc", 600)).toBe(96);
    expect(resolveWriterImageDimension("6rem", 600, 16)).toBe(96);
    expect(resolveWriterImageDimension("6em", 600, 16)).toBe(96);
    expect(resolveWriterImageDimension("75%", 600)).toBe(450);
  });

  it("refuse les dimensions nulles, négatives, infinies ou les unités non prises en charge", () => {
    for (const value of ["0px", "-12px", "120%", "12vw", "auto", "", Number.NaN, Infinity, 0, -1]) {
      expect(resolveWriterImageDimension(value, 600)).toBeNull();
    }
  });

  it("normalizes rotation and clamps image width", () => {
    expect(normalizeWriterRotation(450)).toBe(90);
    expect(normalizeWriterRotation(-90)).toBe(270);
    expect(resizeWriterImageWidth(300, 40)).toBe(340);
    expect(resizeWriterImageWidth(50, -500)).toBe(40);
  });
});
