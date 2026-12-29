/** Identifie les ancêtres capables de défiler verticalement, même avant le chargement du contenu. */
export function isWriterVerticalScrollContainer(overflowY: string): boolean {
  return /^(auto|scroll|overlay)$/.test(String(overflowY || "").trim());
}

export type WriterVisiblePageMarker = {
  nextPage: number;
  top: number;
};

/** Renvoie la page qui traverse la ligne de lecture dans le viewport visible. */
export function resolveWriterVisiblePage(
  pageLimit: number,
  targetY: number,
  markers: WriterVisiblePageMarker[],
): number {
  const limit = Number.isFinite(pageLimit) ? Math.max(1, Math.floor(pageLimit)) : 1;
  if (!Number.isFinite(targetY)) return 1;
  let visiblePage = 1;
  for (const marker of markers) {
    if (!Number.isInteger(marker.nextPage) || marker.nextPage < 2 || marker.nextPage > limit
      || !Number.isFinite(marker.top)) continue;
    if (marker.top <= targetY) visiblePage = Math.max(visiblePage, marker.nextPage);
  }
  return Math.min(limit, visiblePage);
}
