import { describe, expect, it } from "vitest";
import { buildWriterTableOverlay } from "./writer-table-overlay";

describe("BERSA table overlay geometry", () => {
  it("anchors row controls to each measured row and column controls to each column", () => {
    const result = buildWriterTableOverlay([
      [{ top: 100, left: 80, width: 100, height: 30 }, { top: 100, left: 180, width: 120, height: 30 }],
      [{ top: 130, left: 80, width: 100, height: 40 }, { top: 130, left: 180, width: 120, height: 40 }],
    ], { width: 360, height: 800 });
    expect(result.rowAnchors).toHaveLength(2);
    expect(result.columnAnchors).toHaveLength(2);
    expect(result.rowAnchors[0]!.index).toBe(0);
    expect(result.rowAnchors[0]!.top).toBe(103);
    expect(result.columnAnchors[0]!.index).toBe(0);
    expect(result.columnAnchors[0]!.left).toBe(118);
    expect(result.columnAnchors[0]!.top).toBe(64);
  });

  it("keeps controls within a narrow mobile viewport", () => {
    const result = buildWriterTableOverlay([
      [{ top: 2, left: -40, width: 80, height: 20 }],
    ], { width: 240, height: 320 }, 32, 4);
    for (const anchor of [...result.rowAnchors, ...result.columnAnchors]) {
      expect(anchor.left).toBeGreaterThanOrEqual(4);
      expect(anchor.left).toBeLessThanOrEqual(204);
      expect(anchor.top).toBeGreaterThanOrEqual(4);
      expect(anchor.top).toBeLessThanOrEqual(284);
    }
  });

  it("ignores invalid cells and handles empty tables", () => {
    expect(buildWriterTableOverlay([], { width: 320, height: 640 })).toEqual({ rowAnchors: [], columnAnchors: [] });
    expect(buildWriterTableOverlay([[{ top: 0, left: 0, width: 0, height: 20 }]], { width: 320, height: 640 })).toEqual({ rowAnchors: [], columnAnchors: [] });
  });
});
