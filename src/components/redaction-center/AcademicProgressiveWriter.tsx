import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronLeft, Loader2, Pause, Play, ArrowRight, BookOpen, Sparkles, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { Attachment } from '@/lib/attachments';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import {
  compileDocument,
  documentParts,
  initialParts,
  isAcademicDocument,
  planTitles,
  progressScore,
  type GenerationPart,
} from '@/lib/redaction-center/generation-progress';
import { streamGeneration } from '@/lib/redaction-center/generation-client';

interface Props {
  data: GenerationFormData;
  onTransferToEditor: (title: string, html: string) => void;
  onBackToHub: () => void;
}

interface Draft {
  parts: GenerationPart[];
  approved: boolean;
  plan: string;
  documentId: string;
}

export function AcademicProgressiveWriter({ data, onTransferToEditor, onBackToHub }: Props) {
  const title = data.subject || data.title;
  const academic = isAcademicDocument(data.modelId);
  const [parts, setParts] = useState<GenerationPart[]>([]);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState('');
  const [approved, setApproved] = useState(false);
  const [stream, setStream] = useState('');
  const [currentTitle, setCurrentTitle] = useState('Analyse du sujet');

  const draftRef = useRef<Draft>({ parts: [], approved: false, plan: '', documentId: '' });
  const keyRef = useRef('');
  const userRef = useRef('');
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const cancelled = useRef(false);
  const transferred = useRef(false);

  useEffect(() => {
    let alive = true;
    cancelled.current = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!alive) return;
      const uid = auth.user?.id ?? 'guest_libre';
      userRef.current = uid;
      keyRef.current = `bersa_generation_v2_${uid}_${data.modelId}_${encodeURIComponent(title)}`;
      let draft: Draft = {
        parts: initialParts(data),
        approved: false,
        plan: data.existingPlan ?? '',
        documentId: crypto.randomUUID(),
      };
      try {
        const saved = localStorage.getItem(keyRef.current);
        if (saved) {
          const parsed = JSON.parse(saved) as Draft;
          if (Array.isArray(parsed.parts) && parsed.parts.length && parsed.documentId) draft = parsed;
        }
      } catch {}
      draftRef.current = draft;
      setParts(draft.parts);
      setPlan(draft.plan);
      setApproved(draft.approved);
      setReady(true);
    })().catch(() => {
      if (alive) {
        userRef.current = 'guest_libre';
        keyRef.current = `bersa_generation_v2_guest_${data.modelId}_${encodeURIComponent(title)}`;
        const draft: Draft = {
          parts: initialParts(data),
          approved: false,
          plan: data.existingPlan ?? '',
          documentId: crypto.randomUUID(),
        };
        draftRef.current = draft;
        setParts(draft.parts);
        setPlan(draft.plan);
        setReady(true);
      }
    });
    return () => {
      alive = false;
      cancelled.current = true;
      controller.current?.abort();
    };
  }, [data, title]);

  const persistLocal = (draft: Draft) => {
    try {
      localStorage.setItem(keyRef.current, JSON.stringify(draft));
    } catch {}
    draftRef.current = draft;
    setParts(draft.parts);
    setApproved(draft.approved);
  };

  const saveDocument = async (draft: Draft) => {
    const html = compileDocument(title, draft.parts);
    if (!userRef.current || userRef.current === 'guest_libre') return;
    try {
      await supabase.from('user_docs').upsert({
        id: draft.documentId,
        user_id: userRef.current,
        title: title.slice(0, 200),
        category: data.category,
        content: html,
        word_count: draft.parts
          .filter((p) => p.kind === 'body')
          .map((p) => p.content)
          .join(' ')
          .split(/\s+/)
          .filter(Boolean).length,
      });
    } catch {}
  };

  const run = async () => {
    if (running.current || cancelled.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setPaused(false);
    const abort = new AbortController();
    controller.current = abort;

    try {
      while (!abort.signal.aborted && !cancelled.current) {
        let draft = draftRef.current;
        const part = draft.parts.find((p) => !p.completed);
        if (!part) {
          if (!transferred.current) {
            await saveDocument(draft);
            transferred.current = true;
            onTransferToEditor(title, compileDocument(title, draft.parts));
          }
          break;
        }

        if (part.id === 'plan' && part.completed) break;
        if (!draft.approved && draft.parts.some((p) => p.id === 'plan' && p.completed)) break;

        setCurrentTitle(part.title);
        setStream('');
        let content = '';

        if (part.kind === 'final') {
          await saveDocument(draft);
          content = 'Document finalisé et sauvegardé avec succès.';
        } else if (part.kind === 'plan' && data.existingPlan?.trim()) {
          content = data.existingPlan.trim();
        } else {
          const analysis = draft.parts.find((p) => p.kind === 'analysis')?.content ?? '';
          const body = draft.parts.filter((p) => p.kind === 'body' && p.completed);
          const targetWords = { court: 6000, moyen: 10000, long: 20000, tres_long: 30000, personnalise: 10000 }[data.length] ?? 10000;
          const sectionCount = Math.max(1, draft.parts.filter((p) => p.kind === 'body').length);

          const instruction =
            part.kind === 'analysis'
              ? 'Analyse le sujet en identifiant la problématique centrale, les objectifs et les hypothèses. Rédige un texte académique fluide et direct.'
              : part.kind === 'plan'
              ? 'Propose uniquement les titres des grands chapitres et sections du document, un titre clair par ligne, sans numérotation artificielle ni dièses.'
              : part.kind === 'revision'
              ? 'Vérifie la rigueur scientifique, la cohérence des transitions conceptuelles et le respect des normes académiques.'
              : `Rédige de façon approfondie la partie « ${part.title} ». Vise environ ${Math.ceil(targetWords / sectionCount)} mots sans raccourcir. Développe avec rigueur scientifique, clarté et précision des concepts.`;

          const prompt = [
            `Document : ${data.title}. Sujet : ${title}. Langue : ${data.language}.`,
            instruction,
            `Consignes : ${data.instructions.slice(0, 7000)}`,
            `Analyse : ${analysis.slice(0, 1500)}`,
            `Plan validé : ${draft.plan.slice(0, 5000)}`,
            `Extraits précédents : ${body.map((p) => `${p.title}\n${p.content.slice(-600)}`).join('\n').slice(-5000)}`,
            'Format : texte brut académique, sans astérisques (*), sans dièses (#) et sans HTML.',
          ].join('\n');

          const attachments = data.attachments
            .filter((f) => ['text', 'pdf', 'image'].includes(f.type))
            .slice(0, 3)
            .map((f) => ({ ...f, mediaType: f.type === 'pdf' ? 'application/pdf' : 'text/plain' } as Attachment));

          content = await streamGeneration(prompt, attachments, abort.signal, (text) => {
            if (!cancelled.current) setStream(text);
          });
        }

        if (abort.signal.aborted || cancelled.current) break;
        draft = {
          ...draftRef.current,
          parts: draftRef.current.parts.map((p) => (p.id === part.id ? { ...p, content, completed: true } : p)),
        };
        if (part.kind === 'plan') {
          draft.plan = content;
          setPlan(content);
        }
        await saveDocument(draft);
        persistLocal(draft);
        setStream('');
        if (part.kind === 'plan') break;
      }
    } catch (issue) {
      if (!abort.signal.aborted && !cancelled.current) {
        setError(issue instanceof Error ? issue.message : 'Rédaction momentanément interrompue.');
        setPaused(true);
      }
    } finally {
      running.current = false;
      if (!cancelled.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (ready) void run();
  }, [ready]);

  const validatePlan = () => {
    const headings = planTitles(plan);
    if (!headings.length) return;
    const filtered = academic
      ? headings.filter((t) => !/^(introduction|conclusion|bibliographie|références)\b/i.test(t))
      : headings;
    const draft = {
      ...draftRef.current,
      approved: true,
      plan,
      parts: [
        ...draftRef.current.parts.filter((p) => p.kind === 'analysis' || p.kind === 'plan'),
        ...documentParts(filtered, academic),
      ],
    };
    persistLocal(draft);
    setPaused(false);
    void run();
  };

  const pause = () => {
    controller.current?.abort();
    setPaused(true);
  };

  const score = progressScore(parts);
  const totalWords = parts
    .filter((p) => p.kind === 'body')
    .map((p) => p.content)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Barre supérieure BERSA avec indicateur de score en direct */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3 shadow-xs">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToHub}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
              title="Retour au centre de rédaction"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A] bg-blue-50 px-2 py-0.5 rounded">
                  {data.category.toUpperCase()}
                </span>
                <span className="text-xs text-slate-600 flex items-center gap-1 font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                  Rédaction assistée
                </span>
              </div>
              <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate max-w-md sm:max-w-lg">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 self-end sm:self-auto">
            {/* Score visuel animé */}
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-full px-3 py-1">
              <span className="text-xs text-slate-600 font-medium">Progression :</span>
              <span className="text-sm font-bold text-[#1E3A8A]">{score}%</span>
              <div className="w-16 sm:w-24 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] transition-all duration-500 rounded-full"
                  style={{ width: `${score}%` }}
                />
              </div>
            </div>

            {paused ? (
              <Button
                onClick={() => {
                  setPaused(false);
                  void run();
                }}
                size="sm"
                className="bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white gap-1.5 text-xs font-medium"
              >
                <Play className="w-3.5 h-3.5" />
                Reprendre
              </Button>
            ) : busy ? (
              <Button
                onClick={pause}
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs font-medium text-slate-700"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause
              </Button>
            ) : null}

            {score >= 100 && (
              <Button
                onClick={() => onTransferToEditor(title, compileDocument(title, parts))}
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs font-medium shadow-xs"
              >
                Ouvrir dans l'Atelier Word
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Message d'état ou reprise transparente */}
        {error && (
          <div className="max-w-6xl mx-auto mt-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between text-xs text-amber-800">
            <span className="flex items-center gap-1.5 font-medium">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              {error}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError('');
                void run();
              }}
              className="text-xs h-7 px-2.5 border-amber-300 bg-white hover:bg-amber-100/50 text-amber-900"
            >
              Relancer la rédaction
            </Button>
          </div>
        )}
      </header>

      {/* Contenu principal : Feuille A4 rigide et progression des sections */}
      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-6 flex flex-col items-center">
        {/* Étape de validation du plan si le plan a été généré automatiquement */}
        {!approved && parts.some((p) => p.id === 'plan' && p.completed) ? (
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl p-6 shadow-sm mb-6">
            <div className="flex items-center gap-2 mb-3">
              <BookOpen className="w-5 h-5 text-[#1E3A8A]" />
              <h2 className="text-base font-bold text-slate-900">Plan proposé pour votre travail</h2>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Vérifiez ou adaptez les titres des grands chapitres avant d'enclencher la rédaction complète.
            </p>
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={8}
              className="w-full text-sm border border-slate-200 rounded-lg p-3 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <div className="mt-4 flex justify-end gap-3">
              <Button
                onClick={validatePlan}
                className="bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white text-xs font-semibold px-5"
              >
                Valider ce plan et commencer la rédaction
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
          </div>
        ) : null}

        {/* Indicateur de la partie en cours de rédaction */}
        {busy && (
          <div className="w-full max-w-[794px] mb-4 bg-white border border-blue-100 rounded-lg px-4 py-2.5 flex items-center justify-between shadow-2xs">
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 text-[#1E3A8A] animate-spin" />
              <span className="text-xs text-slate-700 font-medium">
                Rédaction en cours : <strong className="text-slate-900">{currentTitle}</strong>
              </span>
            </div>
            <span className="text-xs text-slate-600 font-semibold">{totalWords} mots rédigés</span>
          </div>
        )}

        {/* Feuille A4 officielle BERSA (794px, fond blanc, typographie Times New Roman) */}
        <article
          className="w-full max-w-[794px] bg-white border border-slate-200 shadow-lg rounded-sm p-8 sm:p-14 min-h-[1050px]"
          style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: '13pt', lineHeight: 1.6 }}
        >
          <h1 className="text-center font-bold text-xl mb-8 uppercase tracking-wide text-slate-900">
            {title}
          </h1>

          {/* Affichage ordonné des sections déjà rédigées */}
          {parts
            .filter((p) => p.completed && p.content && p.kind !== 'final')
            .map((p) => (
              <section key={p.id} className="mb-8">
                <h2 className="font-bold text-lg mb-3 text-slate-900 border-b border-slate-100 pb-1">
                  {p.title}
                </h2>
                <div className="text-justify text-slate-800 whitespace-pre-wrap">
                  {p.content}
                </div>
              </section>
            ))}

          {/* Section en cours de diffusion directe */}
          {stream && (
            <section className="mb-8 border-l-2 border-[#1E3A8A] pl-4">
              <h2 className="font-bold text-lg mb-3 text-[#1E3A8A]">{currentTitle}</h2>
              <div className="text-justify text-slate-800 whitespace-pre-wrap">{stream}</div>
            </section>
          )}

          {!parts.some((p) => p.completed) && !stream && (
            <div className="text-center py-20 text-slate-600 font-sans text-sm">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#1E3A8A]" />
              Initialisation du document et analyse du sujet...
            </div>
          )}
        </article>
      </main>
    </div>
  );
      }
          
