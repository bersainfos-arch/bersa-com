import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Check,
  CheckCircle2,
  Pause,
  Play,
  ListOrdered,
  FileDown,
  X,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { Attachment } from '@/lib/attachments';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import {
  cleanDocumentText,
  compileDocument,
  documentParts,
  getCurrentStep,
  initialParts,
  isAcademicDocument,
  planTitles,
  progressScore,
  qualityScore,
  type GenerationPart,
  type StepKey,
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

const STEP_LABELS: { key: StepKey; label: string; num: number }[] = [
  { key: 'analysis', label: 'Analyse', num: 1 },
  { key: 'research', label: 'Recherche', num: 2 },
  { key: 'plan', label: 'Plan', num: 3 },
  { key: 'writing', label: 'Rédaction', num: 4 },
  { key: 'references', label: 'Références', num: 5 },
  { key: 'final', label: 'Finalisation', num: 6 },
];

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
  const [showStepsModal, setShowStepsModal] = useState(false);

  const draftRef = useRef<Draft>({ parts: [], approved: false, plan: '', documentId: '' });
  const keyRef = useRef('');
  const userRef = useRef('');
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const cancelled = useRef(false);
  const transferred = useRef(false);
  const paperEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    cancelled.current = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!alive) return;
      const uid = auth.user?.id ?? 'guest_libre';
      userRef.current = uid;
      keyRef.current = `bersa_generation_v3_${uid}_${data.modelId}_${encodeURIComponent(title)}`;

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
        keyRef.current = `bersa_generation_v3_guest_${data.modelId}_${encodeURIComponent(title)}`;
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
    const html = compileDocument(title, draft.parts, draft.plan, data);
    if (!userRef.current || userRef.current === 'guest_libre') return;
    try {
      await supabase.from('user_docs').upsert({
        id: draft.documentId,
        user_id: userRef.current,
        title: title.slice(0, 200),
        category: data.category,
        content: html,
        word_count: draft.parts
          .filter((p) => p.kind === 'body' || p.kind === 'references')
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
            onTransferToEditor(title, compileDocument(title, draft.parts, draft.plan, data));
          }
          break;
        }

        if (part.id === 'plan' && part.completed) break;
        if (!draft.approved && draft.parts.some((p) => p.id === 'plan' && p.completed)) break;

        setStream('');
        let content = '';

        if (part.kind === 'final') {
          await saveDocument(draft);
          content = 'Mise en page A4 achevée avec table des matières ordonnée.';
        } else if (part.kind === 'plan' && data.existingPlan?.trim()) {
          content = data.existingPlan.trim();
        } else {
          const analysis = draft.parts.find((p) => p.kind === 'analysis')?.content ?? '';
          const body = draft.parts.filter((p) => p.kind === 'body' && p.completed);
          const targetWords = { court: 6000, moyen: 10000, long: 20000, tres_long: 30000, personnalise: 10000 }[data.length] ?? 10000;
          const sectionCount = Math.max(1, draft.parts.filter((p) => p.kind === 'body').length);

          const instruction =
            part.kind === 'analysis'
              ? 'Analyse le sujet avec rigueur : contexte précis, problématique scientifique, hypothèses de départ et choix méthodologique.'
              : part.kind === 'research'
              ? 'Mène des recherches précises : cite des lois officielles (notamment RDC, OHADA et international), doctrine vérifiée et jurisprudence.'
              : part.kind === 'plan'
              ? 'Élabore le plan scientifique détaillé sans texte explicatif : uniquement les titres numérotés en chapitres ou parties, sections et paragraphes.'
              : part.kind === 'references'
              ? 'Rédige la bibliographie intégrale catégorisée et numérotée : I. Instruments juridiques, II. Jurisprudence, III. Doctrine (Ouvrages, Articles, Thèses/Mémoires), IV. Documents officiels, V. Webographie avec date et heure.'
              : `Rédige de façon approfondie la section « ${part.title} ». Vise environ ${Math.ceil(targetWords / sectionCount)} mots sans raccourcir. Titres en gras, citations parentétiques authentiques (Auteur, Année, p. X) et argumentation scientifique dense.`;

          const prompt = [
            `Document : ${data.title}. Sujet : ${title}. Langue : ${data.language}.`,
            instruction,
            `Instructions utilisateur : ${data.instructions.slice(0, 7000)}`,
            `Cadrage initial : ${analysis.slice(0, 1500)}`,
            `Plan validé : ${draft.plan.slice(0, 5000)}`,
            `Extraits précédents : ${body.map((p) => `${p.title}\n${p.content.slice(-400)}`).join('\n').slice(-4000)}`,
            'Règles strictes : texte académique pur, sans astérisques (*), sans dièses (#), sans mentions "Partie 1" parasites.',
          ].join('\n');

          const attachments = data.attachments
            .filter((f) => ['text', 'pdf', 'image'].includes(f.type))
            .slice(0, 3)
            .map((f) => ({ ...f, mediaType: f.type === 'pdf' ? 'application/pdf' : 'text/plain' } as Attachment));

          content = await streamGeneration(prompt, attachments, abort.signal, (text) => {
            if (!cancelled.current) {
              setStream(text);
              paperEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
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
        ...draftRef.current.parts.filter((p) => p.kind === 'analysis' || p.kind === 'research' || p.kind === 'plan'),
        ...documentParts(filtered, academic, data.modelId),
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
  const quality = qualityScore(parts);
  const currentStep = getCurrentStep(parts);
  const activeStepIndex = STEP_LABELS.findIndex((s) => s.key === currentStep);

  const handleOpenDocument = () => {
    const html = compileDocument(title, parts, plan, data);
    onTransferToEditor(title, html);
  };

  return (
    <div className="min-h-screen bg-[#F0F4F8] flex flex-col font-sans select-none sm:select-auto">
      {/* 1. En-tête compact BERSA AI */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-[#0A192F] via-[#102A4C] to-[#1E3A8A] text-white px-3 sm:px-6 py-2.5 shadow-md flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackToHub}
            className="p-1.5 rounded-lg text-white/90 hover:bg-white/10 transition-colors"
            title="Retour au centre"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-white/10 flex items-center justify-center border border-white/20">
              <BookOpen className="w-4 h-4 text-amber-300" />
            </div>
            <div className="leading-tight">
              <div className="text-sm sm:text-base font-bold tracking-wide flex items-center gap-1.5">
                BERSA AI
              </div>
              <div className="text-[11px] text-blue-200/80 font-normal">
                Mon atelier de rédaction
              </div>
            </div>
          </div>
        </div>

        {/* Statut En cours vert forêt */}
        <div className="bg-[#0B4D26] border border-emerald-500/40 rounded-full px-3 py-1 flex items-center gap-2 shadow-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs font-bold text-white tracking-wide">En cours</span>
        </div>
      </header>

      {/* 2. Ruban des deux scores circulaires */}
      <section className="bg-white border-b border-slate-200 px-4 py-2.5 shadow-xs flex items-center justify-around sm:justify-center sm:gap-16">
        {/* Avancement (Bleu) */}
        <div className="flex items-center gap-3">
          <div className="relative w-11 h-11 flex items-center justify-center">
            <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-blue-100"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-[#1D4ED8] transition-all duration-500"
                strokeDasharray={`${score}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <span className="absolute text-[11px] font-black text-[#1D4ED8]">{score}%</span>
          </div>
          <span className="text-sm font-bold text-[#0A192F]">Avancement</span>
        </div>

        <div className="h-8 w-px bg-slate-200" />

        {/* Qualité (Vert) */}
        <div className="flex items-center gap-3">
          <div className="relative w-11 h-11 flex items-center justify-center">
            <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-emerald-100"
                strokeWidth="3.5"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="text-emerald-600 transition-all duration-500"
                strokeDasharray={`${quality}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            <span className="absolute text-[11px] font-black text-emerald-700">{quality}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold text-[#0A192F]">Qualité</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-100" />
          </div>
        </div>
      </section>

      {/* 3. Pipeline des 6 étapes horizontales */}
      <section className="bg-white border-b border-slate-200 px-2 sm:px-6 py-2 overflow-x-auto">
        <div className="max-w-2xl mx-auto flex items-center justify-between min-w-[340px] relative">
          <div className="absolute top-3 left-4 right-4 h-0.5 bg-slate-200 -z-0" />
          {STEP_LABELS.map((step, idx) => {
            const isCompleted = idx < activeStepIndex;
            const isActive = idx === activeStepIndex;
            return (
              <div key={step.key} className="flex flex-col items-center relative z-10 px-1">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                    isCompleted
                      ? 'bg-[#1D4ED8] text-white shadow-xs'
                      : isActive
                      ? 'bg-[#1D4ED8] text-white ring-4 ring-blue-100'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : step.num}
                </div>
                <span
                  className={`text-[10px] sm:text-[11px] mt-1 font-medium transition-colors ${
                    isActive ? 'text-[#1D4ED8] font-bold' : isCompleted ? 'text-slate-700' : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
                {isActive && <div className="w-6 h-0.5 bg-[#1D4ED8] mt-0.5 rounded-full" />}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Feuille A4 rigide au premier plan */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-2 sm:px-6 py-3 sm:py-5 flex flex-col items-center">
        {/* Modale ou zone de validation de plan */}
        {!approved && parts.some((p) => p.id === 'plan' && p.completed) && (
          <div className="w-full bg-white border-2 border-blue-200 rounded-xl p-4 sm:p-6 shadow-md mb-4 animate-in fade-in">
            <div className="flex items-center gap-2 mb-2">
              <BookOpen className="w-5 h-5 text-[#1E3A8A]" />
              <h2 className="text-sm sm:text-base font-bold text-slate-900">Plan scientifique validé</h2>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Le plan sera automatiquement placé en fin de document comme table des matières après la bibliographie.
            </p>
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={7}
              className="w-full text-xs sm:text-sm border border-slate-300 rounded-lg p-3 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <div className="flex justify-end gap-2 mt-3">
              <Button
                onClick={validatePlan}
                size="sm"
                className="bg-[#1E3A8A] hover:bg-[#1E3A8A]/90 text-white font-semibold text-xs"
              >
                Valider et commencer la rédaction
              </Button>
            </div>
          </div>
        )}

        {/* Véritable feuille A4 blanche rigide */}
        <article className="w-full max-w-[794px] min-h-[750px] sm:min-h-[920px] bg-white border border-slate-200 shadow-xl rounded-t-sm p-5 sm:p-12 text-[#111827] flex flex-col transition-all">
          {/* En-tête académique officiel */}
          {data.country && (
            <div className="text-center font-bold text-xs sm:text-sm uppercase tracking-wide text-[#0A192F] mb-1">
              <strong>{data.country}</strong>
            </div>
          )}
          {data.institution && (
            <div className="text-center font-bold text-xs sm:text-sm uppercase tracking-wide text-[#0A192F] mb-3">
              <strong>{data.institution}</strong>
            </div>
          )}

          <h1 className="text-center text-sm sm:text-lg font-black uppercase text-[#1E3A8A] tracking-wider mb-6 pb-2 border-b border-slate-100">
            <strong>{title}</strong>
          </h1>

          {/* Corps du texte rédigé */}
          <div className="space-y-4 text-justify font-serif text-[12pt] sm:text-[13pt] leading-[1.6]">
            {parts
              .filter((p) => (p.kind === 'body' || p.kind === 'references') && p.completed)
              .map((p) => (
                <section key={p.id} className="pt-2">
                  <h2 className="font-sans font-bold text-xs sm:text-sm text-[#0F172A] uppercase tracking-wide mb-2">
                    <strong>{cleanDocumentText(p.title)}</strong>
                  </h2>
                  {p.content.split(/\n\s*\n/).map((para, i) => (
                    <p key={i} className="mb-3 text-justify indent-6">
                      {cleanDocumentText(para)}
                    </p>
                  ))}
                </section>
              ))}

            {/* Partie en cours de streaming avec curseur bleu clignotant */}
            {stream && (
              <section className="pt-2 text-justify">
                <p className="mb-2 text-justify indent-6">
                  {cleanDocumentText(stream)}
                  <span className="inline-block w-0.5 h-4 bg-[#0284C7] ml-1 animate-pulse align-middle" />
                </p>
              </section>
            )}
          </div>
          <div ref={paperEndRef} />
        </article>
      </main>

      {/* 5. Commandes inférieures compactes : Pause, Étapes, Document, Annuler */}
      <footer className="sticky bottom-0 z-30 bg-white/95 backdrop-blur-sm border-t border-slate-200 px-3 sm:px-6 py-2.5 shadow-lg flex items-center justify-between gap-2 max-w-4xl mx-auto w-full">
        {/* Pause / Reprendre */}
        {paused ? (
          <Button
            onClick={() => {
              setPaused(false);
              void run();
            }}
            variant="outline"
            className="flex-1 sm:flex-initial border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-xs sm:text-sm h-10 px-3 sm:px-5 rounded-2xl gap-1.5 shadow-2xs"
          >
            <Play className="w-4 h-4 text-[#1E3A8A] fill-[#1E3A8A]" />
            Reprendre
          </Button>
        ) : (
          <Button
            onClick={pause}
            variant="outline"
            disabled={!busy}
            className="flex-1 sm:flex-initial border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-xs sm:text-sm h-10 px-3 sm:px-5 rounded-2xl gap-1.5 shadow-2xs"
          >
            <Pause className="w-4 h-4 text-[#1E3A8A] fill-[#1E3A8A]" />
            Pause
          </Button>
        )}

        {/* Étapes */}
        <Button
          onClick={() => setShowStepsModal(!showStepsModal)}
          variant="outline"
          className="flex-1 sm:flex-initial border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-xs sm:text-sm h-10 px-3 sm:px-5 rounded-2xl gap-1.5 shadow-2xs"
        >
          <ListOrdered className="w-4 h-4 text-[#1E3A8A]" />
          Étapes
        </Button>

        {/* Document (Ouvre dans l'Atelier Word) */}
        <Button
          onClick={handleOpenDocument}
          variant="outline"
          className="flex-1 sm:flex-initial border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-xs sm:text-sm h-10 px-3 sm:px-5 rounded-2xl gap-1.5 shadow-2xs"
        >
          <FileDown className="w-4 h-4 text-[#1E3A8A]" />
          Document
        </Button>

        {/* Annuler (Rouge vif) */}
        <Button
          onClick={onBackToHub}
          className="flex-1 sm:flex-initial bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs sm:text-sm h-10 px-3 sm:px-5 rounded-2xl gap-1.5 shadow-xs"
        >
          <X className="w-4 h-4 stroke-[3]" />
          Annuler
        </Button>
      </footer>
    </div>
  );
}
