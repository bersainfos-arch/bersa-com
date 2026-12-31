export type WriterPageBorderEdge = { val?: unknown; sz?: unknown; space?: unknown; color?: unknown };

export type WriterPageBorderFallback = {
  pageBorder?: unknown;
  pageBorderColor?: unknown;
  pageBorderEdges?: unknown;
};

export type WriterPageSurfaceBorder = {
  enabled: boolean;
  color: string;
  cssValue: string;
  edges: Record<"top" | "right" | "bottom" | "left", string>;
  offsets: Record<"top" | "right" | "bottom" | "left", number>;
};

/**
 * Resolve the visible page edge from the page's own section settings.
 * Section values take precedence; document settings are only fallbacks.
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

  const sourceEdges = pageSettings.pageBorderEdges && typeof pageSettings.pageBorderEdges === "object"
    ? pageSettings.pageBorderEdges as Record<string, WriterPageBorderEdge>
    : documentSettings.pageBorderEdges && typeof documentSettings.pageBorderEdges === "object"
      ? documentSettings.pageBorderEdges as Record<string, WriterPageBorderEdge>
      : {};
  const hasExplicitEdges = Object.keys(sourceEdges).length > 0;
  const edgeCss = (side: "top" | "right" | "bottom" | "left") => {
    const edge = sourceEdges[side];
    if (!edge && hasExplicitEdges) return "0px solid transparent";
    if (!edge) return enabled ? `1px solid ${color}` : "0px solid transparent";
    const rawEdgeColor = typeof edge.color === "string" ? edge.color.trim() : "";
    const edgeColor = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(rawEdgeColor) ? rawEdgeColor : color;
    const rawStyle = typeof edge.val === "string" ? edge.val.toLowerCase() : "single";
    if (rawStyle === "none" || rawStyle === "nil") return "0px solid transparent";
    const style = ({
      single: "solid", double: "double", dashed: "dashed", dotted: "dotted",
      dashdot: "dashed", dashdotstroked: "dashed", threedemboss: "ridge",
      threedengrave: "groove", outset: "outset", inset: "inset",
    } as Record<string, string>)[rawStyle] || "solid";
    const size = Number(edge.sz);
    const width = Number.isFinite(size) && size > 0 ? Math.max(0.5, Math.min(12, size / 6)) : 1;
    return enabled ? `${width}px ${style} ${edgeColor}` : "0px solid transparent";
  };
  const edges = {
    top: edgeCss("top"),
    right: edgeCss("right"),
    bottom: edgeCss("bottom"),
    left: edgeCss("left"),
  };
  // OOXML w:space is measured in points from the physical page edge.
  // Convert it to CSS pixels so each edge can be placed independently.
  const edgeOffset = (side: "top" | "right" | "bottom" | "left") => {
    const raw = Number(sourceEdges[side]?.space);
    return Number.isFinite(raw) && raw > 0 ? Math.min(200, raw * 96 / 72) : 0;
  };
  const offsets = {
    top: edgeOffset("top"),
    right: edgeOffset("right"),
    bottom: edgeOffset("bottom"),
    left: edgeOffset("left"),
  };

  return {
    enabled,
    color,
    cssValue: enabled ? `1px solid ${color}` : "0px solid transparent",
    edges,
    offsets,
  };
}
