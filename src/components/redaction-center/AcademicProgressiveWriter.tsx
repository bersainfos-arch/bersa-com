// src/components/redaction-center/AcademicProgressiveWriter.tsx — Partie 1/2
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
  ArrowRight,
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
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const paperEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    cancelled.current = false;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!alive) return;
      const uid = auth.user?.id ?? 'guest_libre';
      userRef.current = uid;
      keyRef.current = `bersa_generation_v4_${uid}_${data.modelId}_${encodeURIComponent(title)}`;

      let draft: Draft = {
        parts: initialParts(data),
        approved: false,
        plan: data.existingPlan?.trim() ?? '',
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
        keyRef.current = `bersa_generation_v4_guest_${data.modelId}_${encodeURIComponent(title)}`;
        const draft: Draft = {
          parts: initialParts(data),
          approved: false,
          plan: data.existingPlan?.trim() ?? '',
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

        // Arrêt automatique dès que le plan est prêt pour validation utilisateur
        if (part.id === 'plan' && part.completed) break;
        if (!draft.approved && draft.parts.some((p) => p.id === 'plan' && p.completed)) break;

        setStream('');
        let content = '';

        if (part.kind === 'final') {
          await saveDocument(draft);
          content = 'Mise en page finale conforme et table des matières intégrée.';
        } else if (part.kind === 'plan' && data.existingPlan?.trim()) {
          // Conserver fidèlement le plan soumis sans inventer de littérature
          content = data.existingPlan.trim();
        } else {
          const analysis = draft.parts.find((p) => p.kind === 'analysis')?.content ?? '';
          const body = draft.parts.filter((p) => p.kind === 'body' && p.completed);
          const targetWords = { court: 6000, moyen: 10000, long: 20000, tres_long: 30000, personnalise: 10000 }[data.length] ?? 10000;
          const sectionCount = Math.max(1, draft.parts.filter((p) => p.kind === 'body').length);

          const instruction =
            part.kind === 'analysis'
              ? 'Étape 1 - Analyse & cadrage : analyse rigoureusement le sujet, pose la problématique, les hypothèses et le choix méthodologique.'
              : part.kind === 'research'
              ? 'Étape 2 - Recherche : recense les textes juridiques applicables (RDC, OHADA, International), jurisprudence et doctrine vérifiée.'
              : part.kind === 'plan'
              ? 'Étape 3 - Plan : structure purement scientifique et numérotée en chapitres ou parties, sections et paragraphes. AUCUN texte littéraire.'
              : part.kind === 'references'
              ? 'Étape 5 - Références : bibliographie intégrale catégorisée (I. Instruments juridiques, II. Jurisprudence, III. Doctrine, IV. Documents officiels, V. Webographie avec date et heure).'
              : `Étape 4 - Rédaction : rédige la section « ${part.title} » avec densité scientifique (~${Math.ceil(targetWords / sectionCount)} mots). Sépare chaque idée par un paragraphe aéré. Tous les titres numérotés en gras.`;

          const prompt = [
            `Titre : ${data.title}. Sujet : ${title}. Langue : ${data.language}.`,
            instruction,
            `Instructions utilisateur : ${data.instructions.slice(0, 7000)}`,
            `Cadrage initial : ${analysis.slice(0, 1500)}`,
            `Plan officiel validé : ${draft.plan.slice(0, 5000)}`,
            `Extraits précédents : ${body.map((p) => `${p.title}\n${p.content.slice(-400)}`).join('\n').slice(-4000)}`,
            'Règle stricte : style académique impeccable, titres en gras, aucun astérisque (*), aucun dièse (#).',
          ].join('\n');

          const attachments = data.attachments
            .filter((f) => ['text', 'pdf', 'image'].includes(f.type))
            .slice(0, 3)
            .map((f) => ({ ...f, mediaType: f.type === 'pdf' ? 'application/pdf' : 'text/plain' } as Attachment));

          content = await streamGeneration(prompt, attachments, abort.signal, (text) => {
            if (!cancelled.current) {
              setStream(text);
              // Défilement automatique fluide de la feuille pour suivre le texte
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
  const isPlanReadyForValidation = !approved && parts.some((p) => p.id === 'plan' && p.completed);

  const handleOpenDocument = () => {
    const html = compileDocument(title, parts, plan, data);
    onTransferToEditor(title, html);
  };
// src/components/redaction-center/AcademicProgressiveWriter.tsx — Partie 2/2 (Rendu JSX fixe)

  return (
    <div className="h-screen max-h-screen flex flex-col overflow-hidden bg-[#F0F4F8] font-sans select-none sm:select-auto">
      {/* 1. EN-TÊTE FIXE SUPÉRIEUR AVEC VRAI LOGO BERSA */}
      <header className="shrink-0 z-30 bg-gradient-to-r from-[#0A192F] via-[#102A4C] to-[#1E3A8A] text-white px-3 sm:px-6 py-2.5 shadow-md flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackToHub}
            className="p-1.5 rounded-lg text-white/90 hover:bg-white/10 transition-colors"
            title="Retour au centre"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Logo BERSA"
              className="w-8 h-8 rounded-lg object-contain bg-white/10 p-0.5 border border-white/20 shadow-xs"
            />
            <div className="leading-tight">
              <div className="text-sm sm:text-base font-bold tracking-wide text-white">
                BERSA IA
              </div>
              <div className="text-[11px] text-amber-300 font-medium tracking-wide">
                Berceau du Savoir
              </div>
            </div>
          </div>
        </div>

        {/* Badge d'état fixe */}
        <div className="bg-[#0B4D26] border border-emerald-500/40 rounded-full px-3 py-1 flex items-center gap-2 shadow-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-xs font-bold text-white tracking-wide">
            {score === 100 ? 'Terminé' : 'En cours'}
          </span>
        </div>
      </header>

      {/* 2. RUBAN DES DEUX SCORES CIRCULAIRES DYNAMIQUES (FIXE) */}
      <section className="shrink-0 z-20 bg-white border-b border-slate-200 px-4 py-2.5 shadow-xs flex items-center justify-around sm:justify-center sm:gap-16">
        {/* Score Avancement dynamique */}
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

        {/* Score Qualité dynamique */}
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

      {/* 3. BARRE DES 6 ÉTAPES HORIZONTALES (FIXE) */}
      <section className="shrink-0 z-20 bg-white border-b border-slate-200 px-2 sm:px-6 py-2 overflow-x-auto">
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

      {/* 4. SEULE LA FEUILLE DÉFILE AU CENTRE AVEC DÉFILEMENT AUTOMATIQUE */}
      <main
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain px-2 sm:px-6 py-4 flex flex-col items-center"
      >
        {/* Modale de validation ou retouche du plan */}
        {isPlanReadyForValidation && (
          <div className="w-full max-w-[820px] bg-white border-2 border-[#1E3A8A] rounded-xl p-4 sm:p-5 shadow-lg mb-4 animate-in fade-in">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-[#1E3A8A]" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Plan scientifique à valider
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                Étape 3 / 6
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-2">
              Vous pouvez ajuster les intitulés ci-dessous avant le lancement de la rédaction intégrale :
            </p>
            <textarea
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={8}
              className="w-full text-xs sm:text-sm border border-slate-300 rounded-lg p-3 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
            />
            <div className="flex justify-end mt-3">
              <Button
                onClick={validatePlan}
                className="bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white font-bold text-xs sm:text-sm px-5 py-2 rounded-lg gap-2 shadow-md"
              >
                <span>Valider le plan et lancer la rédaction</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {/* Véritable feuille A4 agrandie (max-w-[820px]) comme dans l'Atelier Word */}
        <article className="w-full max-w-[820px] min-h-[850px] bg-white border border-slate-200 shadow-xl rounded-sm p-4 sm:p-10 text-[#111827] flex flex-col transition-all">
          {/* En-tête académique */}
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

          <h1 className="text-center text-sm sm:text-base font-black uppercase text-[#1E3A8A] tracking-wide mb-6 pb-2 border-b border-slate-100">
            <strong>{title}</strong>
          </h1>

          {/* Corps rédigé : texte en police normale, aéré et titres séparés en gras */}
          <div className="space-y-4 text-justify font-serif text-[11.5pt] sm:text-[12.5pt] leading-[1.6]">
            {parts
              .filter((p) => (p.kind === 'body' || p.kind === 'references') && p.completed)
              .map((p) => (
                <section key={p.id} className="pt-2">
                  <h2 className="font-sans font-bold text-xs sm:text-sm text-[#0F172A] uppercase tracking-wide mb-2.5">
                    <strong>{cleanDocumentText(p.title)}</strong>
                  </h2>
                  {p.content.split(/\n\s*\n/).map((para, i) => (
                    <p key={i} className="mb-3.5 text-justify indent-6">
                      {cleanDocumentText(para)}
                    </p>
                  ))}
                </section>
              ))}

            {/* Partie en cours de rédaction en streaming */}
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

      {/* 5. LES 4 COMMANDES INFÉRIEURES STATIQUES ET FIXES SUR MOBILE */}
      <footer className="shrink-0 z-30 bg-white/95 backdrop-blur-sm border-t border-slate-200 px-3 sm:px-6 py-2.5 shadow-lg max-w-4xl mx-auto w-full">
        <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
          {/* 1. Pause / Reprendre */}
          {paused ? (
            <Button
              onClick={() => {
                setPaused(false);
                void run();
              }}
              variant="outline"
              className="border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-2xs"
            >
              <Play className="w-3.5 h-3.5 text-[#1E3A8A] fill-[#1E3A8A]" />
              <span>Reprendre</span>
            </Button>
          ) : (
            <Button
              onClick={pause}
              variant="outline"
              disabled={!busy}
              className="border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-2xs"
            >
              <Pause className="w-3.5 h-3.5 text-[#1E3A8A] fill-[#1E3A8A]" />
              <span>Pause</span>
            </Button>
          )}

          {/* 2. Étapes */}
          <Button
            onClick={() => setShowStepsModal(true)}
            variant="outline"
            className="border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-2xs"
          >
            <ListOrdered className="w-3.5 h-3.5 text-[#1E3A8A]" />
            <span>Étapes</span>
          </Button>

          {/* 3. Document / Ouvrir */}
          {score === 100 ? (
            <Button
              onClick={handleOpenDocument}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-xs animate-bounce"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Ouvrir</span>
            </Button>
          ) : (
            <Button
              onClick={handleOpenDocument}
              variant="outline"
              className="border-blue-200 bg-white hover:bg-blue-50 text-[#1E3A8A] font-semibold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-2xs"
            >
              <FileDown className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>Document</span>
            </Button>
          )}

          {/* 4. Annuler */}
          <Button
            onClick={onBackToHub}
            className="bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-[11px] sm:text-xs h-10 px-1 sm:px-3 rounded-xl gap-1 shadow-xs"
          >
            <X className="w-3.5 h-3.5 stroke-[3]" />
            <span>Annuler</span>
          </Button>
        </div>
      </footer>

      {/* MODALE DÉTAILLÉE DU BOUTON ÉTAPES */}
      {showStepsModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in">
          <div className="bg-white rounded-2xl w-full max-w-md p-4 sm:p-5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ListOrdered className="w-5 h-5 text-[#1E3A8A]" />
                <h3 className="font-bold text-sm sm:text-base text-slate-900">Progression par étape</h3>
              </div>
              <button
                onClick={() => setShowStepsModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              {parts.map((p, i) => (
                <div
                  key={p.id}
                  className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${
                    p.completed
                      ? 'bg-blue-50/60 border-blue-200 text-blue-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate pr-2">
                    <span className="w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 bg-white border">
                      {p.completed ? <Check className="w-3 h-3 text-emerald-600" /> : i + 1}
                    </span>
                    <span className="font-medium truncate">{p.title}</span>
                  </div>
                  <span className="font-bold shrink-0">{p.completed ? 'Terminé' : `${Math.round(p.weight)}%`}</span>
                </div>
              ))}
            </div>
            <Button
              onClick={() => setShowStepsModal(false)}
              className="w-full bg-[#1E3A8A] text-white text-xs py-2 rounded-xl"
            >
              Fermer
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
