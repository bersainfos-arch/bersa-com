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

/** Build a bounded conversational context for an explicit continuation request. */
export function buildContinuationMessages(
  history: Array<{ role: "user" | "assistant"; content: string }>,
): Array<{ role: "user" | "assistant"; content: string }> {
  const continuationInstruction = [
    "CONTINUATION D'UNE RÉPONSE INTERROMPUE.",
    "Poursuis directement le texte de l'assistant ci-dessus à partir de son dernier caractère.",
    "Ne répète ni ne résume aucun passage déjà écrit. N'ajoute pas de nouvelle introduction.",
    "Conserve la langue, le ton, le plan et le niveau de détail. Termine normalement la réponse.",
  ].join("\n");
  return [
    ...history.slice(-8).map((message) => ({ role: message.role, content: message.content })),
    { role: "user", content: continuationInstruction },
  ];
}
