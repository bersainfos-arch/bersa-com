import { describe, expect, it } from "vitest";
import {
  isValidScannerPerspectiveCorners,
  mapScannerPerspectivePoint,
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
