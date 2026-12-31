export type WriterPageBorderFallback = {
  pageBorder?: unknown;
  pageBorderColor?: unknown;
};

export type WriterPageSurfaceBorder = {
  enabled: boolean;
  color: string;
  cssValue: string;
};

/**
 * Resolve the visible page edge from the page's own section settings.
 * Section values take precedence; document settings are only fallbacks.
 * This keeps the physical paper surface and its margin overlay consistent
 * when an imported DOCX changes page borders between sections.
 */
export function resolveWriterPageSurfaceBorder(
  pageSettings: WriterPageBorderFallback,
  documentSettings: WriterPageBorderFallback,
): WriterPageSurfaceBorder {
  const enabled = typeof pageSettings.pageBorder === "boolean"
    ? pageSettings.pageBorder
    : Boolean(documentSettings.pageBorder);

  const requestedColor = typeof pageSettings.pageBorderColor === "string"
    ? pageSettings.pageBorderColor.trim()
    : typeof documentSettings.pageBorderColor === "string"
      ? documentSettings.pageBorderColor.trim()
      : "";
  const fallbackColor = typeof documentSettings.pageBorderColor === "string"
    && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(documentSettings.pageBorderColor.trim())
    ? documentSettings.pageBorderColor.trim()
    : "#cbd5e1";
  const color = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(requestedColor)
    ? requestedColor
    : fallbackColor;

  return {
    enabled,
    color,
    cssValue: enabled ? `1px solid ${color}` : "0px solid transparent",
  };
}
