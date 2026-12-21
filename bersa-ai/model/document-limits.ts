/** Maximum JavaScript character units retained for one BERSA-LM source document. */
export const BERSA_MAX_DOCUMENT_CHARACTERS = 10_000_000;\n\n/** Maximum serialized JSONL line size for one ten-million-character document. */\nexport const BERSA_MAX_DOCUMENT_JSONL_LINE_CHARACTERS = 25_000_000;

/** Character-count guard shared by import and quarantine workflows. */
export function isWithinBersaDocumentCharacterLimit(value: string): boolean {
  return value.length <= BERSA_MAX_DOCUMENT_CHARACTERS;
}
