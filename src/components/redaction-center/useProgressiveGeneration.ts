import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  sectionRole,
  sectionWordTarget,
  sectionDirectives,
  bibliographyDirectives,
  requestedDocumentWordCount,
  countDocumentWords,
} from '@/lib/redaction-center/academic-prompts';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import {
  initialParts,
  planTitles,
  documentParts,
  finalizationIssues,
  compileDocument,
  stripDuplicateTitle,
  stripAccidentalBibliography,
  stripConclusionContinuation,
  cleanDocumentText,
  cleanPlanFormatting,
  shouldIncludeAnnexes,
  deduplicateAgainstExisting,
  deduplicateRepeatedParagraphs,
  type GenerationPart,
} from '@/lib/redaction-center/generation-progress';
import { streamGeneration, type ResearchSource } from '@/lib/redaction-center/generation-client';
import type { Attachment } from '@/lib/attachments';
import {
  saveGenerationSession,
  readSavedGenerationSession,
  clearSavedGenerationSession,
} from '@/lib/redaction-center/generation-session';

function safeUUID(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isValidGenerationId(val: unknown): val is string {
  return typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

export type GenerationHookState = {
  parts: GenerationPart[];
  plan: string;
  approvedPlan: string | undefined;
  reformulatedPlan: string | undefined;
  approved: boolean;
  planApproved: boolean;
  status: string;
  busy: boolean;
  paused: boolean;
  error: string | null;
  elapsed: number;
  wordCount: number;
  generationId: string;
  canOpen: boolean;
  stream: string;
  streamText: string;
  streamTitle: string;
  activeGroupIndex: number;
  totalGroups: number;
  sources: ResearchSource[];
  setPlan: (value: string) => void;
  editPlan: (value: string) => void;
  reformulatePlan: () => Promise<void>;
  validatePlan: () => void;
  togglePause: () => void;
  pause: () => void;
  resume: () => void;
  clearActive: () => void;
  cancel: () => void;
  regeneratePlan: () => void;
  retryGeneration: () => void;
  compiledHtml: (title: string) => string;
};

export function useProgressiveGeneration(data: GenerationFormData): GenerationHookState {
  const [parts, setParts] = useState<GenerationPart[]>(() => initialParts(data));
  const [plan, setPlanState] = useState('');
  const [approvedPlan, setApprovedPlan] = useState<string | undefined>(undefined);
  const [reformulatedPlan, setReformulatedPlan] = useState<string | undefined>(undefined);
  const [approved, setApproved] = useState(false);
  const [status, setStatus] = useState('Initialisation du protocole de rédaction universitaire…');
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [streamText, setStreamText] = useState('');
  const [streamTitle, setStreamTitle] = useState('');
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);
  const [totalGroups, setTotalGroups] = useState(0);
  const [generationId, setGenerationId] = useState<string>(() => safeUUID());
  const [sources, setSources] = useState<ResearchSource[]>([]);

  const currentUserIdRef = useRef<string | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const runningRef = useRef(false);
  const partsRef = useRef(parts);
  partsRef.current = parts;

  const planRef = useRef(plan);
  planRef.current = plan;

  const approvedRef = useRef(approved);
  approvedRef.current = approved;

  const approvedPlanRef = useRef(approvedPlan);
  approvedPlanRef.current = approvedPlan;

  const reformulatedPlanRef = useRef(reformulatedPlan);
  reformulatedPlanRef.current = reformulatedPlan;

  const abortCtrlRef = useRef<AbortController | null>(null);
  const generationIdRef = useRef(generationId);
  generationIdRef.current = generationId;

  const desiredWords = useMemo(() => requestedDocumentWordCount(data), [data]);
  const includeAnnexes = useMemo(() => shouldIncludeAnnexes(data.modelId, plan), [data.modelId, plan]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: sessData }) => {
      const uid = sessData?.session?.user?.id || null;
      currentUserIdRef.current = uid;
      const saved = readSavedGenerationSession(data.modelId, data.subject, uid);
      if (saved && saved.parts && saved.parts.length > 0) {
        setParts(saved.parts);
        setPlanState(saved.plan || '');
        setApprovedPlan(saved.approvedPlan);
        setReformulatedPlan(saved.reformulatedPlan);
        setApproved(Boolean(saved.approved));
        if (isValidGenerationId(saved.generationId)) {
          setGenerationId(saved.generationId);
        }
        if (Array.isArray(saved.sources)) {
          setSources(saved.sources);
        }
        setStatus('Reprise du document conservé.');
      }
    });
  }, [data.modelId, data.subject]);

  const persist = useCallback(() => {
    saveGenerationSession({
      modelId: data.modelId,
      subject: data.subject,
      parts: partsRef.current,
      plan: planRef.current,
      approvedPlan: approvedPlanRef.current,
      reformulatedPlan: reformulatedPlanRef.current,
      approved: approvedRef.current,
      generationId: generationIdRef.current,
      sources,
    }, currentUserIdRef.current);
  }, [data.modelId, data.subject, sources]);

  const setPlan = useCallback((val: string) => {
    setPlanState(val);
    planRef.current = val;
    if (approvedPlanRef.current && val.trim() !== approvedPlanRef.current.trim()) {
      setApproved(false);
      approvedRef.current = false;
    }
  }, []);

  // Le compteur reste strictement à 0 tant que la rédaction réelle (corps, annexes, bibliographie) n'a pas débuté
  const hasWritingStarted = useMemo(() => {
    const current = parts.find(p => !p.completed);
    return parts.some(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && (p.completed || p.content.length > 0))
      || Boolean(streamText && (current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes'));
  }, [parts, streamText]);

  const totalWords = useMemo(() => {
    if (!hasWritingStarted) return 0;
    const current = parts.find(p => !p.completed);
    const fromCompleted = parts
      .filter(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && p.completed)
      .reduce((acc, p) => acc + countDocumentWords(p.content), 0);
    const isCurrentWriting = current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes';
    const fromStream = isCurrentWriting ? countDocumentWords(streamText) : 0;
    return fromCompleted + fromStream;
  }, [hasWritingStarted, parts, streamText]);

  const canOpen = useMemo(() => {
    const bodyParts = parts.filter(p => p.kind === 'body');
    const hasBody = bodyParts.length > 0 && bodyParts.every(p => p.completed && p.content.trim().length > 0);
    const hasRefs = parts.some(p => p.kind === 'references' && p.completed && p.content.trim().length > 0);
    const hasAnnexes = !includeAnnexes || parts.filter(p => p.kind === 'annexes').every(p => p.completed && p.content.trim().length > 0);
    const finalComplete = parts.some(p => p.kind === 'final' && p.completed);
    return hasBody && hasRefs && hasAnnexes && finalComplete && !busy;
  }, [parts, includeAnnexes, busy]);

  const executeStream = useCallback(async (
    payload: Record<string, unknown>,
    onDelta: (chunk: string) => void
  ): Promise<string> => {
    let result = '';
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;

    const bodyPayload = {
      ...payload,
      generationId: generationIdRef.current,
      subject: data.subject,
      modelId: data.modelId,
      citationStyle: data.citationStyle || 'APA',
    };

    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      try {
        attempts++;
        result = '';
        await streamGeneration(
          JSON.stringify(bodyPayload),
          (data.attachments ?? []).map((item): Attachment => ({
            name: item.name,
            type: (['text', 'pdf', 'image', 'other'].includes(item.type) ? item.type : 'text') as Attachment['type'],
            content: item.content,
            mediaType: item.type === 'pdf' ? 'application/pdf' : item.type === 'image' ? 'image/*' : 'text/plain',
          })),
          ctrl.signal,
          fullText => {
            if (pausedRef.current) return;
            result = fullText;
            onDelta(fullText);
          },
          payload['phase'] === 'plan' ? 'plan' : 'generation',
          generationIdRef.current
        );
        break;
      } catch (err: unknown) {
        if (ctrl.signal.aborted) throw err;
        if (attempts >= maxAttempts) throw err;
        await new Promise(r => setTimeout(r, attempts * 1200));
      }
    }

    return result;
  }, [data.subject, data.modelId, data.citationStyle, data.attachments]);
    const runGenerationLoop = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setBusy(true);
    setError(null);

    try {
      let currentPlan = planRef.current.trim();

      if (!currentPlan) {
        setStatus('Phase 1/3 · Élaboration du plan universitaire détaillé…');
        const generatedPlan = await executeStream({
          phase: 'plan',
          action: 'plan',
          desiredWords,
        }, chunk => {
          setStreamText(chunk);
          setStreamTitle('Élaboration du plan');
        });

        const cleaned = cleanPlanFormatting(generatedPlan);
        setPlanState(cleaned);
        planRef.current = cleaned;
        setStreamText('');
        setStreamTitle('');
        setStatus('Plan universitaire généré. Veuillez le vérifier, le reformuler ou le valider.');
        setBusy(false);
        runningRef.current = false;
        persist();
        return;
      }

      if (!approvedRef.current) {
        setStatus('En attente de validation du plan universitaire.');
        setBusy(false);
        runningRef.current = false;
        return;
      }

      const rawTitles = planTitles(currentPlan, data.subject, data.modelId);
      let plannedParts = partsRef.current;

      if (plannedParts.every(p => p.kind === 'analysis' || p.kind === 'research' || p.kind === 'plan')) {
        plannedParts = documentParts(rawTitles, true, data.modelId, includeAnnexes);
        setParts(plannedParts);
        partsRef.current = plannedParts;
        persist();
      }

      const bodyParts = plannedParts.filter(p => p.kind === 'body');
      setTotalGroups(bodyParts.length);

      // Rédaction séquentielle stricte de chaque chapitre : une seule fois, sans jamais recommencer
      for (let i = 0; i < bodyParts.length; i++) {
        while (pausedRef.current) {
          await new Promise(r => setTimeout(r, 400));
        }

        const partItem = bodyParts[i];
        if (!partItem) continue;
        setActiveGroupIndex(i + 1);

        // Si ce chapitre est déjà rédigé de façon substantielle, passage direct au suivant
        if (partItem.completed && partItem.content.trim().length > 200) {
          continue;
        }

        const partTitle = partItem.title;
        setStreamTitle(partTitle);
        setStreamText('');
        setStatus(`Rédaction · ${i + 1}/${bodyParts.length} : ${partTitle}`);

        const prevTexts = plannedParts.filter(p => p.kind === 'body' && p.completed).map(p => p.content);
        const role = sectionRole(partTitle);
        const wordsForSection = sectionWordTarget(role, desiredWords, bodyParts.length);
        const directives = sectionDirectives(
          role,
          partItem.outline || partTitle,
          bodyParts.map(p => p.title),
          wordsForSection,
          data.citationStyle || 'APA',
          i === 0
        );

        const rawSectionText = await executeStream({
          phase: 'generation',
          action: 'write_section',
          sectionTitle: partTitle,
          sectionRole: role,
          outlineGroup: partItem.outline,
          directives,
          targetWords: wordsForSection,
          citationStyle: data.citationStyle || 'APA',
          context: prevTexts.join('\n\n').slice(-7000),
        }, chunk => {
          setStreamText(chunk);
        });

        let cleanedSection = cleanDocumentText(rawSectionText);
        cleanedSection = stripDuplicateTitle(cleanedSection, partTitle);
        cleanedSection = stripAccidentalBibliography(cleanedSection);
        if (role === 'conclusion') {
          cleanedSection = stripConclusionContinuation(cleanedSection);
        }
        cleanedSection = deduplicateAgainstExisting(cleanedSection, prevTexts);
        cleanedSection = deduplicateRepeatedParagraphs(cleanedSection);

        plannedParts = plannedParts.map(p => {
          if (p.id === partItem.id) {
            return { ...p, content: cleanedSection, completed: true };
          }
          return p;
        });

        setParts(plannedParts);
        partsRef.current = plannedParts;
        setStreamText('');
        persist();
      }

      // Étape des Références : Bibliographie générale classée aux normes avec tous les auteurs cités
      const refPart = plannedParts.find(p => p.kind === 'references');
      if (refPart && (!refPart.completed || !refPart.content.trim())) {
        while (pausedRef.current) await new Promise(r => setTimeout(r, 400));
        setStatus('Étape Références · Rédaction de la bibliographie après la conclusion…');
        setStreamTitle('BIBLIOGRAPHIE');

        const biblioRules = `${bibliographyDirectives(data.citationStyle || 'APA', data.subject, data.modelId)}\n- Rédige directement la bibliographie à partir des sources réellement citées dans le corps terminé. Aucun commentaire, aucune introduction ni conclusion, aucune recherche supplémentaire à cette étape. Conserve les références distinctes, supprime les doublons et privilégie une présentation compacte mais bibliographiquement complète.`;
        const rawRefs = await executeStream({
          phase: 'generation',
          action: 'write_references',
          citationStyle: data.citationStyle || 'APA',
          subject: data.subject,
          directives: biblioRules,
          context: plannedParts.filter(p => p.kind === 'body' && p.completed).map(p => p.content).join('\n\n').slice(-10000),
        }, chunk => {
          setStreamText(chunk);
        });

        const cleanedRefs = cleanDocumentText(rawRefs);
        plannedParts = plannedParts.map(p => p.kind === 'references' ? { ...p, content: cleanedRefs, completed: true } : p);
        setParts(plannedParts);
        partsRef.current = plannedParts;
        setStreamText('');
        persist();
      }


      // Étape des Annexes : 1 à 2 pages ciblées, exécutée une seule fois
      if (includeAnnexes) {
        const annexPart = plannedParts.find(p => p.kind === 'annexes');
        if (annexPart && (!annexPart.completed || !annexPart.content.trim())) {
          while (pausedRef.current) await new Promise(r => setTimeout(r, 400));
          setStatus('Étape Annexes · La bibliographie est terminée. Rédaction rapide des annexes…');
          setStreamTitle('ANNEXES');

          const rawAnnexes = await executeStream({
            phase: 'generation',
            action: 'write_annexes',
            subject: data.subject,
            directives: "Rédige des annexes utiles et directement liées au sujet (questionnaire, guide d’entretien, grille d’analyse ou tableau pertinent). Une page maximum, structurée et concise, sans répétition ni donnée inventée.",
          }, chunk => {
            setStreamText(chunk);
          });

          const cleanedAnnexes = cleanDocumentText(rawAnnexes);
          plannedParts = plannedParts.map(p => p.kind === 'annexes' ? { ...p, content: cleanedAnnexes, completed: true } : p);
          setParts(plannedParts);
          partsRef.current = plannedParts;
          setStreamText('');
          persist();
        }
      }

      // Finalisation locale : génération de la table des matières et contrôle déterministe du document, sans nouvel appel IA.
      setStatus('Étape Finalisation · Table des matières et vérification du document (moins de 10 secondes)…');
      setStreamTitle('TABLE DES MATIÈRES');
      const checks = finalizationIssues(plannedParts);
      if (checks.length) throw new Error(`Finalisation impossible : ${checks.join(' ')}`);
      const toc = planTitles(planRef.current).filter(line => !/^(?:table des mati[eè]res|bibliographie|annexes?)\b/i.test(line));
      plannedParts = plannedParts.map(p => p.kind === 'final' ? { ...p, completed: true, content: ['TABLE DES MATIÈRES', ...toc].join('\n') } : p);
      setParts(plannedParts);
      partsRef.current = plannedParts;
      setStatus('✓ Rédaction universitaire achevée avec succès.');
      setStreamTitle('');
      setStreamText('');
      persist();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Une interruption est survenue lors de la rédaction.';
      setError(msg);
      setStatus('Rédaction suspendue. Cliquez sur Réessayer ou Reprendre pour continuer.');
    } finally {
      setBusy(false);
      runningRef.current = false;
    }
  }, [data.subject, data.modelId, data.citationStyle, desiredWords, includeAnnexes, executeStream, persist]);

  useEffect(() => {
    if (!runningRef.current && !pausedRef.current && !approved) {
      runGenerationLoop();
    }
  }, [runGenerationLoop, approved]);

  const validatePlan = useCallback(() => {
    const cur = planRef.current.trim();
    if (!cur) return;
    setApprovedPlan(cur);
    approvedPlanRef.current = cur;
    setApproved(true);
    approvedRef.current = true;
    setPaused(false);
    pausedRef.current = false;
    persist();
    setTimeout(() => {
      runGenerationLoop();
    }, 150);
  }, [runGenerationLoop, persist]);

  const reformulatePlan = useCallback(async () => {
    setBusy(true);
    setError(null);
    setStatus('Reformulation universitaire du plan en cours…');
    try {
      const newPlan = await executeStream({
        phase: 'plan',
        action: 'reformulate_plan',
        currentPlan: planRef.current,
        desiredWords,
      }, chunk => {
        setStreamText(chunk);
        setStreamTitle('Reformulation du plan');
      });

      const cleaned = cleanPlanFormatting(newPlan);
      setPlanState(cleaned);
      planRef.current = cleaned;
      setReformulatedPlan(cleaned);
      reformulatedPlanRef.current = cleaned;
      setApproved(false);
      approvedRef.current = false;
      setStreamText('');
      setStreamTitle('');
      setStatus('Nouveau plan formulé. Vous pouvez l’adapter ou le valider.');
      persist();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Échec de la reformulation du plan.');
    } finally {
      setBusy(false);
    }
  }, [executeStream, desiredWords, persist]);

  const togglePause = useCallback(() => {
    setPaused(prev => {
      const next = !prev;
      pausedRef.current = next;
      setStatus(next ? 'Rédaction mise en pause.' : 'Reprise de la rédaction en cours…');
      if (!next && !runningRef.current) {
        runGenerationLoop();
      }
      return next;
    });
  }, [runGenerationLoop]);

  const clearActive = useCallback(() => {
    setStreamText('');
    setStreamTitle('');
  }, []);

  const cancel = useCallback(() => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    clearSavedGenerationSession(data.modelId, data.subject, currentUserIdRef.current);
    setBusy(false);
    runningRef.current = false;
    setPaused(false);
    pausedRef.current = false;
    setStatus('Opération annulée.');
  }, [data.modelId, data.subject]);

  const regeneratePlan = useCallback(() => {
    setApproved(false);
    approvedRef.current = false;
    setPlanState('');
    planRef.current = '';
    setParts(initialParts(data));
    partsRef.current = initialParts(data);
    clearSavedGenerationSession(data.modelId, data.subject, currentUserIdRef.current);
    runGenerationLoop();
  }, [data, runGenerationLoop]);

  const retryGeneration = useCallback(() => {
    setError(null);
    setPaused(false);
    pausedRef.current = false;
    runGenerationLoop();
  }, [runGenerationLoop]);

  const compiledHtml = useCallback((docTitle: string) => {
    return compileDocument(docTitle, partsRef.current, planRef.current);
  }, []);

  return {
    parts,
    plan,
    approvedPlan,
    reformulatedPlan,
    approved,
    planApproved: approved,
    status,
    busy,
    paused,
    error,
    elapsed,
    wordCount: totalWords,
    generationId,
    canOpen,
    stream: streamText,
    streamText,
    streamTitle,
    activeGroupIndex,
    totalGroups,
    sources,
    setPlan,
    editPlan: setPlan,
    reformulatePlan,
    validatePlan,
    togglePause,
    pause: () => { pausedRef.current = true; setPaused(true); },
    resume: () => { pausedRef.current = false; setPaused(false); runGenerationLoop(); },
    clearActive,
    cancel,
    regeneratePlan,
    retryGeneration,
    compiledHtml,
  };
                                                                                         }
                                                                       
