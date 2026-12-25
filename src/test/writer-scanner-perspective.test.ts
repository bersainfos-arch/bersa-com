import { describe, expect, it } from "vitest";
import {
  isValidScannerPerspectiveCorners,
  isSupportedScannerImage,
  mapScannerPerspectivePoint,\n  updateScannerCropFromCorner,
  type ScannerPerspectiveCorners,
} from "@/components/WriterDocumentScanner";

const rectangle: ScannerPerspectiveCorners = {
  topLeft: { x: 10, y: 10 },
  topRight: { x: 90, y: 10 },
  bottomRight: { x: 90, y: 90 },
  bottomLeft: { x: 10, y: 90 },
};

describe("correction de perspective du Scanner", () => {
  it("accepte un quadrilatère rectangulaire valide", () => {
    expect(isValidScannerPerspectiveCorners(rectangle)).toBe(true);
  });

  it("calcule correctement le centre d'un document rectangulaire", () => {
    expect(mapScannerPerspectivePoint(rectangle, 0.5, 0.5, 1000, 2000)).toEqual({ x: 500, y: 1000 });
  });

  it("interpole les quatre coins et le centre d'un trapèze", () => {
    const trapezoid: ScannerPerspectiveCorners = {
      topLeft: { x: 20, y: 10 },
      topRight: { x: 80, y: 10 },
      bottomRight: { x: 95, y: 90 },
      bottomLeft: { x: 5, y: 90 },
    };
    expect(mapScannerPerspectivePoint(trapezoid, 0, 0, 1000, 1000)).toEqual({ x: 200, y: 100 });
    expect(mapScannerPerspectivePoint(trapezoid, 1, 1, 1000, 1000)).toEqual({ x: 950, y: 900 });
    expect(mapScannerPerspectivePoint(trapezoid, 0.5, 0.5, 1000, 1000)).toEqual({ x: 500, y: 500 });
    expect(isValidScannerPerspectiveCorners(trapezoid)).toBe(true);
  });

  it("refuse les coins croisés ou les quadrilatères concaves", () => {
    expect(isValidScannerPerspectiveCorners({
      topLeft: { x: 10, y: 10 }, topRight: { x: 90, y: 90 },
      bottomRight: { x: 90, y: 10 }, bottomLeft: { x: 10, y: 90 },
    })).toBe(false);
    expect(isValidScannerPerspectiveCorners({
      topLeft: { x: 10, y: 10 }, topRight: { x: 90, y: 10 },
      bottomRight: { x: 40, y: 40 }, bottomLeft: { x: 10, y: 90 },
    })).toBe(false);
  });
});

describe("formats d’image acceptés par le Scanner", () => {
  it("accepte JPG, PNG et WebP par type MIME", () => {
    expect(isSupportedScannerImage({ type: "image/jpeg", name: "photo" })).toBe(true);
    expect(isSupportedScannerImage({ type: "image/png", name: "photo" })).toBe(true);
    expect(isSupportedScannerImage({ type: "image/webp", name: "photo" })).toBe(true);
  });
  it("reconnaît les extensions lorsque Android ne fournit pas le type MIME", () => {
    expect(isSupportedScannerImage({ type: "", name: "document.JPG" })).toBe(true);
    expect(isSupportedScannerImage({ type: "", name: "document.jpeg" })).toBe(true);
    expect(isSupportedScannerImage({ type: "", name: "document.png" })).toBe(true);
    expect(isSupportedScannerImage({ type: "", name: "document.webp" })).toBe(true);
  });
  it("refuse les formats qui ne sont pas décodés par le Scanner", () => {
    expect(isSupportedScannerImage({ type: "image/heic", name: "document.heic" })).toBe(false);
    expect(isSupportedScannerImage({ type: "application/pdf", name: "document.pdf" })).toBe(false);
  });
});


describe("recadrage tactile du Scanner", () => {
  const full = { top: 0, right: 0, bottom: 0, left: 0 };
  it("déplace le coin haut gauche en conservant les autres marges", () => {
    expect(updateScannerCropFromCorner(full, "topLeft", 12, 18)).toEqual({ top: 18, right: 0, bottom: 0, left: 12 });
  });
  it("limite le déplacement pour conserver au moins 10 % de l’image", () => {
    expect(updateScannerCropFromCorner(full, "bottomRight", 2, 1)).toEqual({ top: 0, right: 10, bottom: 10, left: 0 });
  });
  it("empêche les marges opposées de se chevaucher", () => {
    expect(updateScannerCropFromCorner({ top: 0, right: 35, bottom: 0, left: 20 }, "topLeft", 95, 0)).toEqual({ top: 0, right: 35, bottom: 0, left: 55 });
  });
});
