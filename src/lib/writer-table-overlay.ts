export type WriterTableRect = Readonly<{ top: number; left: number; width: number; height: number }>;
export type WriterTableAnchor = Readonly<{ index: number; top: number; left: number; width: number; height: number }>;
export type WriterTableOverlay = Readonly<{ rowAnchors: readonly WriterTableAnchor[]; columnAnchors: readonly WriterTableAnchor[] }>;

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;

/** Expand DOM table cells into their logical grid, accounting for rowspan and colspan. */
export function expandWriterTableGrid<T>(
  rows: readonly (readonly T[])[],
  getSpan: (cell: T) => Readonly<{ colSpan: number; rowSpan: number }>,
  rowGroupEnds?: readonly number[],
): Array<Array<T | undefined>> {
  const grid: Array<Array<T | undefined>> = Array.from({ length: rows.length }, () => []);
  rows.forEach((cells, rowIndex) => {
    let column = 0;
    for (const cell of cells) {
      while (grid[rowIndex]![column] !== undefined) column += 1;
      const span = getSpan(cell);
      const colSpan = Math.max(1, Math.floor(finite(span.colSpan, 1)));
      const requestedRows = Math.floor(finite(span.rowSpan, 1));
      const groupEnd = rowGroupEnds?.[rowIndex];
      const rowSpan = requestedRows === 0
        ? Math.max(1, (Number.isInteger(groupEnd) ? Math.min(rows.length, groupEnd as number) : rows.length) - rowIndex)
        : Math.max(1, requestedRows);
      for (let r = rowIndex; r < Math.min(rows.length, rowIndex + rowSpan); r += 1) {
        for (let c = column; c < column + colSpan; c += 1) grid[r]![c] = cell;
      }
      column += colSpan;
    }
  });
  return grid;
}


/** Find a cell whose DOM origin is the requested logical row. For columns,
 * scan downward because a rowspan may occupy the first row without starting there.
 */
export function findWriterTableCellOrigin<T>(
  grid: readonly (readonly (T | undefined)[])[],
  rowIndex: number,
  columnIndex: number,
  getOriginRow: (cell: T) => number | null,
  searchColumn = false,
): T | undefined {
  if (searchColumn) {
    for (let row = 0; row < grid.length; row += 1) {
      const cell = grid[row]?.[columnIndex];
      if (cell !== undefined && getOriginRow(cell) === row) return cell;
    }
    return undefined;
  }
  return grid[rowIndex]?.find(cell => cell !== undefined && getOriginRow(cell) === rowIndex);
}

/** Build overlay anchors from measured logical cell rectangles, not from the table wrapper. */
export function buildWriterTableOverlay(
  rows: readonly (readonly (WriterTableRect | null | undefined)[])[],
  viewport: Readonly<{ width: number; height: number }>,
  buttonSize = 32,
  gap = 4,
): WriterTableOverlay {
  const normalized = rows.map(row => row.map(cell =>
    cell && Number.isFinite(cell.top) && Number.isFinite(cell.left) &&
    Number.isFinite(cell.width) && Number.isFinite(cell.height) &&
    cell.width > 0 && cell.height > 0 ? cell : null
  ));
  const visible = (cell: WriterTableRect) => cell.left + cell.width > 0 && cell.left < finite(viewport.width) && cell.top + cell.height > 0 && cell.top < finite(viewport.height);
  const rowAnchors: WriterTableAnchor[] = [];
  normalized.forEach((row, index) => {
    const cells = row.filter((cell): cell is WriterTableRect => cell !== null && cell !== undefined && visible(cell));
    if (!cells.length) return;
    const left = Math.min(...cells.map(c => c.left));
    const right = Math.max(...cells.map(c => c.left + c.width));
    const top = Math.min(...cells.map(c => c.top));
    const bottom = Math.max(...cells.map(c => c.top + c.height));
    // Ne pas rabattre une commande d’une ligne hors écran sur le bord du
    // téléphone : elle semblerait appartenir à une autre partie du tableau.
    if (right <= 0 || left >= finite(viewport.width) || bottom <= 0 || top >= finite(viewport.height)) return;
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
    const cells = normalized.map(row => row[index]).filter((cell): cell is WriterTableRect => Boolean(cell) && visible(cell));
    if (!cells.length) continue;
    const left = Math.min(...cells.map(c => c.left));
    const right = Math.max(...cells.map(c => c.left + c.width));
    const top = Math.min(...cells.map(c => c.top));
    const bottom = Math.max(...cells.map(c => c.top + c.height));
    // Même règle pour les colonnes : seules les colonnes visibles gardent
    // leurs commandes près de leur véritable cellule.
    if (right <= 0 || left >= finite(viewport.width) || bottom <= 0 || top >= finite(viewport.height)) continue;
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
