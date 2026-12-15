/**
 * Joins streamed continuation text to an already displayed partial answer.
 * Exact suffix/prefix overlap is removed to avoid repeating a boundary passage.
 */
export function appendContinuationText(existing: string, continuation: string): string {
  if (!continuation) return existing;
  const maxOverlap = Math.min(existing.length, continuation.length, 1200);
  for (let size = maxOverlap; size > 0; size -= 1) {
    if (existing.slice(-size) === continuation.slice(0, size)) {
      return existing + continuation.slice(size);
    }
  }
  if (!existing) return continuation;
  return existing + (/\s$/.test(existing) || /^\s/.test(continuation) ? "" : "\n") + continuation;
}
