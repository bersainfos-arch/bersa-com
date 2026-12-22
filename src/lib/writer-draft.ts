type WriterDraftSettings = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Saves the editor document and its page settings together for reliable recovery. */
export function serializeWriterDraft(document: unknown, settings: object): string {
  return JSON.stringify({ version: 2, document, settings });
}

/** Reads both the current envelope and legacy drafts that stored only Tiptap JSON. */
export function parseWriterDraft(raw: string): { document: unknown; settings: WriterDraftSettings | null } {
  const value: unknown = JSON.parse(raw);
  if (isRecord(value) && value["version"] === 2 && "document" in value) {
    return { document: value["document"], settings: isRecord(value["settings"]) ? value["settings"] : null };
  }
  return { document: value, settings: null };
}
