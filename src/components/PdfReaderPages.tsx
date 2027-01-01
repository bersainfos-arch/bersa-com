import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

function PdfPage({ document, pageNumber, width, zoom, onVisible }: {
  document: PDFDocumentProxy; pageNumber: number; width: number; zoom: number; onVisible: (page: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(1);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      const entry = entries[0];
      if (!entry) return;
      setVisible(entry.isIntersecting);
      if (entry.isIntersecting) {
        const marker = window.innerHeight * 0.22;
        const pages = Array.from(window.document.querySelectorAll<HTMLElement>("[data-pdf-page]"));
        const active = pages.reduce<{ node: HTMLElement | null; distance: number }>((best, page) => {
          const rect = page.getBoundingClientRect();
          const distance = rect.top <= marker && rect.bottom >= marker ? 0 : Math.min(Math.abs(rect.top - marker), Math.abs(rect.bottom - marker));
          return distance < best.distance ? { node: page, distance } : best;
        }, { node: null, distance: Number.POSITIVE_INFINITY }).node;
        const current = Number(active?.dataset["pdfPage"] || pageNumber);
        onVisible(current);
      }
    }, { rootMargin: "700px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [pageNumber, onVisible]);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | undefined;
    let canvasNode: HTMLCanvasElement | null = null;
    if (!visible || width <= 0 || !canvas.current) return;
    void document.getPage(pageNumber).then(page => {
      if (cancelled || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(1, width / base.width) * zoom;
      const viewport = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvasNode = canvas.current;
      canvasNode.width = Math.ceil(viewport.width * dpr);
      canvasNode.height = Math.ceil(viewport.height * dpr);
      canvasNode.style.width = `${viewport.width}px`;
      canvasNode.style.height = `${viewport.height}px`;
      setRatio(viewport.height / viewport.width);
      const context = canvasNode.getContext("2d");
      if (!context) return;
      task = page.render({ canvas: canvasNode, canvasContext: context, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] });
      return task.promise;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      task?.cancel();
      if (canvasNode) { canvasNode.width = 0; canvasNode.height = 0; }
    };
  }, [document, pageNumber, width, zoom, visible]);

  return <div id={`bersa-pdf-page-${pageNumber}`} data-pdf-page={pageNumber} ref={host} className="mx-auto mb-4 w-fit bg-white shadow-[0_2px_12px_rgba(15,23,42,.12)]" style={{ width: Math.min(width, 900) * zoom, aspectRatio: `1 / ${ratio}` }}>
    <canvas ref={canvas} className="block h-auto" aria-label={`Page ${pageNumber}`} />
  </div>;
}

export function PdfReaderPages({ url, zoom = 1, query = "", onPageCount, onPageChange }: {
  url: string; zoom?: number; query?: string; onPageCount?: (count: number) => void; onPageChange?: (page: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const onPageCountRef = useRef(onPageCount);
  const onPageChangeRef = useRef(onPageChange);
  useEffect(() => { onPageCountRef.current = onPageCount; }, [onPageCount]);
  useEffect(() => { onPageChangeRef.current = onPageChange; }, [onPageChange]);
  const notifyPageChange = useCallback((page: number) => onPageChangeRef.current?.(page), []);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0]?.contentRect.width ?? 0));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !query.trim()) return;
    let active = true;
    const needle = query.trim().toLocaleLowerCase();
    void (async () => {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (!active) return;
        const page = await pdf.getPage(pageNumber);
        const text = await page.getTextContent();
        const content = text.items.map(item => "str" in item && typeof item.str === "string" ? item.str : "").join(" ").toLocaleLowerCase();
        if (content.includes(needle)) {
          document.getElementById(`bersa-pdf-page-${pageNumber}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
          notifyPageChange(pageNumber);
          return;
        }
      }
    })().catch(() => undefined);
    return () => { active = false; };
  }, [pdf, query, notifyPageChange]);

  useEffect(() => {
    let active = true;
    let destroyLoadingTask: (() => Promise<void>) | undefined;
    void import("pdfjs-dist").then(async pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const loadingTask = pdfjs.getDocument({ url, useSystemFonts: true });
      destroyLoadingTask = () => loadingTask.destroy();
      const loaded = await loadingTask.promise;
      if (!active) { await loadingTask.destroy(); return; }
      setPdf(loaded);
      setError("");
      onPageCountRef.current?.(loaded.numPages);
    }).catch(() => { if (active) setError("Impossible d’afficher ce PDF. Vérifiez l’accès au fichier ou téléchargez-le pour le consulter."); });
    return () => { active = false; if (destroyLoadingTask) void destroyLoadingTask(); };
  }, [url]);

  return <div ref={host} className="mx-auto w-full max-w-[900px] overflow-x-auto px-2 py-4">
    {error ? <p className="rounded-xl bg-white p-5 text-center text-sm text-slate-600">{error}</p> :
      !pdf ? <p className="py-8 text-center text-sm text-slate-500">Chargement du PDF…</p> :
      Array.from({ length: pdf.numPages }, (_, index) => <PdfPage key={index + 1} document={pdf} pageNumber={index + 1} width={width} zoom={zoom} onVisible={notifyPageChange} />)}
  </div>;
}
