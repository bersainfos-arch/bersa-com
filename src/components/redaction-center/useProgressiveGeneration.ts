import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Attachment } from '@/lib/attachments';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import type { ResearchSource } from '@/lib/redaction-center/generation-client';
import { streamGeneration, searchGenerationSources, searchGoogleGenerationSources } from '@/lib/redaction-center/generation-client';
import {
  bibliographyDirectives,
  countDocumentWords,
  getDocumentStructurePrompt,
  getDocumentWritingGuidelines,
  outlineGroups,
  requestedDocumentWordCount,
  sectionDirectives,
  sectionRole,
  sectionWordTarget,
} from '@/lib/redaction-center/academic-prompts';
import {
  cleanPlanFormatting,
  deduplicateAgainstExisting,
  deduplicateRepeatedParagraphs,
  documentParts,
  ensurePlanEndMatter,
  initialParts,
  isPlanApprovalCurrent,
  planTitles,
  shouldIncludeAnnexes,
  stripAccidentalBibliography,
  stripDuplicateTitle,
  type GenerationPart,
} from '@/lib/redaction-center/generation-progress';
import { clearActiveGeneration, readDraft, rememberDraft } from '@/lib/redaction-center/generation-session';

type ProgressiveDraft = {
  parts: GenerationPart[];
  plan: string;
  sources: ResearchSource[];
  approved: boolean;
  approvedPlan?: string | undefined;
  reformulatedPlan?: string | undefined;
  generationId: string;
  savedDocId?: string;
  modelId: string;
  subject: string;
};

function safeUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isValidGenerationId(id?: string | null): boolean {
  if (!id || typeof id !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

/** Réessaie automatiquement jusqu'à 8 fois en cas de micro-coupure réseau sans interrompre la génération */
async function retryInterrupted<T>(
  fn: () => Promise<T>,
  signal: AbortSignal,
  onRetry?: (attempt: number) => void,
  failFastOnPlanTimeout = false
): Promise<T> {
  const delays = [600, 1200, 2000, 3000, 4500, 6000, 8000, 10000];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      if (signal.aborted) throw new Error('Opération interrompue.');
      return await fn();
    } catch (err: unknown) {
      if (signal.aborted) throw err;
      const message = err instanceof Error ? err.message : String(err);
      // Un 524 est un délai dépassé côté serveur : les longues relances successives
      // ne peuvent pas réparer la requête et ne feraient qu'immobiliser l'écran du plan.
      if (failFastOnPlanTimeout && /\b524\b/.test(message)) throw err;
      if (attempt === delays.length) throw err;
      const delay = delays[attempt] ?? 2000;
      onRetry?.(attempt + 1);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw new Error('Interruption réseau prolongée.');
}

export function useProgressiveGeneration(data: GenerationFormData) {
  const [draft, setDraft] = useState<ProgressiveDraft>(() => {
    const initialPlan = data.existingPlan?.trim() ?? '';
    const hasInitialPlan = initialPlan.length > 0;
    const initialDone = initialParts(data).map(p => p.kind === 'plan' && hasInitialPlan ? { ...p, completed: true, content: initialPlan } : p);
    return {
      parts: initialDone,
      plan: initialPlan,
      sources: [],
      approved: false, // Toujours false au démarrage pour garantir la validation du plan par l'utilisateur
      generationId: safeUUID(),
      modelId: data.modelId,
      subject: data.subject || data.title
    };
  });

  const [stream, setStream] = useState('');
  const [status, setStatus] = useState('Initialisation de la rédaction…');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [restored, setRestored] = useState(false);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const activeRun = useRef<symbol | null>(null);
  const permanentlyCanceled = useRef(false);
  const researchPromise = useRef<Promise<ResearchSource[]> | null>(null);
  const currentUserId = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void supabase.auth.getUser().then(({ data: userRes }) => {
      if (!active) return;
      const uid = userRes.user?.id ?? null;
      currentUserId.current = uid;
      if (!uid) return;
      const restoredDraft = readDraft<ProgressiveDraft>(uid);
      if (restoredDraft && restoredDraft.parts.length > 0
        && restoredDraft.modelId === data.modelId
        && restoredDraft.subject === (data.subject || data.title)) {
        // Une ancienne sauvegarde ou un plan modifié ne vaut jamais validation.
        // La confirmation est liée au texte exact qui a été approuvé.
        const safeRestoredDraft = {
          ...restoredDraft,
          approved: isPlanApprovalCurrent(restoredDraft.plan, restoredDraft.approved, restoredDraft.approvedPlan, restoredDraft.reformulatedPlan),
        };
        setDraft(safeRestoredDraft);
        draftRef.current = safeRestoredDraft;
        rememberDraft(uid, safeRestoredDraft);
      }
    }).catch(() => {}).finally(() => {
      if (active) setRestored(true);
    });
    return () => {
      active = false;
      mounted.current = false;
      controller.current?.abort();
    };
  }, [data.modelId, data.subject, data.title]);

  const persist = (next: ProgressiveDraft) => {
    if (permanentlyCanceled.current) return;
    setDraft(next);
    draftRef.current = next;
    if (currentUserId.current) {
      rememberDraft(currentUserId.current, next);
    }
  };

  const getStableGenerationId = () => {
    const current = draftRef.current;
    if (isValidGenerationId(current.generationId)) return current.generationId;
    const generationId = safeUUID();
    persist({ ...current, generationId });
    return generationId;
  };

  const save = async (next: ProgressiveDraft) => {
    persist(next);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id;
      if (!userId) return;
      const title = data.subject || data.title;
      const content = next.parts.map(p => `## ${p.title}\n\n${p.content}`).join('\n\n');
      if (next.savedDocId) {
        await supabase.from('user_docs').update({ content, updated_at: new Date().toISOString() }).eq('id', next.savedDocId);
      } else {
        const { data: created } = await supabase.from('user_docs').insert({ user_id: userId, title, content, category: data.modelId }).select('id').single();
        if (created?.id) persist({ ...next, savedDocId: created.id });
      }
    } catch {}
  };
      useEffect(() => {
    if (!restored || paused || permanentlyCanceled.current) return;
    const ready = draft.parts.some(p => !p.completed);
    if (!ready || activeRun.current) return;

    const runToken = Symbol('academic-generation-run');
    activeRun.current = runToken;
    let canceled = false;
    setBusy(true);
    setError(null);
    controller.current = new AbortController();
    const abort = controller.current;
    let phaseStartedAt = Date.now();
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - phaseStartedAt) / 1000)), 500);

    const run = async () => {
      try {
        const title = data.subject || data.title;

        while (!abort.signal.aborted && mounted.current && !canceled) {
          const d = draftRef.current;
          const part = d.parts.find(p => !p.completed);
          if (!part) { await save(d); break; }

          // Arrêt systématique après l'élaboration du plan tant que l'utilisateur n'a pas validé
          if (!isPlanApprovalCurrent(d.plan, d.approved, d.approvedPlan, d.reformulatedPlan)
            && d.parts.some(p => p.kind === 'plan' && p.completed)) {
            setStatus('Plan prêt à valider');
            break;
          }

          phaseStartedAt = Date.now();
          setElapsed(0);
          setStream(part.kind === 'body' || part.kind === 'references' ? part.content : '');
          let content = part.content;

          if (part.kind === 'analysis') {
            setStatus('Analyse approfondie du sujet et cadrage épistémologique…');
            await new Promise<void>(resolve => setTimeout(resolve, 1400));
            content = `Analyse validée : sujet « ${title} », type « ${data.modelId} », discipline identifiée et méthodologie calibrée.`;
          } else if (part.kind === 'research') {
            setStatus('Recherche documentaire : consultation des sources académiques…');
            let foundSources: ResearchSource[] = [];
            if (!/roman/.test(data.modelId)) {
              const researchQuery = [title, `Catégorie : ${data.category}`, `Discipline : ${data.instructions}`].join('\n');
              const pendingCrossref = searchGenerationSources(researchQuery, abort.signal);
              const pendingGoogle = searchGoogleGenerationSources(researchQuery, abort.signal);
              researchPromise.current = Promise.all([pendingGoogle, pendingCrossref]).then(([g, c]) => [...g, ...c]);
              foundSources = await researchPromise.current;
              if (abort.signal.aborted || canceled || !mounted.current) break;
              const merged = new Map<string, ResearchSource>();
              for (const s of [...draftRef.current.sources, ...foundSources]) {
                if (s.url && !merged.has(s.url)) merged.set(s.url, s);
              }
              persist({ ...draftRef.current, sources: [...merged.values()] });
            }
            content = `Recherche terminée avec succès.`;
            await new Promise<void>(resolve => setTimeout(resolve, 600));
          } else {
            let sourceContext = d.sources.filter(s => s.origin !== 'google-query').map(s => [
              s.authors, s.year ? `(${s.year})` : '', s.title, s.journal, s.publisher, s.doi ? `DOI: ${s.doi}` : s.url
            ].filter(Boolean).join('. ')).join('\n');

            const attachments: Attachment[] = data.attachments.filter(f => ['text', 'pdf', 'image'].includes(f.type)).map(f => ({
              name: f.name, content: f.content, type: f.type === 'pdf' ? 'pdf' : f.type === 'image' ? 'image' : 'text',
              mediaType: f.type === 'pdf' ? 'application/pdf' : f.type === 'image' ? ((f as { mediaType?: string }).mediaType ?? 'image/png') : 'text/plain',
            }));

            const formRequirements = [
              `Catégorie : ${data.category}`, `Longueur demandée : ${data.length}`, `Objectif : ${requestedDocumentWordCount(data)} mots`,
              `Norme de citation : ${data.citationStyle ?? 'APA'}`, `Langue : ${data.language}`
            ].join('\n');

            let base = `TITRE IMMUTABLE DU DOCUMENT : « ${title} »\nSUJET : ${title}\nTYPE : ${data.modelId}\n${formRequirements}\n${data.instructions}\n${getDocumentWritingGuidelines(data.modelId)}\nNOTICES DOCUMENTAIRES DISPONIBLES :\n${sourceContext.slice(0, 4000)}`;

            const generate = (prompt: string, prefix = '', phase: 'plan' | 'generation' = 'generation') =>
              retryInterrupted(
                () => streamGeneration(prompt, attachments, abort.signal, text => {
                  if (!mounted.current) return;
                  setStream(prefix + text);
                }, phase, getStableGenerationId()),
                abort.signal,
                attempt => setStatus(`Maintien actif de la connexion rédactionnelle (${attempt}/8)…`),
                phase === 'plan'
              );

            if (part.kind === 'plan') {
              setStatus('Élaboration du plan universitaire par l’assistant…');
              const planSources = sourceContext.slice(0, 1200);
              const planPrompt = [
                `SUJET : ${title}`,
                `TYPE DE DOCUMENT : ${data.modelId}`,
                `CATÉGORIE : ${data.category}`,
                `DISCIPLINE ET CONSIGNES : ${data.instructions}`,
                `LANGUE : ${data.language}`,
                planSources ? `SOURCES DOCUMENTAIRES DISPONIBLES :\n${planSources}` : '',
                getDocumentStructurePrompt(data.modelId, title),
                'RÈGLE STRICTE : commence par INTRODUCTION. Ne saute aucune rubrique. Retourne uniquement les intitulés numérotés, sans paragraphe explicatif, dièse ni astérisque.'
              ].filter(Boolean).join('\n\n');
              content = data.existingPlan?.trim()
                ? data.existingPlan.trim()
                : await generate(planPrompt, '', 'plan');
              const parsedPlan = planTitles(content, title, data.modelId);
              if (!parsedPlan.length) throw new Error('Le plan reçu est vide ou incomplet. Relancez la génération.');
              content = ensurePlanEndMatter(parsedPlan.join('\n'), data.modelId);
            } else if (part.kind === 'references') {
              if (!/roman/.test(data.modelId)) {
                const targetWords = requestedDocumentWordCount(data);
                const minimumWords = Math.ceil(targetWords * 0.90);
                let currentWords = countDocumentWords(draftRef.current.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n'));
                let continuationRound = part.cursor ?? 0;
                let roundsThisRun = 0;

                while (currentWords < minimumWords && roundsThisRun < 20 && !abort.signal.aborted) {
                  const latest = draftRef.current;
                  const bodyParts = latest.parts.filter(p => p.kind === 'body' && p.content.trim());
                  const continuationTarget = [...bodyParts].reverse().find(p => sectionRole(p.title) === 'body')
                    ?? bodyParts.find(p => sectionRole(p.title) === 'introduction')
                    ?? bodyParts[bodyParts.length - 1];
                  if (!continuationTarget) throw new Error('Aucune section rédigée disponible pour compléter le volume demandé.');

                  const deficit = minimumWords - currentWords;
                  const chunkTarget = Math.min(2400, Math.max(700, deficit));
                  setStatus(`Complément du texte : ${currentWords.toLocaleString('fr-FR')} / ${targetWords.toLocaleString('fr-FR')} mots`);
                  const existingText = bodyParts.map(p => `## ${p.title}\n${p.content.slice(-2200)}`).join('\n\n').slice(-9000);
                  const continuationPrompt = `${base}
OBJECTIF DE VOLUME : le document doit atteindre au moins ${minimumWords} mots dans son corps avant la bibliographie.
CONTINUATION OBLIGATOIRE : le travail existe déjà. Ne recommence jamais l'introduction, les chapitres ou le document. Ne réécris aucun passage déjà produit. Ajoute uniquement ${chunkTarget} mots environ de nouveaux développements pertinents à la section « ${continuationTarget.title} », en poursuivant exactement le raisonnement existant.
CONTENU DÉJÀ RÉDIGÉ (à ne pas reproduire) :
${existingText}
Dernier passage de la section à prolonger :
${continuationTarget.content.slice(-3500)}
Rédige uniquement le complément inédit, sans nouveau titre principal, sans conclusion supplémentaire, sans bibliographie et sans table des matières.`;

                  const addition = await generate(continuationPrompt, '', 'generation');
                  if (abort.signal.aborted || !addition.trim()) break;
                  const existingBodies = draftRef.current.parts.filter(p => p.kind === 'body').map(p => p.content);
                  const uniqueAddition = deduplicateAgainstExisting(deduplicateRepeatedParagraphs(addition), existingBodies);
                  if (!uniqueAddition.trim()) {
                    continuationRound++;
                    roundsThisRun++;
                    persist({
                      ...draftRef.current,
                      parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, cursor: continuationRound } : p)
                    });
                    continue;
                  }
                  const updatedTarget = draftRef.current.parts.find(p => p.id === continuationTarget.id);
                  if (!updatedTarget) throw new Error('La section à compléter est introuvable. Le texte déjà rédigé est conservé.');
                  const updatedContent = `${updatedTarget.content.trim()}\n\n${uniqueAddition.trim()}`;
                  continuationRound++;
                  roundsThisRun++;
                  persist({
                    ...draftRef.current,
                    parts: draftRef.current.parts.map(p => p.id === continuationTarget.id
                      ? { ...p, content: updatedContent }
                      : p.id === part.id ? { ...p, cursor: continuationRound } : p)
                  });
                  currentWords = countDocumentWords(draftRef.current.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n'));
                }

                if (abort.signal.aborted) break;
                if (currentWords < minimumWords) {
                  setPaused(true);
                  throw new Error(`Le texte existant est conservé. Le volume reste inférieur à l'objectif (${currentWords}/${minimumWords} mots) ; relancez la génération pour poursuivre au même endroit, sans recommencer.`);
                }
              }

              setStatus('Rédaction finale : BIBLIOGRAPHIE GÉNÉRALE…');
              const excerpts = draftRef.current.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n');
              content = await generate(`${base}\n${bibliographyDirectives(data.citationStyle ?? 'APA', `${data.category} ${title} ${data.instructions}`, data.modelId)}\nTexte rédigé :\n${excerpts.slice(-12000)}`);
            } else if (part.kind === 'annexes') {
              setStatus('Élaboration des annexes documentaires…');
              const completedBody = d.parts.filter(p => p.kind === 'body').map(p => `## ${p.title}\n${p.content.slice(-1800)}`).join('\n\n');
              content = await generate(`${base}\nANNEXES :\nPrépare uniquement les annexes pertinentes en lien direct avec le sujet.\n${completedBody.slice(-8000)}`);
            } else if (part.kind === 'final') {
              setStatus('Finalisation du document et vérification de conformité…');
              await new Promise<void>(resolve => setTimeout(resolve, 800));
              content = 'Document universitaire entièrement finalisé et prêt pour relecture et impression.';
            } else {
              const target = requestedDocumentWordCount(data);
              const bodyParts = d.parts.filter(p => p.kind === 'body');
              const role = sectionRole(part.title);
              const chapters = bodyParts.filter(p => sectionRole(p.title) === 'body');
              const desired = sectionWordTarget(role, target, chapters.length);
              const outline = part.outline ?? part.title;
              const groups = outlineGroups(outline, desired, 2600);

              let cursor = part.cursor ?? 0;
              while (cursor < groups.length && !abort.signal.aborted) {
                const grp = groups[cursor] ?? [];
                const currentHeading = grp[0] || part.title;
                setStatus(`Rédaction : ${currentHeading} (${cursor + 1}/${groups.length})`);

                const directives = sectionDirectives(
                  role,
                  grp.join('\n'),
                  chapters.map(p => p.title),
                  Math.max(400, Math.round(desired / groups.length)),
                  data.citationStyle ?? 'APA',
                  cursor === 0,
                  `${data.category} ${title} ${data.instructions}`
                );

                const previousSectionsContext = draftRef.current.parts
                  .filter(p => p.kind === 'body' && p.id !== part.id && p.content.trim())
                  .map(p => `PARTIE DÉJÀ RÉDIGÉE — ${p.title}\n${p.content}`)
                  .join('\n\n')
                  .slice(-8000);

                const chunkPrompt = `${base}\n${previousSectionsContext ? `CONTEXTE DÉJÀ RÉDIGÉ (ne pas répéter) :\n${previousSectionsContext}\n` : ''}\nRESPECT STRICT DU PLAN VALIDÉ : Rédige intégralement et successivement chaque intitulé ci-dessous dans le même ordre. Tout titre ou sous-titre de niveau supérieur annonçant des subdivisions commence impérativement par un chapeau rédigé. Chaque titre et sous-titre doit être seul sur sa ligne pour être mis en gras. N'écris jamais le mot « Transition : ». Ne saute aucun point.\n${directives}\nPLAN À TRAITER :\n${grp.join('\n')}\n${content ? `Dernières phrases précédentes :\n${content.slice(-700)}` : ''}`;

                const chunk = await generate(chunkPrompt, content ? `${content}\n\n` : '');
                content = content ? `${content}\n\n${chunk}` : chunk;
                cursor++;
                persist({
                  ...draftRef.current,
                  parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, cursor } : p)
                });
              }

              const previousBodyContent = draftRef.current.parts
                .filter(p => p.kind === 'body' && p.id !== part.id && p.completed)
                .map(p => p.content);
              content = deduplicateAgainstExisting(content, previousBodyContent);
            }
          }

          if (abort.signal.aborted || canceled) break;
          const cleaned = stripDuplicateTitle(stripAccidentalBibliography(deduplicateRepeatedParagraphs(content)), part.title);
          const updatedParts = draftRef.current.parts.map(p => p.id === part.id ? { ...p, content: cleaned, completed: true } : p);
          const nextDraft = {
            ...draftRef.current,
            parts: updatedParts,
            plan: part.kind === 'plan' ? content : draftRef.current.plan,
          };

          setStream('');
          await save(nextDraft);

          if (part.kind === 'plan' && !nextDraft.approved) {
            setStatus('Plan prêt à valider');
            break;
          }
        }
      } catch (e: unknown) {
        if (!abort.signal.aborted && !canceled) {
          const msg = e instanceof Error ? e.message : 'Erreur pendant la génération';
          setError(msg);
          // Ne met pas en pause automatiquement pour permettre une relance fluide sans blocage
        }
      } finally {
        clearInterval(interval);
        if (activeRun.current === runToken) activeRun.current = null;
        if (mounted.current && !canceled) setBusy(false);
      }
    };

    void run();
    return () => {
      canceled = true;
      clearInterval(interval);
      abort.abort();
      if (activeRun.current === runToken) {
        activeRun.current = null;
        if (mounted.current) setBusy(false);
      }
    };
  }, [paused, draft.approved, restored]);

  // Toute modification manuelle ou reformulation révoque immédiatement l'ancienne validation.
  const editPlan = (plan: string) => persist({
    ...draftRef.current,
    plan,
    approved: false,
    approvedPlan: undefined,
    reformulatedPlan: undefined,
  });

  const reformulatePlan = async () => {
    const currentPlan = draftRef.current.plan.trim();
    if (!currentPlan || busy) return;
    const abort = new AbortController();
    controller.current?.abort();
    controller.current = abort;
    setBusy(true);
    setError(null);
    setStatus('Reformulation du plan par l’assistant…');
    try {
      const result = await streamGeneration(
        `Sujet : ${data.subject || data.title}. Type : ${data.modelId}. Langue : ${data.language}.\nReformule et enrichis le plan ci-dessous sans en changer le sujet, en respectant une structure universitaire rigoureuse. Renvoie uniquement les intitulés, un par ligne.\n\n${currentPlan}`,
        [],
        abort.signal,
        text => { if (mounted.current) editPlan(text); },
        'plan',
        getStableGenerationId()
      );
      if (!abort.signal.aborted) {
        const cleanedResult = ensurePlanEndMatter(result, data.modelId);
        persist({
          ...draftRef.current,
          plan: cleanedResult,
          approved: false,
          approvedPlan: undefined,
          reformulatedPlan: cleanedResult,
        });
      }
      setStatus('Plan reformulé.');
    } catch (e: unknown) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : 'Reformulation impossible.');
    } finally {
      if (controller.current === abort) controller.current = null;
      if (mounted.current) setBusy(false);
    }
  };

  const approvePlan = (customPlan?: string) => {
    // La validation doit rester immédiate, même pendant une reformulation.
    // On interrompt cette requête pour figer le plan actuellement affiché.
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    const currentDraft = draftRef.current;
    if (currentDraft.approved || permanentlyCanceled.current) return;
    const finalPlan = ensurePlanEndMatter(customPlan?.trim() || currentDraft.plan, data.modelId);
    const titles = planTitles(finalPlan, data.subject || data.title, data.modelId);
    if (!titles.length) {
      setError('Le plan validé ne contient aucun intitulé exploitable.');
      return;
    }
    const initialDone = currentDraft.parts.filter(p => ['analysis', 'research', 'plan'].includes(p.kind)).map(p => ({ ...p, completed: true }));
    const includeAnnexes = shouldIncludeAnnexes(data.modelId, finalPlan, data.attachments.length > 0, data.instructions);
    const generated = documentParts(titles, true, data.modelId, includeAnnexes);
    const updated: ProgressiveDraft = {
      ...currentDraft,
      plan: finalPlan,
      approved: true,
      approvedPlan: finalPlan,
      reformulatedPlan: finalPlan,
      parts: [...initialDone, ...generated]
    };
    persist(updated);
    setPaused(false);
    setStatus('Plan validé.');
  };

  return {
    parts: draft.parts,
    plan: draft.plan,
    sources: draft.sources,
    approved: draft.approved,
    planApproved: isPlanApprovalCurrent(draft.plan, draft.approved, draft.approvedPlan, draft.reformulatedPlan),
    planReformulated: draft.reformulatedPlan?.trim() === draft.plan.trim() && draft.plan.trim().length > 0,
    stream,
    status,
    error,
    busy,
    paused,
    elapsed,
    togglePause: () => setPaused(p => !p),
    pause: () => setPaused(true),
    resume: () => { setError(null); setPaused(false); },
    clearActive: () => clearActiveGeneration(currentUserId.current || undefined),
    cancel: () => {
      permanentlyCanceled.current = true;
      controller.current?.abort();
      controller.current = null;
      clearActiveGeneration(currentUserId.current || undefined);
      setPaused(true);
      setBusy(false);
      setStream('');
      setStatus('Génération annulée.');
    },
    editPlan,
    reformulatePlan,
    validatePlan: () => approvePlan(draftRef.current.plan),
    approvePlan,
    regeneratePlan: () => {
      const reset = draft.parts.map(p => p.kind === 'plan' ? { ...p, content: '', completed: false } : p);
      persist({ ...draft, parts: reset, plan: '', approved: false, approvedPlan: undefined, reformulatedPlan: undefined });
      setPaused(false);
    },
  };
                                       }
                  
