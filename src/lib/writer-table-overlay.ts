export type WriterTableRect = Readonly<{ top: number; left: number; width: number; height: number }>;
export type WriterTableAnchor = Readonly<{ index: number; top: number; left: number; width: number; height: number }>;
export type WriterTableOverlay = Readonly<{ rowAnchors: readonly WriterTableAnchor[]; columnAnchors: readonly WriterTableAnchor[] }>;

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;

/** Build overlay anchors from the measured cell rectangles, not from the table wrapper. */
export function buildWriterTableOverlay(
  rows: readonly (readonly WriterTableRect[])[],
  viewport: Readonly<{ width: number; height: number }>,
  buttonSize = 32,
  gap = 4,
): WriterTableOverlay {
  const normalized = rows.map(row => row.filter(cell =>
    Number.isFinite(cell.top) && Number.isFinite(cell.left) &&
    Number.isFinite(cell.width) && Number.isFinite(cell.height) &&
    cell.width > 0 && cell.height > 0
  ));
  const rowAnchors: WriterTableAnchor[] = [];
  normalized.forEach((cells, index) => {
    if (!cells.length) return;
    const left = Math.min(...cells.map(c => c.left));
    const right = Math.max(...cells.map(c => c.left + c.width));
    const top = Math.min(...cells.map(c => c.top));
    const bottom = Math.max(...cells.map(c => c.top + c.height));
    rowAnchors.push({
      index,
      top: Math.max(gap, Math.min((top + bottom - buttonSize) / 2, finite(viewport.height) - buttonSize - gap)),
      left: Math.max(gap, Math.min(left - buttonSize - gap, finite(viewport.width) - buttonSize - gap)),
      width: right - left,
      height: bottom - top,
    });
  });
  const maxColumns = Math.max(0, ...normalized.map(row => row.length));
  const columnAnchors: WriterTableAnchor[] = [];
  for (let index = 0; index < maxColumns; index += 1) {
    const cells = normalized.map(row => row[index]).filter((cell): cell is WriterTableRect => Boolean(cell));
    if (!cells.length) continue;
    const left = Math.min(...cells.map(c => c.left));
    const right = Math.max(...cells.map(c => c.left + c.width));
    const top = Math.min(...cells.map(c => c.top));
    const bottom = Math.max(...cells.map(c => c.top + c.height));
    columnAnchors.push({
      index,
      top: Math.max(gap, Math.min(top - buttonSize - gap, finite(viewport.height) - buttonSize - gap)),
      left: Math.max(gap, Math.min((left + right - buttonSize) / 2, finite(viewport.width) - buttonSize - gap)),
      width: right - left,
      height: bottom - top,
    });
  }
  return { rowAnchors, columnAnchors };
}
