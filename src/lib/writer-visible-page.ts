/** Identifie uniquement un véritable conteneur qui défile verticalement. */
export function isWriterVerticalScrollContainer(
  overflowY: string,
  scrollHeight: number,
  clientHeight: number,
): boolean {
  return /^(auto|scroll|overlay)$/.test(String(overflowY || "").trim())
    && Number.isFinite(scrollHeight)
    && Number.isFinite(clientHeight)
    && scrollHeight > clientHeight + 1;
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
