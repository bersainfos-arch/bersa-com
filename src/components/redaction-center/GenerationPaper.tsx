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
      current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes' ? stream : '',
      current?.title ?? '',
      plan
    );
  }, [parts, stream, plan, current?.kind, current?.title]);

  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [blocks, stream]);

  return (
    <div ref={root} className="w-full flex-1 bg-white text-black py-6 px-4 sm:px-12 md:px-20">
      <article className="max-w-[850px] mx-auto" aria-label="Feuille de rédaction continue">
        {blocks.length > 0 && (
          <header className="mb-6 text-center">
            <h1 className="font-['Times_New_Roman',Times,serif] font-bold text-2xl sm:text-3xl text-black">
              {title}
            </h1>
          </header>
        )}
        <div className="font-['Times_New_Roman',Times,serif] text-[12.5pt] sm:text-[13pt] leading-[1.75] text-gray-900">
          {blocks.map((b: DocumentBlock, i: number) =>
            b.heading ? (
              <h2 key={i} className="font-bold text-lg sm:text-xl mt-6 mb-3 text-black">
                <strong><Text text={b.text} /></strong>
              </h2>
            ) : (
              <p key={i} className="mb-4 text-justify leading-relaxed">
                <Text text={b.text} />
              </p>
            )
          )}
          {Boolean(stream && (current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes')) && (
            <span
              ref={end}
              className="inline-block w-[2.5px] h-[1.2em] bg-blue-700 ml-1 align-baseline animate-pulse"
              aria-hidden="true"
            />
          )}
        </div>
      </article>
    </div>
  );
}
