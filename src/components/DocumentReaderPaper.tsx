import { useEffect, useRef, useState } from "react";
import { buildReaderPaper } from "@/lib/document-reader-paper";

export function DocumentReaderPaper({ content, title, zoom = 1, query = "", onPageCount, onPageChange }: {
  content: string; title: string; zoom?: number; query?: string; onPageCount?: (count: number) => void; onPageChange?: (page: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0]?.contentRect.width ?? 0));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !event.data || typeof event.data !== "object") return;
      if (event.data.type === "bersa-reader-page-count" && Number.isInteger(event.data.count)) onPageCount?.(event.data.count);
      if (event.data.type === "bersa-reader-current-page" && Number.isInteger(event.data.page)) onPageChange?.(event.data.page);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [onPageCount, onPageChange]);
  useEffect(() => {
    const target = frame.current?.contentWindow;
    if (!target) return;
    target.postMessage({ type: "bersa-reader-search", query }, "*");
  }, [query, width]);
  return <div ref={host} className="h-full min-h-[calc(100dvh-150px)] w-full min-w-0">
    {width > 0 && <iframe ref={frame} title={"Papier du document — " + title} sandbox="allow-scripts" className="h-full min-h-[calc(100dvh-150px)] w-full border-0"
      srcDoc={buildReaderPaper(content, title, width, zoom)} onLoad={() => frame.current?.contentWindow?.postMessage({ type: "bersa-reader-search", query }, "*")} />}
  </div>;
}
