import { useState } from 'react';
import { Check, Pause, Play, ListOrdered, FileDown, X, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import { canOpenDocument, compileDocument, getCurrentStep, planTitles, progressScore, qualityScore, PHASE_SECONDS } from '@/lib/redaction-center/generation-progress';
import { clearActiveGeneration } from '@/lib/redaction-center/generation-session';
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
  const score = progressScore(g.parts);
  const current = getCurrentStep(g.parts);
  const visibleSteps = /roman/.test(data.modelId) ? STEPS.filter(s => s.key !== 'references') : STEPS;
  const active = visibleSteps.findIndex(s => s.key === current);
  const currentPart = g.parts.find(p => !p.completed);
  // Un ancien brouillon peut contenir un plan terminé alors que la recherche est
  // encore inachevée. Ne jamais exposer ce plan avant la clôture de la recherche.
  const researchComplete = /roman/.test(data.modelId) || !g.parts.some(p => p.kind === 'research' && !p.completed);
  const planReady = researchComplete && data.academicPlanMode !== 'start_writing' && !g.approved && g.parts.some(p => p.kind === 'plan' && p.completed);
  const planGenerating = researchComplete && data.academicPlanMode !== 'start_writing' && !g.approved && currentPart?.kind === 'plan' && g.busy;
  const minimum = current === 'analysis' || current === 'research' || current === 'plan' ? PHASE_SECONDS[current] : 0;
  const title = data.subject || data.title;
  const readyToOpen = canOpenDocument(g.parts);
  const countedText = g.parts.filter(p => p.kind === 'body').map(p =>
    currentPart?.kind === 'body' && p.id === currentPart.id ? (g.stream || p.content) : p.content
  ).join(' ');
  const actualWordCount = countDocumentWords(countedText);
  const requestedWordCount = requestedDocumentWordCount(data);
  const returnedSources = g.sources.filter(source => source.origin !== 'google-query' && /^https?:\/\//i.test(source.url));

  const open = () => {
    if (!readyToOpen) return;
    clearActiveGeneration();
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
        <Ring value={qualityScore(g.parts, requestedWordCount, /memoire|these|protocole|rapport|article_scientifique|revue_litterature|travail_pratique/i.test(data.modelId))} label="Conformité" success />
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

      <div className="shrink-0 min-h-8 bg-card border-b border-border px-3 py-1.5 text-xs text-muted-foreground flex items-center justify-between gap-2" role="status">
        <div className="flex items-center gap-2 truncate flex-1 min-w-0">
          {g.busy && <span className="h-2 w-2 rounded-full bg-blue-600 animate-ping shrink-0" />}
          <span className="font-semibold text-foreground truncate">
            {readyToOpen
              ? 'Document prêt à être ouvert dans l’Atelier Word'
              : planReady
              ? 'Plan prêt à valider'
              : currentPart?.kind === 'body'
              ? `Rédaction : ${currentPart.title}`
              : currentPart?.kind === 'references'
              ? 'Rédaction : BIBLIOGRAPHIE FINALE'
              : g.status}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[10px] sm:text-[11px] tabular-nums" aria-live="polite">
          {actualWordCount.toLocaleString('fr-FR')} / {requestedWordCount.toLocaleString('fr-FR')} mots
        </span>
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
            <strong>Recherche documentaire · sources effectivement retournées</strong>
            {!returnedSources.length && <p className="mt-2 text-gray-600">{g.status.includes('terminée') ? g.status : 'Recherche Google et Crossref en cours. Le plan apparaîtra après la réception des résultats.'}</p>}
            {g.sources.find(s => s.searchEntryPointHtml)?.searchEntryPointHtml && (
              <iframe
                title="Suggestions de recherche Google"
                srcDoc={g.sources.find(s => s.searchEntryPointHtml)?.searchEntryPointHtml}
                sandbox="allow-popups"
                className="w-full border-0 mt-2"
                style={{ minHeight: 100 }}
              />
            )}
            {returnedSources.map(s => (
              <p key={s.url} className="mt-2">
                <span className="font-semibold">{s.origin === 'google' ? 'Source Google Search' : 'Notice bibliographique Crossref'}</span>
                {' · '}{s.authors ? s.authors + ' · ' : ''}{s.title}
                {s.domain && <span className="text-gray-500"> ({s.domain})</span>}
                <br />
                <a className="text-primary underline break-all" href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a>
              </p>
            ))}
          </div>
        )}

        {(planReady || planGenerating) && (
          <section className="w-full max-w-[850px] mx-auto bg-white text-black px-4 sm:px-12 pt-4">
            <h2 className="font-sans text-sm font-bold mb-2">{planReady ? 'Plan complet à valider' : 'Plan en cours de génération'}</h2>
            <textarea
              aria-label="Plan éditable"
              value={planReady ? g.plan : g.stream}
              onChange={e => g.editPlan(e.target.value)}
              readOnly={planGenerating}
              rows={14}
              className="w-full border border-gray-200 bg-white p-3 rounded-md text-sm leading-relaxed font-['Times_New_Roman',Times,serif]"
            />
            {planReady && <div className="grid grid-cols-2 gap-2 mt-3">
              <Button
                type="button"
                onClick={g.reformulatePlan}
                disabled={g.busy}
                className="h-auto min-h-11 whitespace-normal bg-amber-600 hover:bg-amber-700 text-white font-medium gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${g.busy ? 'animate-spin' : ''}`} />
                <span>Reformuler</span>
              </Button>
              <Button
                type="button"
                onClick={g.validatePlan}
                disabled={g.busy || !planTitles(g.plan).length}
                className="h-auto min-h-11 whitespace-normal bg-blue-700 hover:bg-blue-800 text-white font-medium"
              >
                Valider le plan
              </Button>
            </div>}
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
        <Button variant="destructive" className="generation-command" onClick={() => { if (window.confirm('Annuler cette génération ? Le texte déjà sauvegardé reste dans vos documents.')) { g.cancel(); onBackToHub(); } }}>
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
