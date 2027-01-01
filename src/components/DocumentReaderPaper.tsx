import { useEffect, useRef, useState } from "react";
import { buildReaderPaper } from "@/lib/document-reader-paper";

export function DocumentReaderPaper({ content, title, zoom = 1 }: { content: string; title: string; zoom?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0]?.contentRect.width ?? 0));
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={host} className="h-full min-h-[calc(100dvh-150px)] w-full min-w-0">
    {width > 0 && <iframe title={"Papier du document — " + title} sandbox="" className="h-full min-h-[calc(100dvh-150px)] w-full border-0"
      srcDoc={buildReaderPaper(content, title, width, zoom)} />}
  </div>;
}
