import { describe, expect, it } from "vitest";
import { findWriterTableCellOrigin } from "./writer-table-overlay";
import { buildWriterTableOverlay, expandWriterTableGrid } from "./writer-table-overlay";

describe("BERSA table overlay geometry", () => {
  it("anchors row controls to each measured row and column controls to each column", () => {
    const result = buildWriterTableOverlay([
      [{ top: 100, left: 80, width: 100, height: 30 }, { top: 100, left: 180, width: 120, height: 30 }],
      [{ top: 130, left: 80, width: 100, height: 40 }, { top: 130, left: 180, width: 120, height: 40 }],
    ], { width: 360, height: 800 });
    expect(result.rowAnchors).toHaveLength(2);
    expect(result.columnAnchors).toHaveLength(2);
    expect(result.rowAnchors[0]!.index).toBe(0);
    expect(result.rowAnchors[0]!.top).toBe(99);
    expect(result.columnAnchors[0]!.index).toBe(0);
    expect(result.columnAnchors[0]!.left).toBe(114);
    expect(result.columnAnchors[0]!.top).toBe(64);
  });

  it("maps merged cells to their real logical rows and columns", () => {
    const a = { id: "a", colSpan: 2, rowSpan: 1 };
    const b = { id: "b", colSpan: 1, rowSpan: 2 };
    const c = { id: "c", colSpan: 1, rowSpan: 1 };
    const d = { id: "d", colSpan: 1, rowSpan: 1 };
    const grid = expandWriterTableGrid([[a, b], [c, d]], cell => cell);
    expect(grid[0]).toEqual([a, a, b]);
    expect(grid[1]).toEqual([c, d, b]);
  });

  it("limits rowspan=0 to the end of its own row group", () => {
    const head = { id: "head", colSpan: 1, rowSpan: 0 };
    const bodyA = { id: "body-a", colSpan: 1, rowSpan: 1 };
    const bodyB = { id: "body-b", colSpan: 1, rowSpan: 1 };
    const grid = expandWriterTableGrid(
      [[head], [bodyA], [bodyB]],
      cell => cell,
      [1, 3, 3],
    );
    expect(grid[0]).toEqual([head]);
    expect(grid[1]).toEqual([bodyA]);
    expect(grid[2]).toEqual([bodyB]);
  });

  it("preserves logical column indexes when a row has a missing cell", () => {
    const result = buildWriterTableOverlay([
      [{ top: 100, left: 0, width: 40, height: 30 }, null, { top: 100, left: 80, width: 40, height: 30 }],
      [{ top: 130, left: 0, width: 40, height: 30 }, { top: 130, left: 40, width: 40, height: 30 }, { top: 130, left: 80, width: 40, height: 30 }],
    ], { width: 360, height: 800 });
    expect(result.columnAnchors.map(anchor => anchor.index)).toEqual([0, 1, 2]);
    expect(result.columnAnchors[2]!.left).toBe(84);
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

  it("selects only cells originating in the requested logical row", () => {
    const a = { id: "a", origin: 0 };
    const b = { id: "b", origin: 0 };
    const c = { id: "c", origin: 1 };
    const d = { id: "d", origin: 2 };
    const grid = [[a, b], [a, c], [d, c]];
    expect(findWriterTableCellOrigin(grid, 1, 0, cell => cell.origin)?.id).toBe("c");
    expect(findWriterTableCellOrigin(grid, 2, 0, cell => cell.origin)?.id).toBe("d");
  });

  it("finds a real origin for a logical column covered by rowspans", () => {
    const a = { id: "a", origin: 0 };
    const b = { id: "b", origin: 0 };
    const c = { id: "c", origin: 1 };
    const grid = [[a, b], [a, c], [a, c]];
    expect(findWriterTableCellOrigin(grid, 0, 1, cell => cell.origin, true)?.id).toBe("b");
    expect(findWriterTableCellOrigin(grid, 0, 0, cell => cell.origin, true)?.id).toBe("a");
  });
});
