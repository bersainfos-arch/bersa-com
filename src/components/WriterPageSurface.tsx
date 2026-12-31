import type { CSSProperties } from "react";
import { resolveWriterPageSurfaceBorder, type WriterPageBorderFallback } from "@/lib/writer-paper-surface";

export type WriterPageSurfaceLayout = {
  top: number;
  width: number;
  height: number;
  pageColor: string;
  settings: Record<string, unknown>;
  structuralPageIndex: number;
  pageId: string | null;
};

export function WriterPageSurface({
  page,
  index,
  layoutWidth,
  documentSettings,
}: {
  page: WriterPageSurfaceLayout;
  index: number;
  layoutWidth: number;
  documentSettings: WriterPageBorderFallback;
}) {
  const border = resolveWriterPageSurfaceBorder(page.settings, documentSettings);
  const style = {
    top: page.top,
    left: (layoutWidth - page.width) / 2,
    width: page.width,
    height: page.height,
    backgroundColor: page.pageColor,
    ["--writer-screen-paper-edge"]: border.cssValue,
  } as CSSProperties;
  const edgeStyle = (side: "top" | "right" | "bottom" | "left"): CSSProperties => {
    const offset = border.offsets[side];
    const common: CSSProperties = { position: "absolute", pointerEvents: "none", zIndex: 1 };
    if (side === "top") return {
      ...common, top: offset, left: border.offsets.left, right: border.offsets.right,
      borderTop: border.edges.top,
    };
    if (side === "right") return {
      ...common, top: border.offsets.top, bottom: border.offsets.bottom, right: offset,
      borderRight: border.edges.right,
    };
    if (side === "bottom") return {
      ...common, bottom: offset, left: border.offsets.left, right: border.offsets.right,
      borderBottom: border.edges.bottom,
    };
    return {
      ...common, top: border.offsets.top, bottom: border.offsets.bottom, left: offset,
      borderLeft: border.edges.left,
    };
  };

  return (
    <div
      data-writer-page-surface={index + 1}
      data-writer-source-page-index={page.structuralPageIndex}
      data-writer-source-page-id={page.pageId || undefined}
      className="writer-page-surface"
      style={style}
    >
      <span className="writer-page-border-edge writer-page-border-edge-top" style={edgeStyle("top")} />
      <span className="writer-page-border-edge writer-page-border-edge-right" style={edgeStyle("right")} />
      <span className="writer-page-border-edge writer-page-border-edge-bottom" style={edgeStyle("bottom")} />
      <span className="writer-page-border-edge writer-page-border-edge-left" style={edgeStyle("left")} />
    </div>
  );
}
