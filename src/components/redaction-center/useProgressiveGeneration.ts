import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  sectionRole,
  sectionWordTarget,
  sectionDirectives,
  bibliographyDirectives,
  requestedDocumentWordCount,
  countDocumentWords,
  estimateDocumentTokensFromWords,
  MAX_DOCUMENT_OUTPUT_TOKENS,
  MAX_DOCUMENT_OUTPUT_WORDS,
  DOCUMENT_GENERATION_CHUNK_WORDS,
} from '@/lib/redaction-center/academic-prompts';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import { missingOutlineHeadings } from '@/lib/redaction-center/outline-validation';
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
  hasUsableBibliography,
  requiresBibliography,
  planIncludesTableOfContents,
  buildSectionContinuityMemory,
  type GenerationPart,
} from '@/lib/redaction-center/generation-progress';
import { streamGeneration, searchGenerationSources, searchGoogleGenerationSources, type ResearchSource } from '@/lib/redaction-center/generation-client';
import { buildGenerationPrompt } from '@/lib/redaction-center/generation-prompt';
import type { Attachment } from '@/lib/attachments';
import {
  saveGenerationSession,
  readSavedGenerationSession,
  clearSavedGenerationSession,
  clearActiveGeneration,
} from '@/lib/redaction-center/generation-session';

function stripPlanAnnouncementHeading(text: string): string {
  return text
    .replace(/^\s*(?:(?:VIII|8)[:.)-]\s*)?(?:ANNONCE\s+DU\s+PLAN|ORGANISATION\s+DU\s+TRAVAIL|PLAN\s+DU\s+TRAVAIL)\s*:?\s*$/gim, '')
    .replace(/^\s*(?:VIII|8)[.)]\s*ANNONCE\s+DU\s+PLAN\s*:?\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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
  reformulatingPlan: boolean;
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
  const initialPlan = data.existingPlan?.trim() ?? '';
  const startWriting = data.academicPlanMode === 'start_writing' && Boolean(initialPlan);
  const [parts, setParts] = useState<GenerationPart[]>(() => initialParts(data).map(part =>
    part.kind === 'plan' && initialPlan ? { ...part, content: initialPlan, completed: true } : part
  ));
  const [plan, setPlanState] = useState(initialPlan);
  const [approvedPlan, setApprovedPlan] = useState<string | undefined>(startWriting ? initialPlan : undefined);
  const [reformulatedPlan, setReformulatedPlan] = useState<string | undefined>(undefined);
  const [approved, setApproved] = useState(startWriting);
  const [status, setStatus] = useState('Initialisation du protocole de rédaction universitaire…');
  const [busy, setBusy] = useState(false);
  const [reformulatingPlan, setReformulatingPlan] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [streamText, setStreamText] = useState('');
  const [streamTitle, setStreamTitle] = useState('');
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);
  const [totalGroups, setTotalGroups] = useState(0);
  const [sessionReady, setSessionReady] = useState(false);
  const [generationId, setGenerationId] = useState<string>(() => safeUUID());
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const sourcesRef = useRef<ResearchSource[]>(sources);
  sourcesRef.current = sources;
  const googleResearchPromiseRef = useRef<Promise<ResearchSource[]> | null>(null);

  const currentUserIdRef = useRef<string | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const runningRef = useRef(false);
  // Une validation peut arriver pendant la fin d'une étape asynchrone.
  // Dans ce cas, mémoriser explicitement le démarrage demandé au lieu de
  // perdre silencieusement l'appel parce que le moteur est encore occupé.
  const startAfterCurrentRef = useRef(false);
  const runGenerationLoopRef = useRef<(() => Promise<void>) | null>(null);
  const permanentlyCanceledRef = useRef(false);
  const reformulatingPlanRef = useRef(false);
  const partsRef = useRef(parts);
  partsRef.current = parts;

  const planRef = useRef(plan);
  planRef.current = plan;
  // Verrou durable : après la première génération, le plan ne se régénère
  // jamais automatiquement, même s'il est temporairement vidé ou édité.
  const planGenerationCompletedRef = useRef(Boolean(initialPlan));

  const approvedRef = useRef(approved);
  approvedRef.current = approved;

  const approvedPlanRef = useRef(approvedPlan);
  approvedPlanRef.current = approvedPlan;

  const reformulatedPlanRef = useRef(reformulatedPlan);
  reformulatedPlanRef.current = reformulatedPlan;

  const abortCtrlRef = useRef<AbortController | null>(null);
  const researchAbortRef = useRef<AbortController | null>(null);
  const generationIdRef = useRef(generationId);
  generationIdRef.current = generationId;

  const desiredWords = useMemo(() => requestedDocumentWordCount(data), [data]);
  const includeAnnexes = useMemo(() => shouldIncludeAnnexes(data.modelId, plan, Boolean(data.attachments?.length), data.instructions), [data.modelId, data.attachments, data.instructions, plan]);

  useEffect(() => {
    let active = true;
    let restoreWindowOpen = true;
    // L'authentification permet de restaurer les brouillons cloisonnés, mais
    // ne doit jamais empêcher Gemini de démarrer si Supabase tarde à répondre.
    const restoreSavedSession = (uid: string | null) => {
      if (!uid) return;
      currentUserIdRef.current = uid;
      const saved = readSavedGenerationSession(data.modelId, data.subject, uid);
      if (saved && saved.parts && saved.parts.length > 0) {
        setParts(saved.parts);
        partsRef.current = saved.parts;
        setPlanState(saved.plan || '');
        planRef.current = saved.plan || '';
        planGenerationCompletedRef.current = Boolean((saved.plan || '').trim() || saved.parts.some(part => part.kind === 'plan' && part.completed));
        setApprovedPlan(saved.approvedPlan);
        approvedPlanRef.current = saved.approvedPlan;
        setReformulatedPlan(saved.reformulatedPlan);
        reformulatedPlanRef.current = saved.reformulatedPlan;
        setApproved(Boolean(saved.approved));
        approvedRef.current = Boolean(saved.approved);
        if (isValidGenerationId(saved.generationId)) {
          setGenerationId(saved.generationId);
          generationIdRef.current = saved.generationId;
        }
        if (Array.isArray(saved.sources)) {
          sourcesRef.current = saved.sources;
          setSources(saved.sources);
        }
        setStatus('Document conservé : reprise du dernier point sauvegardé.');
      }
    };

    // Au-delà de ce délai, on démarre sans restauration plutôt que de laisser
    // l'assistant bloqué. Une réponse d'authentification tardive servira aux
    // sauvegardes suivantes, mais ne remplacera jamais une génération en cours.
    const timeout = setTimeout(() => {
      if (!active) return;
      restoreWindowOpen = false;
      setSessionReady(true);
    }, 1500);

    supabase.auth.getSession().then(({ data: sessData }) => {
      if (!active) return;
      const uid = sessData?.session?.user?.id || null;
      currentUserIdRef.current = uid;
      if (permanentlyCanceledRef.current && uid) {
        // L'annulation peut précéder la réponse Supabase. Dans ce cas,
        // supprimer la session dès que l'identité devient connue et surtout
        // ne jamais restaurer un brouillon annulé dans le nouveau composant.
        clearSavedGenerationSession(data.modelId, data.subject, uid);
        clearActiveGeneration(uid);
      } else if (restoreWindowOpen) {
        restoreSavedSession(uid);
      }
      clearTimeout(timeout);
      restoreWindowOpen = false;
      setSessionReady(true);
    }).catch(() => {
      if (!active) return;
      clearTimeout(timeout);
      restoreWindowOpen = false;
      // L'authentification sert au cloisonnement/restauration, jamais à bloquer Gemini.
      setSessionReady(true);
    });

    return () => {
      active = false;
      clearTimeout(timeout);
    };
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
      sources: sourcesRef.current,
    }, currentUserIdRef.current);
  }, [data.modelId, data.subject]);

  const setPlan = useCallback((val: string) => {
    // Le plan affiché est une source stable : l'édition manuelle met à jour
    // le même plan, sans relancer sa génération.
    setPlanState(val);
    planRef.current = val;
    // Une fois le plan initial achevé, conserver son étape comme terminée
    // même si l'utilisateur efface temporairement le texte pour le corriger.
    if (val.trim()) planGenerationCompletedRef.current = true;
    const nextParts = partsRef.current.map(part => part.kind === 'plan'
      ? { ...part, content: val, completed: planGenerationCompletedRef.current || Boolean(val.trim()) }
      : part);
    partsRef.current = nextParts;
    setParts(nextParts);
    if (approvedPlanRef.current && val.trim() !== approvedPlanRef.current.trim()) {
      setApproved(false);
      approvedRef.current = false;
    }
    persist();
  }, [persist]);

  // Le compteur reste strictement à 0 tant que la rédaction réelle (corps, annexes, bibliographie) n'a pas débuté
  const hasWritingStarted = useMemo(() => {
    const current = parts.find(p => !p.completed);
    return parts.some(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && (p.completed || p.content.length > 0))
      || Boolean(streamText && (current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes'));
  }, [parts, streamText]);

  const totalWords = useMemo(() => {
    if (!hasWritingStarted) return 0;
    const bodyParts = parts.filter(part => part.kind === 'body');
    const activeBody = streamTitle
      ? bodyParts.find(part => !part.completed && part.title === streamTitle)
      : undefined;
    return bodyParts.reduce((total, part) => {
      let visibleContent = part.content || '';
      if (part === activeBody && streamText) {
        // Le checkpoint contient déjà le préfixe du flux. Compter uniquement
        // le suffixe nouvellement reçu évite les doubles comptes en cours de génération.
        const tail = part.streamCheckpoint && streamText.startsWith(part.streamCheckpoint)
          ? streamText.slice(part.streamCheckpoint.length)
          : streamText;
        visibleContent = [visibleContent, tail].filter(Boolean).join('\n\n');
      }
      return total + countDocumentWords(visibleContent);
    }, 0);
  }, [hasWritingStarted, parts, streamText, streamTitle]);

  const canOpen = useMemo(() => {
    const bodyParts = parts.filter(p => p.kind === 'body');
    const hasBody = bodyParts.length > 0 && bodyParts.every(p => p.completed && p.content.trim().length > 0);
    const hasRefs = parts.some(p => p.kind === 'references' && p.completed && hasUsableBibliography(p.content));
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
    const promptText = buildGenerationPrompt(payload, data, approvedPlanRef.current || '', sourcesRef.current);
    const attachments: Attachment[] = (data.attachments ?? [])
      .filter(item => ['text', 'pdf', 'image'].includes(item.type))
      .map(item => ({
        name: item.name,
        type: item.type as Attachment['type'],
        content: item.content,
        mediaType: item.type === 'pdf' ? 'application/pdf' : item.type === 'image' ? 'image/*' : 'text/plain',
      }));

    let attempts = 0;
    let accumulated = '';
    let currentPrompt = promptText;
    while (true) {
      try {
        result = '';
        const streamedText = await streamGeneration(
          currentPrompt,
          attachments,
          ctrl.signal,
          fullText => {
            // Toujours mémoriser le flux, même pendant une pause. La pause
            // suspend l'affichage et la suite du moteur, pas la réception SSE.
            result = fullText;
            if (!pausedRef.current) {
              onDelta([accumulated, fullText].filter(Boolean).join('\n\n'));
            }
          },
          payload['phase'] === 'plan' ? 'plan' : 'generation',
          generationIdRef.current
        );
        // Le résultat final du lecteur SSE est la référence : ne jamais perdre
        // les fragments reçus pendant une pause ou entre deux rendus React.
        result = streamedText || result;
        result = [accumulated, result].filter(Boolean).join('\n\n');
        onDelta(result);
        break;
      } catch (err: unknown) {
        if (ctrl.signal.aborted) throw err;
        const message = err instanceof Error ? err.message : '';
        const status = Number(message.match(/Erreur (?:HTTP )?(\d{3})\b/i)?.[1] || (/quota|rate.?limit|resource_exhausted|too many requests/i.test(message) ? 429 : 0));
        if (/assistant non configuré|clé (?:gemini|api) (?:absente|manquante)|api key (?:missing|not configured)/i.test(message)) throw err;
        // Le serveur essaie d'abord la clé Gemini secondaire. Si les deux clés
        // sont temporairement limitées, conserver le texte reçu et retenter
        // progressivement la même rubrique au lieu d'abandonner après 3 essais.
        // Les erreurs de configuration ou de requête invalide ne doivent pas boucler.
        if ([400, 401, 402, 403, 404, 405, 413, 415, 422].includes(status)) throw err;
        if (status && ![408, 425, 429, 500, 502, 503, 504].includes(status)) throw err;
        if (result.trim()) {
          accumulated = [accumulated, result].filter(Boolean).join('\n\n');
          currentPrompt = `${promptText}\n\nCONTINUATION APRÈS COUPURE : une partie du texte a déjà été reçue et doit être conservée. Ne répète aucun passage du fragment ci-dessous ; poursuis exactement la rubrique et développe uniquement les idées manquantes.\nFRAGMENT DÉJÀ REÇU :\n${accumulated.slice(-12000)}`;
          onDelta(accumulated);
        }
        attempts++;
        // Éviter une boucle infinie en cas de panne persistante ; le texte reçu
        // reste sauvegardé et l'utilisateur peut reprendre depuis le dernier point.
        if (attempts >= 6) {
          throw new Error('La rédaction est temporairement suspendue. Le texte déjà reçu est conservé ; vous pourrez reprendre exactement à la rubrique interrompue.');
        }
        // Attente progressive pour laisser se libérer les quotas. La deuxième
        // clé a déjà été essayée côté serveur avant chaque reprise du client.
        const retryDelay = status === 429
          ? Math.min(15000, 1500 * (2 ** Math.min(attempts - 1, 4)))
          : Math.min(3000, 700 * (2 ** Math.min(attempts - 1, 2)));
        await new Promise(r => setTimeout(r, retryDelay));
      }
    }
    return result;
  }, [data.subject, data.title, data.modelId, data.category, data.academicLevel, data.language, data.country, data.jurisdiction, data.institution, data.wordCount, data.customPages, data.length, data.instructions, data.selectedSections, data.citationStyle, data.attachments]);

    const runGenerationLoop = useCallback(async () => {
    if (permanentlyCanceledRef.current) return;
    if (runningRef.current) {
      if (approvedRef.current) startAfterCurrentRef.current = true;
      return;
    }
    runningRef.current = true;
    // Cette exécution prend en charge la demande de démarrage en attente.
    startAfterCurrentRef.current = false;
    setBusy(true);
    setError(null);

    try {
      const estimatedDocumentTokens = estimateDocumentTokensFromWords(desiredWords);
      if (desiredWords > MAX_DOCUMENT_OUTPUT_WORDS || estimatedDocumentTokens > MAX_DOCUMENT_OUTPUT_TOKENS) {
        throw new Error(`Le volume demandé dépasse le plafond de rédaction BERSA de ${MAX_DOCUMENT_OUTPUT_TOKENS.toLocaleString('fr-FR')} tokens estimés. Réduisez la longueur demandée à ${MAX_DOCUMENT_OUTPUT_WORDS.toLocaleString('fr-FR')} mots au maximum.`);
      }
      let preparation = partsRef.current;

      // Étapes de préparation restaurées : analyse, recherche documentaire, puis plan.
      const analysisPart = preparation.find(part => part.kind === 'analysis');
      if (analysisPart && !analysisPart.completed) {
        preparation = preparation.map(part => part.kind === 'analysis'
          ? { ...part, completed: true, content: [
              `Sujet analysé : ${data.subject || data.title}`,
              `Type : ${data.modelId} ; catégorie : ${data.category}`,
              `Longueur : ${desiredWords} mots ; langue : ${data.language}`,
              `Juridiction : ${data.jurisdiction ?? 'non précisée'} ; citation : ${data.citationStyle ?? 'APA'}`,
              'Analyse des consignes et préparation des requêtes documentaires.'
            ].join('\n') }
          : part);
        partsRef.current = preparation;
        setParts(preparation);
        persist();
      }

      const researchPart = preparation.find(part => part.kind === 'research');
      if (researchPart && !researchPart.completed) {
        setStatus('Recherche documentaire · consultation de Crossref et Google…');
        setStreamTitle('Recherche documentaire');
        // Requête documentaire concise : les métadonnées du formulaire et les consignes
        // ne doivent pas polluer la recherche bibliographique ni masquer le sujet réel.
        const researchQuery = [
          data.subject || data.title,
          data.country ? `Pays : ${data.country}` : '',
          data.jurisdiction ? `Juridiction : ${data.jurisdiction}` : '',
        ].filter(Boolean).join('\n');
        const researchController = new AbortController();
        abortCtrlRef.current = researchController;
        researchAbortRef.current = researchController;
        const mergeResearchSources = (incoming: ResearchSource[]) => {
          const merged = new Map<string, ResearchSource>();
          for (const source of [...sourcesRef.current, ...incoming]) {
            if (source.url && !merged.has(source.url)) merged.set(source.url, source);
          }
          const nextSources = [...merged.values()];
          sourcesRef.current = nextSources;
          setSources(nextSources);
          saveGenerationSession({
            modelId: data.modelId,
            subject: data.subject,
            parts: partsRef.current,
            plan: planRef.current,
            approvedPlan: approvedPlanRef.current,
            reformulatedPlan: reformulatedPlanRef.current,
            approved: approvedRef.current,
            generationId: generationIdRef.current,
            sources: nextSources,
          }, currentUserIdRef.current);
        };

        // Crossref fournit le premier retour rapide. Google enrichit ensuite les sources
        // en arrière-plan, sans retarder le plan lorsque des références réelles existent.
        const crossrefPromise = searchGenerationSources(researchQuery, researchController.signal)
          .then(found => {
            // Les résultats peuvent enrichir la recherche après le délai maximal
            // sans retarder le passage à l'étape suivante.
            if (!researchController.signal.aborted) mergeResearchSources(found);
            return found;
          })
          .catch(() => [] as ResearchSource[]);
        const googlePromise = searchGoogleGenerationSources(researchQuery, researchController.signal)
          .then(found => {
            if (!researchController.signal.aborted) mergeResearchSources(found);
            return found;
          })
          .catch(() => [] as ResearchSource[]);
        googleResearchPromiseRef.current = googlePromise;

        // L'écran Recherche reste distinct et visible pendant exactement quatre secondes.
        // Crossref et Google travaillent en parallèle ; leurs résultats arrivés pendant
        // cette fenêtre sont affichés, puis le moteur passe immédiatement à la génération du plan.
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            researchController.signal.removeEventListener('abort', onAbort);
            resolve();
          }, 4000);
          const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('Recherche annulée.', 'AbortError'));
          };
          researchController.signal.addEventListener('abort', onAbort, { once: true });
        });
        if (researchController.signal.aborted) throw new DOMException('Recherche annulée.', 'AbortError');
        const effectiveSources = sourcesRef.current.filter(source =>
          source.origin !== 'google-query' && /^https?:\/\//i.test(source.url)
        );

        // Google enrichit les sources en arrière-plan : ne pas retarder le plan.
        // Les requêtes de recherche ne sont jamais comptées comme des sources trouvées.
        // La promesse reste disponible pour la bibliographie, qui peut attendre brièvement
        // les résultats complémentaires sans bloquer la validation du plan.
        preparation = preparation.map(part => part.kind === 'research'
          ? { ...part, completed: true, content: `Recherche documentaire terminée : ${effectiveSources.length} source(s) vérifiable(s) effectivement retournée(s).` }
          : part);
        partsRef.current = preparation;
        setParts(preparation);
        setStreamTitle('');
        setStatus(`Recherche documentaire terminée : ${effectiveSources.length} source(s) effectivement retournée(s). Le plan peut commencer.`);
        persist();
      }

      // Le plan approuvé est l’unique source de vérité pour toute la rédaction.
      // Un plan déjà produit ou restauré doit rester figé en attente d'une
      // action explicite. Ne jamais se baser uniquement sur approvedPlan :
      // celui-ci est volontairement vide tant que l'utilisateur n'a pas validé.
      let currentPlan = (approvedPlanRef.current || planRef.current || '').trim();
      if (approvedRef.current && (!currentPlan || planRef.current.trim() !== currentPlan)) {
        throw new Error('Le plan a été modifié après sa validation. Validez à nouveau le plan avant de poursuivre la rédaction.');
      }

      if (!currentPlan && planGenerationCompletedRef.current) {
        setStatus('Plan déjà généré : en attente de votre reformulation ou de votre validation.');
        setBusy(false);
        runningRef.current = false;
        return;
      }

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
        if (!planTitles(cleaned, data.subject, data.modelId).length) {
          throw new Error('Le plan reçu est vide ou illisible. La génération reste à cette étape ; relancez le plan.');
        }
        planGenerationCompletedRef.current = true;
        setPlanState(cleaned);
        planRef.current = cleaned;
        const completedPlanParts = partsRef.current.map(part => part.kind === 'plan'
          ? { ...part, content: cleaned, completed: true }
          : part);
        partsRef.current = completedPlanParts;
        setParts(completedPlanParts);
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

      const approvedSnapshot = (approvedPlanRef.current || '').trim();
      if (!approvedRef.current || !approvedSnapshot || approvedSnapshot !== currentPlan) {
        throw new Error('La rédaction est arrêtée : le plan validé est absent ou a changé. Validez le plan exact avant de continuer.');
      }
      const rawTitles = planTitles(approvedSnapshot, data.subject, data.modelId);
      if (!rawTitles.length) throw new Error('Le plan validé ne contient aucune rubrique exploitable. Corrigez-le puis validez-le à nouveau.');
      let plannedParts = partsRef.current;

      if (plannedParts.every(p => p.kind === 'analysis' || p.kind === 'research' || p.kind === 'plan')) {
        plannedParts = documentParts(rawTitles, true, data.modelId, includeAnnexes, planIncludesTableOfContents(planRef.current || plan));
        setParts(plannedParts);
        partsRef.current = plannedParts;
        persist();
      }

      // Migration des anciennes sessions : aucune reprise ne peut contourner la bibliographie.
      if (requiresBibliography(data.modelId) && !plannedParts.some(p => p.kind === 'references')) {
        const bibliographyPart: GenerationPart = {
          id: 'references',
          title: 'BIBLIOGRAPHIE',
          weight: 10,
          completed: false,
          content: '',
          kind: 'references',
        };
        const endMatterIndex = plannedParts.findIndex(p => p.kind === 'annexes' || p.kind === 'final');
        plannedParts = endMatterIndex < 0
          ? [...plannedParts, bibliographyPart]
          : [...plannedParts.slice(0, endMatterIndex), bibliographyPart, ...plannedParts.slice(endMatterIndex)];
        partsRef.current = plannedParts;
        setParts(plannedParts);
        persist();
      }

      let bodyParts = plannedParts.filter(p => p.kind === 'body');
      const sectionRolesForTargets = bodyParts.map(item => sectionRole(item.title));
      // Les objectifs sont fixés une seule fois et sauvegardés avec chaque rubrique.
      // Une reprise ne redistribue donc pas le volume et ne réécrit pas les sections achevées.
      let bodyTargetIndex = 0;
      plannedParts = plannedParts.map(item => {
        if (item.kind !== 'body') return item;
        const sectionIndex = bodyTargetIndex++;
        return {
          ...item,
          targetWords: item.targetWords || sectionWordTarget(
            sectionRole(item.title), desiredWords, bodyParts.length, sectionRolesForTargets, sectionIndex
          ),
        };
      });
      partsRef.current = plannedParts;
      setParts(plannedParts);
      persist();
      bodyParts = plannedParts.filter(p => p.kind === 'body');
      setTotalGroups(bodyParts.length);

      // Rédaction séquentielle stricte de chaque chapitre : une seule fois, sans jamais recommencer
      for (let i = 0; i < bodyParts.length; i++) {
        while (pausedRef.current) {
          await new Promise(r => setTimeout(r, 400));
        }

        const partItem = bodyParts[i];
        if (!partItem) continue;
        setActiveGroupIndex(i + 1);
        // Une rubrique terminée est immuable lors d'une reprise : ne pas la régénérer.
        if (partItem.completed && partItem.content.trim()) continue;

        const partTitle = partItem.title;
        // Ne jamais poursuivre une section si le plan de référence n’est plus celui approuvé.
        if (!approvedRef.current || (approvedPlanRef.current || '').trim() !== approvedSnapshot || planRef.current.trim() !== approvedSnapshot) {
          throw new Error('La rédaction est suspendue : le plan validé a changé. Validez le nouveau plan pour reprendre.');
        }
        setStreamTitle(partTitle);
        setStreamText('');
        setStatus(`Rédaction · ${i + 1}/${bodyParts.length} : ${partTitle}`);

        const prevTexts = plannedParts.filter(p => p.kind === 'body' && p.completed && p.id !== partItem.id).map(p => p.content);
        const role = sectionRole(partTitle);
        const sectionRoles = bodyParts.map(item => sectionRole(item.title));
        const wordsForSection = partItem.targetWords || sectionWordTarget(role, desiredWords, bodyParts.length, sectionRoles, i);
        // Découpage en blocs maîtrisés : évite les réponses Gemini tronquées sur les rubriques de 5 000 à 8 000 mots.
        const chunkWordLimit = DOCUMENT_GENERATION_CHUNK_WORDS;
        const directives = sectionDirectives(
          role,
          partItem.outline || partTitle,
          bodyParts.map(p => p.title),
          Math.min(wordsForSection, chunkWordLimit),
          data.citationStyle || 'APA',
          role === 'body',
          '',
          data.modelId,
          data.category
        ) + `\n\nSÉQUENCE OBLIGATOIRE : rubrique ${i + 1} sur ${bodyParts.length}. Termine intégralement « ${partTitle} » et tous ses sous-titres avant que le moteur passe au titre suivant. N'anticipe jamais le contenu du titre suivant. Le moteur ne passe à la rubrique suivante qu'après validation de la présente rubrique.\nOBJECTIF TOTAL DE CETTE RUBRIQUE : ${wordsForSection} mots réels. Cette génération est découpée en blocs successifs ; ne résume pas et ne saute aucun sous-point du plan validé. Le bloc courant vise au maximum ${chunkWordLimit} mots, puis les blocs suivants complèteront la même rubrique sans répétition.`;

        let cleanedSection = cleanDocumentText(partItem.content || '');
        if (role === 'introduction') cleanedSection = stripPlanAnnouncementHeading(cleanedSection);
        cleanedSection = stripDuplicateTitle(cleanedSection, partTitle);
        let currentSectionWords = countDocumentWords(cleanedSection);
        let generationAttempt = 0;
        const continuityMemory = buildSectionContinuityMemory(
          plannedParts.filter(p => p.kind === 'body' && p.completed && p.id !== partItem.id)
        );

        // Continuation autonome : aucune limite arbitraire de six appels et aucun arrêt
        // pour volume insuffisant. Le contenu reçu est sauvegardé après chaque complément.
        while (currentSectionWords < wordsForSection) {
          while (pausedRef.current) await new Promise(r => setTimeout(r, 400));
          if (abortCtrlRef.current?.signal.aborted) throw new DOMException('Génération annulée.', 'AbortError');
          setStatus(`Rédaction · ${i + 1}/${bodyParts.length} : ${partTitle}`);
          const missingWords = wordsForSection - currentSectionWords;
          const chunkTargetWords = Math.min(missingWords, chunkWordLimit);
          const isExpansion = currentSectionWords > 0;
          let lastCheckpointLength = 0;
          const rawSectionText = await executeStream({
            phase: 'generation',
            action: isExpansion ? 'expand_section' : 'write_section',
            sectionTitle: partTitle,
            sectionRole: role,
            outlineGroup: partItem.outline || partItem.title,
            directives: isExpansion
              ? `${directives}\n\nCOMPLÉMENT OBLIGATOIRE : le texte existant contient déjà ${currentSectionWords} mots. Ajoute environ ${chunkTargetWords} mots substantiels pour ce bloc, sans répéter ni reformuler les paragraphes existants. Développe les sous-points encore insuffisamment traités, conserve exactement le plan validé et poursuis la même rubrique jusqu'à atteindre ${wordsForSection} mots au total.`
              : `${directives}\n\nRÉDIGE UNIQUEMENT LE PREMIER BLOC D'ENVIRON ${chunkTargetWords} MOTS DE CETTE RUBRIQUE. Conserve tous les sous-points du plan pour les blocs suivants ; ne prétends pas que la rubrique entière est terminée.`,
            targetWords: chunkTargetWords,
            desiredWords,
            citationStyle: data.citationStyle || 'APA',
            context: [
              continuityMemory
                ? `MÉMOIRE DE CONTINUITÉ DU DOCUMENT — synthèse déterministe des rubriques achevées :\n${continuityMemory}\n\nFais progresser l'argumentation sans répéter ces acquis et établis une transition logique depuis la dernière rubrique.`
                : 'Première rubrique du corps : pose les fondements du raisonnement sans anticiper les chapitres suivants.',
              `POSITION DANS LE PLAN VALIDÉ : ${i + 1}/${bodyParts.length}. Rubrique suivante (à ne pas développer maintenant) : ${bodyParts[i + 1]?.title || 'aucune — dernière rubrique du corps'}.`,
              isExpansion ? `TEXTE DÉJÀ RÉDIGÉ POUR CETTE RUBRIQUE (à compléter sans le recopier) :\n${cleanedSection.slice(-9000)}` : ''
            ].filter(Boolean).join('\n\n').slice(-14000),
          }, chunk => {
            setStreamText(chunk);
            // Point de reprise durable : conserver périodiquement le texte reçu dans la rubrique active.
            if (chunk.length - lastCheckpointLength >= 2500) {
              lastCheckpointLength = chunk.length;
              const partial = cleanDocumentText(chunk);
              const checkpoint = [cleanedSection, partial].filter(Boolean).join('\n\n').trim();
              plannedParts = plannedParts.map(p => p.id === partItem.id ? { ...p, content: checkpoint, streamCheckpoint: chunk, completed: false } : p);
              partsRef.current = plannedParts;
              setParts(plannedParts);
              persist();
            }
          });
          let addition = cleanDocumentText(rawSectionText);
          if (role === 'introduction') addition = stripPlanAnnouncementHeading(addition);
          addition = stripDuplicateTitle(addition, partTitle);
          addition = stripAccidentalBibliography(addition);
          if (role === 'conclusion') addition = stripConclusionContinuation(addition);
          addition = deduplicateAgainstExisting(addition, [...prevTexts, cleanedSection]);
          addition = deduplicateRepeatedParagraphs(addition);
          const previousWords = currentSectionWords;
          cleanedSection = [cleanedSection, addition].filter(Boolean).join('\n\n').trim();
          currentSectionWords = countDocumentWords(cleanedSection);
          generationAttempt++;

          // Sauvegarde incrémentale : une coupure ne fait jamais perdre les paragraphes reçus.
          plannedParts = plannedParts.map(p => p.id === partItem.id ? { ...p, content: cleanedSection, streamCheckpoint: undefined, completed: false } : p);
          partsRef.current = plannedParts;
          setParts(plannedParts);
          setStreamText('');
          persist();

          // Si le modèle renvoie un fragment vide ou déjà présent, relancer automatiquement.
          if (currentSectionWords <= previousWords) {
            if (generationAttempt >= 4) {
              throw new Error(`La rubrique « ${partTitle} » n'a pas reçu de nouveau contenu après plusieurs tentatives. Le texte déjà sauvegardé est conservé ; vous pouvez reprendre la rédaction.`);
            }
            await new Promise(r => setTimeout(r, Math.min(5000, 700 + generationAttempt * 350)));
          }
        }

        // Audit déterministe de couverture : aucun sous-titre du plan validé
        // ne peut disparaître silencieusement dans la rédaction.
        let missingTitles = missingOutlineHeadings(partItem.outline || partTitle, cleanedSection, partTitle);
        let headingRepairAttempt = 0;
        while (missingTitles.length && headingRepairAttempt < 2) {
          headingRepairAttempt++;
          setStatus(`Contrôle du plan · rétablissement de ${missingTitles.length} titre(s) manquant(s) dans « ${partTitle} »…`);
          const repairText = await executeStream({
            phase: 'generation',
            action: 'expand_section',
            sectionTitle: partTitle,
            sectionRole: role,
            outlineGroup: partItem.outline || partTitle,
            targetWords: 500,
            desiredWords,
            citationStyle: data.citationStyle || 'APA',
            directives: `CONTRÔLE DE COUVERTURE OBLIGATOIRE. Le plan validé contient des intitulés qui ne figurent pas encore dans le texte. Traite explicitement et dans l'ordre chacun de ces intitulés, en les recopiant exactement sur leur propre ligne, puis développe-les en paragraphes substantiels. Intitulés manquants :\n${missingTitles.join('\n')}\nNe répète aucun passage déjà rédigé et n'ajoute aucun titre étranger au plan.`,
            context: cleanedSection.slice(-12000),
          }, chunk => setStreamText(chunk));
          let repairAddition = cleanDocumentText(repairText);
          repairAddition = stripDuplicateTitle(repairAddition, partTitle);
          repairAddition = deduplicateAgainstExisting(repairAddition, [cleanedSection]);
          repairAddition = deduplicateRepeatedParagraphs(repairAddition);
          if (repairAddition.trim()) {
            cleanedSection = [cleanedSection, repairAddition].filter(Boolean).join('\n\n').trim();
            currentSectionWords = countDocumentWords(cleanedSection);
            plannedParts = plannedParts.map(p => p.id === partItem.id ? { ...p, content: cleanedSection, completed: false } : p);
            partsRef.current = plannedParts;
            setParts(plannedParts);
            setStreamText('');
            persist();
          }
          missingTitles = missingOutlineHeadings(partItem.outline || partTitle, cleanedSection, partTitle);
        }
        if (missingTitles.length) {
          plannedParts = plannedParts.map(p => p.id === partItem.id ? { ...p, content: cleanedSection, completed: false } : p);
          partsRef.current = plannedParts;
          setParts(plannedParts);
          persist();
          throw new Error(`La rubrique « ${partTitle} » n'est pas complète : intitulés du plan non traités : ${missingTitles.join(' ; ')}. Le texte déjà rédigé est conservé ; aucune rubrique suivante ne sera sautée.`);
        }
        if (!approvedRef.current || (approvedPlanRef.current || '').trim() !== approvedSnapshot || planRef.current.trim() !== approvedSnapshot) {
          throw new Error('La rédaction est suspendue : le plan validé a changé pendant la génération de la rubrique.');
        }
        plannedParts = plannedParts.map(p => p.id === partItem.id ? { ...p, content: cleanedSection, streamCheckpoint: undefined, completed: true } : p);
        setParts(plannedParts);
        partsRef.current = plannedParts;
        setStreamText('');
        persist();
      }

      // Contrôle global : compléter automatiquement tout écart résiduel avant finalisation.
      let completedBodyWords = countDocumentWords(plannedParts.filter(p => p.kind === 'body').map(p => p.content).join('\n\n'));
      let globalNoProgressAttempts = 0;
      while (completedBodyWords < desiredWords) {
        while (pausedRef.current) await new Promise(r => setTimeout(r, 400));
        if (abortCtrlRef.current?.signal.aborted) throw new DOMException('Génération annulée.', 'AbortError');
        // Le contrôle global intervient après les rubriques : tout écart résiduel
        // est absorbé par la conclusion, dernière rubrique du plan, jamais par un
        // chapitre antérieur qui serait ainsi réouvert après coup.
        const targetPart = [...plannedParts].reverse().find(p => p.kind === 'body' && sectionRole(p.title) === 'conclusion')
          || [...plannedParts].reverse().find(p => p.kind === 'body');
        if (!targetPart) break;
        const missingWords = desiredWords - completedBodyWords;
        const chunkTargetWords = Math.min(missingWords, 1600);
        const existing = cleanDocumentText(targetPart.content || '');
        let lastGlobalCheckpointLength = 0;
        const rawAddition = await executeStream({
          phase: 'generation',
          action: 'expand_section',
          sectionTitle: targetPart.title,
          sectionRole: sectionRole(targetPart.title),
          outlineGroup: targetPart.outline || targetPart.title,
          targetWords: chunkTargetWords,
          desiredWords,
          citationStyle: data.citationStyle || 'APA',
          directives: `COMPLÉMENT AUTOMATIQUE DU VOLUME GLOBAL : il manque ${missingWords} mots pour atteindre l'objectif demandé de ${desiredWords} mots. Pour ce bloc, rédige environ ${chunkTargetWords} mots nouveaux. Complète exclusivement la rubrique « ${targetPart.title} » avec des analyses nouvelles, pertinentes et non répétitives. Respecte strictement le plan validé et ne crée aucun nouveau titre de chapitre.`,
          context: existing.slice(-10000),
        }, chunk => {
          setStreamText(chunk);
          if (chunk.length - lastGlobalCheckpointLength >= 2500) {
            lastGlobalCheckpointLength = chunk.length;
            const partial = cleanDocumentText(chunk);
            const checkpoint = [existing, partial].filter(Boolean).join('\n\n').trim();
            plannedParts = plannedParts.map(p => p.id === targetPart.id ? { ...p, content: checkpoint, streamCheckpoint: chunk, completed: false } : p);
            partsRef.current = plannedParts;
            setParts(plannedParts);
            persist();
          }
        });
        let addition = cleanDocumentText(rawAddition);
        addition = stripDuplicateTitle(addition, targetPart.title);
        addition = deduplicateAgainstExisting(addition, [existing]);
        addition = deduplicateRepeatedParagraphs(addition);
        const nextContent = [existing, addition].filter(Boolean).join('\n\n').trim();
        const nextWords = countDocumentWords(nextContent);
        plannedParts = plannedParts.map(p => p.id === targetPart.id ? { ...p, content: nextContent, streamCheckpoint: undefined, completed: true } : p);
        partsRef.current = plannedParts;
        setParts(plannedParts);
        setStreamText('');
        persist();
        if (nextWords <= countDocumentWords(existing)) {
          globalNoProgressAttempts++;
          if (globalNoProgressAttempts >= 3) {
            throw new Error('Le volume global demandé ne progresse plus malgré plusieurs compléments. Le document et les rubriques déjà rédigées sont conservés ; vous pouvez reprendre ultérieurement.');
          }
          await new Promise(r => setTimeout(r, 1200));
        } else {
          globalNoProgressAttempts = 0;
        }
        completedBodyWords = countDocumentWords(plannedParts.filter(p => p.kind === 'body').map(p => p.content).join('\n\n'));
      }

      // Étape des Références : Bibliographie générale classée aux normes avec tous les auteurs cités
      const refPart = plannedParts.find(p => p.kind === 'references');
      if (refPart && (!refPart.completed || !hasUsableBibliography(refPart.content))) {
        while (pausedRef.current) await new Promise(r => setTimeout(r, 400));
        setStatus('Étape Références · Rédaction de la bibliographie après la conclusion…');
        setStreamTitle('BIBLIOGRAPHIE');

        if (googleResearchPromiseRef.current) {
          await Promise.race([
            googleResearchPromiseRef.current,
            new Promise<ResearchSource[]>(resolve => setTimeout(() => resolve([]), 2500)),
          ]);
        }
        const verifiedSourceContext = sourcesRef.current
          .filter(source => source.origin !== 'google-query' && /^https?:\/\//i.test(source.url))
          .map(source => [source.authors, source.year ? `(${source.year})` : '', source.title, source.journal, source.publisher, source.doi ? `DOI: ${source.doi}` : source.url].filter(Boolean).join('. '))
          .join('\\n');
        const biblioRules = `${bibliographyDirectives(data.citationStyle || 'APA', data.subject, data.modelId)}
- Sources documentaires effectivement retournées par Crossref et Google (ne citer que celles qui correspondent aux citations du texte) :
${verifiedSourceContext || 'Aucune notice supplémentaire vérifiable reçue.'}
\n- Rédige directement la bibliographie à partir des sources réellement citées dans le corps terminé. Aucun commentaire, aucune introduction ni conclusion, aucune recherche supplémentaire à cette étape. Conserve les références distinctes, supprime les doublons et privilégie une présentation compacte mais bibliographiquement complète.`;
        const rawRefs = await executeStream({
          phase: 'generation',
          action: 'write_references',
          citationStyle: data.citationStyle || 'APA',
          subject: data.subject,
          directives: biblioRules,
          context: plannedParts.filter(p => p.kind === 'body' && p.completed).map(p => p.content).join('\n\n').slice(-40000),
        }, chunk => {
          setStreamText(chunk);
        });

        const cleanedRefs = cleanDocumentText(rawRefs);
        if (!hasUsableBibliography(cleanedRefs)) {
          throw new Error('La bibliographie générée est vide ou inexploitable. La phase Références reste ouverte : relancez la rédaction pour produire de vraies références complètes et vérifiables.');
        }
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
      const checks = finalizationIssues(plannedParts, desiredWords);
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
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError(null);
        setStatus('Opération annulée.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Une interruption est survenue lors de la rédaction.';
      setError(msg);
      setStatus('Rédaction suspendue. Cliquez sur Réessayer ou Reprendre pour continuer.');
    } finally {
      setBusy(false);
      runningRef.current = false;
      // Si l'utilisateur a validé pendant qu'une requête précédente se terminait,
      // relancer maintenant le moteur avec le plan approuvé et les rubriques prêtes.
      if (startAfterCurrentRef.current && !permanentlyCanceledRef.current && approvedRef.current && !pausedRef.current) {
        startAfterCurrentRef.current = false;
        queueMicrotask(() => {
          if (!runningRef.current && !permanentlyCanceledRef.current) {
            void runGenerationLoopRef.current?.();
          }
        });
      }
    }
  }, [data.subject, data.modelId, data.citationStyle, desiredWords, includeAnnexes, executeStream, persist]);
  runGenerationLoopRef.current = runGenerationLoop;

  useEffect(() => {
    const hasIncompleteWriting = parts.some(part => ['body', 'references', 'annexes', 'final'].includes(part.kind) && !part.completed);
    if (sessionReady && !runningRef.current && !pausedRef.current && (!approved || hasIncompleteWriting)) {
      runGenerationLoop();
    }
  }, [runGenerationLoop, approved, sessionReady, parts]);

  const validatePlan = useCallback(() => {
    // Une validation pendant la reformulation annule uniquement cette requête.
    // La rédaction démarre ensuite avec le plan actuellement affiché.
    if (reformulatingPlanRef.current) abortCtrlRef.current?.abort();
    const cur = planRef.current.trim();
    if (!cur) return;

    // Si un plan déjà approuvé a été remplacé, aucune ancienne rubrique ne
    // doit être réutilisée : reconstruire uniquement les parties de rédaction
    // à partir du nouveau plan, tout en conservant l'analyse et la recherche.
    const previousApproved = (approvedPlanRef.current || '').trim();
    const validatedTitles = planTitles(cur, data.subject, data.modelId);
    if (!validatedTitles.length) return;
    const freshBody = documentParts(
      validatedTitles,
      true,
      data.modelId,
      includeAnnexes,
      planIncludesTableOfContents(cur)
    );
    const currentBody = partsRef.current.filter(part => part.kind === 'body');
    const expectedBody = freshBody.filter(part => part.kind === 'body');
    const bodyStructureMatches = currentBody.length === expectedBody.length
      && currentBody.every((part, index) =>
        part.title === expectedBody[index]?.title
        && (part.outline || part.title) === (expectedBody[index]?.outline || expectedBody[index]?.title)
      );
    // Préparer les rubriques synchroniquement dès la première validation.
    // Ne conserver les anciennes rubriques que si leur structure correspond exactement
    // au plan validé et que le texte approuvé n'a pas changé.
    if (!bodyStructureMatches || (previousApproved && previousApproved !== cur)) {
      const preparation = initialParts(data).map(part => {
        if (part.kind === 'plan') return { ...part, content: cur, completed: true };
        const saved = partsRef.current.find(existing => existing.id === part.id);
        return saved?.completed ? saved : part;
      });
      const resetParts = [...preparation, ...freshBody];
      partsRef.current = resetParts;
      setParts(resetParts);
      setStreamText('');
      setStreamTitle('');
      setError(null);
    }

    // Armer le démarrage avant de libérer l'état React : si une recherche,
    // une génération de plan ou une autre requête termine encore, le lancement
    // sera repris automatiquement dans le finally du moteur.
    startAfterCurrentRef.current = true;
    setApprovedPlan(cur);
    approvedPlanRef.current = cur;
    setApproved(true);
    approvedRef.current = true;
    setPaused(false);
    pausedRef.current = false;
    persist();
    // Démarrer immédiatement la rédaction après le clic de validation.
    // Les références sont mises à jour avant l'appel : le moteur voit donc
    // le plan validé sans attendre un rendu React ou un délai artificiel.
    void runGenerationLoop();
  }, [data, includeAnnexes, runGenerationLoop, persist]);

  const reformulatePlan = useCallback(async () => {
    // Cette action ne démarre qu'à la suite d'un clic explicite et ne se superpose pas.
    if (reformulatingPlanRef.current || approvedRef.current) return;
    reformulatingPlanRef.current = true;
    setReformulatingPlan(true);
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
        if (approvedRef.current) return;
        setStreamText(chunk);
        setStreamTitle('Reformulation du plan');
      });

      const cleaned = cleanPlanFormatting(newPlan);
      if (approvedRef.current) return;
      if (!planTitles(cleaned, data.subject, data.modelId).length) {
        throw new Error('La reformulation n’a pas produit de plan exploitable. Le plan précédent est conservé.');
      }
      setPlan(cleaned);
      setReformulatedPlan(cleaned);
      reformulatedPlanRef.current = cleaned;
      setApproved(false);
      approvedRef.current = false;
      setStreamText('');
      setStreamTitle('');
      setStatus('Nouveau plan formulé. Vous pouvez l’adapter ou le valider.');
      persist();
    } catch (err: unknown) {
      if (!approvedRef.current) setError(err instanceof Error ? err.message : 'Échec de la reformulation du plan.');
    } finally {
      reformulatingPlanRef.current = false;
      setReformulatingPlan(false);
      if (!runningRef.current) setBusy(false);
    }
  }, [executeStream, desiredWords, persist, setPlan]);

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
    permanentlyCanceledRef.current = true;
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    researchAbortRef.current?.abort();
    // Effacer aussi la demande active de /redaction afin qu'elle ne soit
    // jamais restaurée après une annulation suivie d'un retour à l'accueil.
    clearSavedGenerationSession(data.modelId, data.subject, currentUserIdRef.current);
    clearActiveGeneration(currentUserIdRef.current ?? undefined);
    setBusy(false);
    runningRef.current = false;
    setPaused(false);
    pausedRef.current = false;
    setStatus('Opération annulée.');
  }, [data.modelId, data.subject]);

  const regeneratePlan = useCallback(() => {
    if (permanentlyCanceledRef.current) return;
    setApproved(false);
    approvedRef.current = false;
    setApprovedPlan(undefined);
    approvedPlanRef.current = undefined;
    setReformulatedPlan(undefined);
    reformulatedPlanRef.current = undefined;
    planGenerationCompletedRef.current = false;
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
    reformulatingPlan,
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
                                                                       
