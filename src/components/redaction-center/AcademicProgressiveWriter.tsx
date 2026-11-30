import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronLeft, Loader2, Pause, Play, ArrowRight, BookOpen, Sparkles } from 'lucide-react';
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
      if (!auth.user) {
        setError('Connectez-vous pour commencer la rédaction. Vos données restent conservées.');
        return;
      }
      userRef.current = auth.user.id;
      keyRef.current = `bersa_generation_v2_${auth.user.id}_${data.modelId}_${encodeURIComponent(title)}`;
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
      if (alive) setError('Connexion indisponible. Vérifiez votre connexion internet.');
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
    const { error: issue } = await supabase.from('user_docs').upsert({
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
    if (issue) throw new Error('Enregistrement cloud momentanément indisponible. Le brouillon local est préservé.');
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
  const done = parts.filter((p) => p.completed).length;
  const waitingPlan = ready && !approved && parts.some((p) => p.id === 'plan' && p.completed);
  const visible = parts.filter((p) => p.kind === 'body' && p.content);

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex flex-col font-sans">
      {/* Barre supérieure BERSA avec progression temps réel */}
      <header className="sticky top-0 z-30 bg-[#1E3A8A] text-white shadow-md border-b border-blue-900 px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              onClick={() => {
                pause();
                onBackToHub();
              }}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors flex items-center justify-center shrink-0"
              title="Retour aux documents"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-sm sm:text-base font-bold font-serif truncate">{title}</h1>
              <p className="text-xs text-blue-200 flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${busy ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                {waitingPlan
                  ? 'Validation de la structure du plan'
                  : paused
                  ? 'Rédaction en pause'
                  : score === 100
                  ? 'Document prêt et assemblé'
                  : currentTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end">
            <div className="flex items-center gap-2">
              <span className="text-xs text-blue-200 font-medium">
                {done}/{parts.length} parties
              </span>
              <strong className="text-lg font-bold text-amber-300 tabular-nums">{score} %</strong>
            </div>

            <div className="flex items-center gap-2">
              {!waitingPlan && score < 100 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={busy ? pause : () => void run()}
                  disabled={!ready}
                  className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-8 flex items-center gap-1.5"
                >
                  {busy ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {busy ? 'Pause' : 'Reprendre'}
                </Button>
              )}

              {score === 100 && (
                <Button
                  size="sm"
                  onClick={() => onTransferToEditor(title, compileDocument(title, parts))}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs h-8 flex items-center gap-1.5 shadow"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ouvrir dans l'Atelier Word
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Jauge de progression dynamique */}
        <div className="w-full bg-blue-950/60 h-2 mt-2 rounded-full overflow-hidden shadow-inner">
          <div
            className="bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 h-full transition-all duration-500 ease-out"
            style={{ width: `${score}%` }}
          />
        </div>
      </header>

      {/* Message d'état ou avertissement */}
      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-800 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Espace central de lecture et d'écriture */}
      <main className="flex-1 p-4 sm:p-6 overflow-y-auto flex justify-center">
        {waitingPlan ? (
          /* Étape de validation et retouche du plan */
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 my-auto">
            <div className="flex items-center gap-2.5 text-[#1E3A8A] dark:text-blue-400">
              <BookOpen className="w-5 h-5" />
              <h2 className="text-lg font-bold font-serif">Valider la structure scientifique du plan</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Voici les grandes lignes proposées. Vous pouvez retoucher un intitulé ou ordonner les chapitres avant le
              lancement de la rédaction continue.
            </p>
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={12}
              className="w-full p-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono leading-relaxed focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <Button
              onClick={validatePlan}
              disabled={!plan.trim()}
              className="w-full sm:w-auto bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white font-bold px-6 py-2.5 rounded-lg flex items-center justify-center gap-2 shadow-md"
            >
              <Check className="w-4 h-4" />
              Valider ce plan et commencer la rédaction
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        ) : (
          /* Feuille A4 rigide blanche (794 px) avec typographie académique */
          <div className="w-full max-w-[794px] min-h-[1123px] bg-white text-slate-900 shadow-2xl rounded-sm border border-slate-200 p-10 sm:p-16 my-4 transition-all">
            {/* Titre académique */}
            <h1 className="text-xl sm:text-2xl font-bold font-serif text-center uppercase tracking-wide border-b border-slate-300 pb-6 mb-8 leading-snug text-slate-900">
              {title}
            </h1>

            {/* Sections rédigées */}
            <div className="space-y-8 text-justify font-serif text-[13pt] leading-[1.6]">
              {visible.map((p) => (
                <section key={p.id} className="space-y-3">
                  <h2 className="text-base sm:text-lg font-bold uppercase tracking-wider text-[#1E3A8A] border-l-2 border-[#1E3A8A] pl-3">
                    {p.title}
                  </h2>
                  {p.content
                    .split(/\n\s*\n/)
                    .filter(Boolean)
                    .map((para, i) => (
                      <p key={i} className="indent-6">
                        {para}
                      </p>
                    ))}
                </section>
              ))}

              {/* Streaming en direct de la partie en cours */}
              {busy && stream && (
                <section className="space-y-3 animate-in fade-in">
                  <h2 className="text-base sm:text-lg font-bold uppercase tracking-wider text-[#1E3A8A] border-l-2 border-[#1E3A8A] pl-3 flex items-center gap-2">
                    {currentTitle}
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block" />
                  </h2>
                  {stream
                    .split(/\n\s*\n/)
                    .filter(Boolean)
                    .map((para, i) => (
                      <p key={i} className="indent-6">
                        {para}
                      </p>
                    ))}
                </section>
              )}

              {/* Indicateur de préparation silencieuse */}
              {busy && !stream && (
                <div className="flex items-center justify-center gap-2 py-8 text-slate-400 italic text-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-[#1E3A8A]" />
                  <span>Rédaction de « {currentTitle} » en cours...</span>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
      }
            
