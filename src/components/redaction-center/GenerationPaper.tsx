import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { documentBlocks, type DocumentBlock, type GenerationPart } from '@/lib/redaction-center/generation-progress';
function Text({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s]+)/).map((piece, i) => /^https?:\/\//.test(piece)
    ? <a key={i} className="text-primary underline break-all" href={piece} target="_blank" rel="noopener noreferrer">{piece}</a> : piece)}</>;
}
export function GenerationPaper({ title, parts, stream, plan }: { title: string; parts: GenerationPart[]; stream: string; plan: string }) {
  const root = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState<DocumentBlock[][]>([[]]);
  const current = parts.find(p => !p.completed);
  const blocks = useMemo(() => {
    const result = documentBlocks(parts, current?.kind === 'body' || current?.kind === 'references' ? stream : '', current?.title ?? '', plan);
    // Small fragments preserve all text and allow long paragraphs to cross pages cleanly.
    return result.flatMap(b => b.heading || b.text.length < 600 ? [b] : (b.text.match(/[\s\S]{1,500}(?:\s|$)/g) ?? [b.text]).map(text => ({ ...b, text })));
  }, [parts, stream, plan, current?.kind, current?.title]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setWidth(entry.contentRect.width); });
    observer.observe(root.current); return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!measure.current || !width) return;
    const style = getComputedStyle(measure.current);
    const max = width * 1123 / 794 - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 44;
    const nodes = [...measure.current.querySelectorAll<HTMLElement>('[data-block]')];
    const result: DocumentBlock[][] = [[]]; let used = 0;
    blocks.forEach((block, i) => {
      const height = (nodes[i]?.getBoundingClientRect().height ?? 30) + 12;
      if (used + height > max && result[result.length - 1]?.length) { result.push([]); used = 0; }
      result[result.length - 1]?.push(block); used += height;
    });
    setPages(result);
  }, [blocks, width]);
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }, [pages, stream]);
  const renderBlock = (b: DocumentBlock, i: number) => b.heading
    ? <h2 key={i} data-block className="generation-heading"><strong><Text text={b.text} /></strong></h2>
    : <p key={i} data-block className="generation-paragraph"><Text text={b.text} /></p>;
  return <div ref={root} className="generation-pages">
    <div ref={measure} className="generation-sheet generation-measure" aria-hidden="true">{blocks.map(renderBlock)}</div>
    {pages.map((page, i) => <article key={i} className="generation-sheet" aria-label={`Page ${i + 1}`}>
      {i === 0 && blocks.length > 0 && <h1 className="generation-heading text-center"><strong>{title}</strong></h1>}
      {page.map(renderBlock)}
      {i === pages.length - 1 && <span ref={end} className={stream && current?.kind === 'body' ? 'generation-cursor' : ''} />}
      <span className="generation-page-number">{i + 1}</span>
    </article>)}
  </div>;
}
