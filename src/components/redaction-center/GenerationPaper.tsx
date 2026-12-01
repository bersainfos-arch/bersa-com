import { useLayoutEffect, useMemo, useRef } from 'react';
import { documentBlocks, type DocumentBlock, type GenerationPart } from '@/lib/redaction-center/generation-progress';

function Text({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+)/).map((piece, i) =>
        /^https?:\/\//.test(piece) ? (
          <a key={i} className="text-primary underline break-all" href={piece} target="_blank" rel="noopener noreferrer">
            {piece}
          </a>
        ) : (
          piece
        )
      )}
    </>
  );
}

export function GenerationPaper({
  title,
  parts,
  stream,
  plan,
}: {
  title: string;
  parts: GenerationPart[];
  stream: string;
  plan: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const current = parts.find(p => !p.completed);

  const blocks = useMemo(() => {
    return documentBlocks(parts, current?.kind === 'body' || current?.kind === 'references' ? stream : '', current?.title ?? '', plan);
  }, [parts, stream, plan, current?.kind, current?.title]);

  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [blocks, stream]);

  const renderBlock = (b: DocumentBlock, i: number) =>
    b.heading ? (
      <h2 key={i} className="generation-heading font-bold text-base sm:text-lg mt-6 mb-3 text-black">
        <strong><Text text={b.text} /></strong>
      </h2>
    ) : (
      <p key={i} className="generation-paragraph mb-3 text-justify leading-relaxed text-black/90">
        <Text text={b.text} />
      </p>
    );

  return (
    <div ref={root} className="w-full max-w-[794px] mx-auto pb-12">
      <article
        className="generation-continuous-sheet bg-white text-black shadow-xl rounded-sm p-6 sm:p-14 min-h-[1123px] transition-all"
        aria-label="Feuille de rédaction continue"
      >
        {blocks.length > 0 && (
          <h1 className="generation-main-title text-center font-bold text-lg sm:text-2xl mb-8 pb-4 border-b border-gray-200 text-black">
            <strong>{title}</strong>
          </h1>
        )}
        <div className="generation-body font-['Times_New_Roman',Times,serif] text-[12pt] sm:text-[13pt] leading-[1.6]">
          {blocks.map(renderBlock)}
          {Boolean(stream && (current?.kind === 'body' || current?.kind === 'references')) && (
            <span ref={end} className="generation-cursor inline-block w-[2px] h-[1.1em] bg-blue-700 ml-1 animate-pulse" />
          )}
        </div>
      </article>
    </div>
  );
}
