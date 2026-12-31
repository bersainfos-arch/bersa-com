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
    ["--writer-page-border"]: border.cssValue,
    ["--writer-page-border-top"]: border.edges.top,
    ["--writer-page-border-right"]: border.edges.right,
    ["--writer-page-border-bottom"]: border.edges.bottom,
    ["--writer-page-border-left"]: border.edges.left,
  } as CSSProperties;

  return (
    <div
      data-writer-page-surface={index + 1}
      data-writer-source-page-index={page.structuralPageIndex}
      data-writer-source-page-id={page.pageId || undefined}
      className="writer-page-surface"
      style={style}
    />
  );
}
