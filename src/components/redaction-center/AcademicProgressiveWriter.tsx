import { useState } from 'react';
import { Check, Pause, Play, ListOrdered, FileDown, X, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import { canOpenDocument, cleanPlanFormatting, compileDocument, getCurrentStep, planTitles, progressScore, qualityScore, PHASE_SECONDS } from '@/lib/redaction-center/generation-progress';
import { useProgressiveGeneration } from './useProgressiveGeneration';
import { countDocumentWords, requestedDocumentWordCount } from '@/lib/redaction-center/academic-prompts';
import { GenerationPaper } from './GenerationPaper';

const STEPS = [
  { key: 'analysis', label: 'Analyse' },
  { key: 'research', label: 'Recherche' },
  { key: 'plan', label: 'Plan' },
  { key: 'writing', label: 'Rédaction' },
  { key: 'references', label: 'Références' },
  { key: 'annexes', label: 'Annexes' },
  { key: 'final', label: 'Finalisation' }
];

function Ring({ value, label, success = false }: { value: number; label: string; success?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className={`relative h-10 w-10 ${success ? 'text-success' : 'text-primary'}`}>
        <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90" aria-hidden="true">
          <circle cx="18" cy="18" r="15.9" stroke="currentColor" strokeWidth="3" fill="none" className="opacity-15" />
          <circle cx="18" cy="18" r="15.9" stroke="currentColor" strokeWidth="3" fill="none" strokeDasharray={`${value} 100`} className="transition-all duration-500" />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-[10px] font-bold">{value}%</span>
      </div>
      <span className="text-xs font-semibold">{label}</span>
    </div>
  );
}

interface Props {
  data: GenerationFormData;
  onTransferToEditor: (title: string, html: string) => void;
  onBackToHub: () => void;
}

export function AcademicProgressiveWriter({ data, onTransferToEditor, onBackToHub }: Props) {
  const g = useProgressiveGeneration(data);
  const [showPlan, setShowPlan] = useState(false);
  const score = progressScore(g.parts, g.stream);
  const current = getCurrentStep(g.parts);
  const visibleSteps = STEPS;
  const active = visibleSteps.findIndex(s => s.key === current);
  const currentPart = g.parts.find(p => !p.completed);

  // Le plan est systématiquement présenté pour reformulation ou validation, sans être court-circuité
  const researchComplete = /roman/.test(data.modelId) || !g.parts.some(p => p.kind === 'research' && !p.completed);
  const planReady = researchComplete && !g.planApproved && g.parts.some(p => p.kind === 'plan' && p.completed);
  const planGenerating = researchComplete && !g.planApproved && currentPart?.kind === 'plan' && g.busy;
  const minimum = current === 'analysis' || current === 'research' || current === 'plan' ? PHASE_SECONDS[current] : 0;
  const title = data.subject || data.title;
  const readyToOpen = canOpenDocument(g.parts);

  const hasWritingStarted = g.parts.some(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && (p.completed || p.content.length > 0)) || Boolean(g.stream && (currentPart?.kind === 'body' || currentPart?.kind === 'references' || currentPart?.kind === 'annexes'));
  
  const countedText = hasWritingStarted ? g.parts.filter(p => p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes').map(p =>
    currentPart && p.id === currentPart.id ? (g.stream || p.content) : p.content
  ).join(' ') : '';

  const actualWordCount = hasWritingStarted ? countDocumentWords(countedText) : 0;
  const requestedWordCount = requestedDocumentWordCount(data);
  const returnedSources = g.sources.filter(source => source.origin !== 'google-query' && /^https?:\/\//i.test(source.url));

  const open = () => {
    if (!readyToOpen) return;
    g.clearActive();
    onTransferToEditor(title, compileDocument(title, g.parts, g.plan, data));
  };

  return (
    <div className="generation-screen">
      <header className="shrink-0 bg-royal text-royal-foreground px-3 py-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="BERSA" className="h-8 w-8 object-contain" />
          <div>
            <div className="text-sm font-bold">BERSA</div>
            <div className="text-[11px] text-gold">Berceau du savoir</div>
          </div>
        </div>
        <span className="text-[11px] flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-success" />
          {readyToOpen ? 'Terminé' : planReady ? 'Validation' : g.paused ? 'En pause' : 'En cours'}
        </span>
      </header>

      <section className="shrink-0 bg-card border-b border-border py-2 flex justify-around" aria-label="Scores de génération">
        <Ring value={readyToOpen ? 100 : score} label="Avancement" />
        <Ring value={qualityScore(g.parts, requestedWordCount, /memoire|these/i.test(data.modelId))} label="Conformité" success />
      </section>

      <nav className="shrink-0 bg-card border-b border-border px-1 py-2 flex justify-between" aria-label="Progression">
        {visibleSteps.map((s, i) => (
          <div key={s.key} className={`flex-1 min-w-0 flex flex-col items-center gap-1 ${i === active ? 'text-primary' : 'text-muted-foreground'}`}>
            <span className={`h-5 w-5 grid place-items-center rounded-full text-[10px] ${i <= active || readyToOpen ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
              {i < active || readyToOpen ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span className="text-[9px] sm:text-[11px] truncate max-w-full">{s.label}</span>
          </div>
        ))}
      </nav>

        <div className="shrink-0 min-h-10 bg-card border-b border-border px-3 py-2 text-xs text-muted-foreground flex items-center justify-between gap-3 shadow-sm" role="status">
        <div className="flex items-center gap-2 truncate flex-1 min-w-0">
          {g.busy && <span className="h-2.5 w-2.5 rounded-full bg-blue-600 animate-ping shrink-0" />}
          <div className="flex flex-col truncate">
            <span className="font-semibold text-foreground truncate text-[11px] sm:text-xs">
              {readyToOpen
                ? '✓ Document universitaire prêt à être ouvert dans l’Atelier'
                : planReady
                ? 'Plan prêt à être validé ou reformulé'
                : g.status}
            </span>
            {currentPart && currentPart.kind === 'body' && !readyToOpen && (
              <span className="text-[10px] text-muted-foreground truncate">
                Progression : {currentPart.title}
              </span>
            )}
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-1.5 font-mono text-[10px] sm:text-[11px] tabular-nums bg-muted/60 px-2 py-1 rounded border border-border/50" aria-live="polite">
          <span className="font-semibold text-foreground">{actualWordCount.toLocaleString('fr-FR')}</span>
          <span className="text-muted-foreground">/</span>
          <span>{requestedWordCount.toLocaleString('fr-FR')} mots</span>
        </div>
      </div>
        {minimum > 0 && g.busy && (
          <span className="shrink-0 font-mono text-[11px]">
            {Math.min(g.elapsed, minimum)} / {minimum} s
          </span>
        )}
      </div>

      {g.error && <div role="alert" className="shrink-0 bg-card text-destructive px-3 py-2 text-xs">{g.error}</div>}

      <main className="generation-scroll">
        {current === 'research' && (
          <div className="w-full max-w-[850px] mx-auto text-xs bg-white text-black px-4 sm:px-12 pt-4" role="log" aria-label="Sites et notices documentaires consultés">
            <strong>Recherche documentaire · sources consultées</strong>
            {!returnedSources.length && <p className="mt-2 text-gray-600">{g.status.includes('terminée') ? g.status : 'Recherche des sources académiques en cours…'}</p>}
            {returnedSources.map(s => (
              <p key={s.url} className="mt-2">
                <span className="font-semibold">{s.origin === 'google' ? 'Source Google Search' : 'Notice Crossref'}</span>
                {' · '}{s.authors ? s.authors + ' · ' : ''}{s.title}
                <br />
                <a className="text-primary underline break-all" href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a>
              </p>
            ))}
          </div>
        )}

        {(planReady || planGenerating) && (
          <section className="w-full max-w-[850px] mx-auto bg-white text-black px-4 sm:px-12 pt-4">
            <h2 className="font-sans text-sm font-bold mb-2">{planReady ? 'Plan complet à valider' : 'Plan en cours d’élaboration'}</h2>
            <textarea
              aria-label="Plan éditable"
              value={cleanPlanFormatting(planReady ? g.plan : g.stream)}
              onChange={e => g.editPlan(e.target.value)}
              readOnly={planGenerating}
              rows={14}
              className="w-full border border-gray-200 bg-white p-3 rounded-md text-sm leading-relaxed font-['Times_New_Roman',Times,serif]"
            />
            {planReady && (
              <>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <Button
                  type="button"
                  onClick={g.reformulatePlan}
                  disabled={!planTitles(g.plan).length}
                  className="h-11 min-w-0 w-full px-2 whitespace-nowrap text-xs sm:text-sm bg-amber-600 hover:bg-amber-700 text-white font-medium gap-1 sm:gap-2"
                >
                  <RefreshCw className={`h-4 w-4 ${g.busy ? 'animate-spin' : ''}`} />
                  <span>Reformuler</span>
                </Button>
                <Button
                  type="button"
                  onClick={g.validatePlan}
                  disabled={g.busy || !planTitles(g.plan).length}
                  className="h-11 min-w-0 w-full px-2 whitespace-nowrap text-xs sm:text-sm bg-blue-700 hover:bg-blue-800 text-white font-medium"
                >
                  Valider le plan
                </Button>
              </div>
              </>
            )}
          </section>
        )}

        <GenerationPaper title={title} parts={g.parts} stream={g.stream} plan={g.plan} />
      </main>

      <footer className="generation-footer">
        <Button variant="outline" className="generation-command" disabled={readyToOpen || (!g.busy && !g.paused)} onClick={g.paused ? () => void g.resume() : g.pause}>
          {g.paused ? <Play /> : <Pause />}<span>{g.paused ? 'Reprendre' : 'Pause'}</span>
        </Button>
        <Button variant="outline" className="generation-command" onClick={() => setShowPlan(true)}>
          <ListOrdered /><span>Étapes</span>
        </Button>
        <Button variant={readyToOpen ? 'default' : 'outline'} className="generation-command" disabled={!readyToOpen} onClick={open}>
          <FileDown /><span>{readyToOpen ? 'Ouvrir' : 'Document'}</span>
        </Button>
        <Button variant="destructive" className="generation-command" onClick={() => { if (window.confirm('Annuler cette génération ? Le texte sauvegardé reste dans vos documents.')) { g.cancel(); onBackToHub(); } }}>
          <X /><span>Annuler</span>
        </Button>
      </footer>

      <Dialog open={showPlan} onOpenChange={setShowPlan}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>Plan du document</DialogTitle>
          <div className="text-sm leading-relaxed whitespace-pre-wrap">{g.plan || 'Le plan apparaîtra après la recherche.'}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
            }
          
