import { useLayoutEffect, useMemo, useRef } from 'react';
import { documentBlocks, type DocumentBlock, type GenerationPart } from '@/lib/redaction-center/generation-progress';

function Text({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+)/).map((piece, i) =>
        /^https?:\/\//.test(piece) ? (
          <a key={i} className="text-blue-700 underline break-all" href={piece} target="_blank" rel="noopener noreferrer">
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
    return documentBlocks(
      parts,
      current?.kind === 'body' || current?.kind === 'references' ? stream : '',
      current?.title ?? '',
      plan
    );
  }, [parts, stream, plan, current?.kind, current?.title]);

  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [blocks, stream]);

  return (
    <div ref={root} className="w-full max-w-[850px] mx-auto pb-16 px-2 sm:px-4">
      {/* Papier continu tout blanc, sans cassures de pages, façon ChatGPT */}
      <article
        className="w-full bg-white text-black shadow-md rounded-lg p-6 sm:p-12 min-h-[80vh] transition-all"
        aria-label="Feuille de rédaction continue"
      >
        {blocks.length > 0 && (
          <header className="mb-8 pb-4 border-b border-gray-200 text-center">
            <h1 className="font-['Times_New_Roman',Times,serif] font-bold text-xl sm:text-2xl text-black">
              {title}
            </h1>
          </header>
        )}
        <div className="font-['Times_New_Roman',Times,serif] text-[12pt] sm:text-[13pt] leading-[1.7] text-gray-900">
          {blocks.map((b: DocumentBlock, i: number) =>
            b.heading ? (
              <h2 key={i} className="font-bold text-base sm:text-lg mt-7 mb-3 text-black">
                <strong><Text text={b.text} /></strong>
              </h2>
            ) : (
              <p key={i} className="mb-4 text-justify leading-relaxed">
                <Text text={b.text} />
              </p>
            )
          )}
          {Boolean(stream && (current?.kind === 'body' || current?.kind === 'references')) && (
            <span
              ref={end}
              className="inline-block w-[2px] h-[1.1em] bg-blue-700 ml-1 align-baseline animate-pulse"
              aria-hidden="true"
            />
          )}
        </div>
      </article>
    </div>
  );
      }
