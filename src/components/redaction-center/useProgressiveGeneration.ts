import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import type { Attachment } from '@/lib/attachments';
import { initialParts, documentParts, planTitles, stripDuplicateTitle, stripAccidentalBibliography, stripConclusionContinuation, deduplicateRepeatedParagraphs, deduplicateAgainstExisting, type GenerationPart } from '@/lib/redaction-center/generation-progress';
import { streamGeneration, searchGenerationSources, searchGoogleGenerationSources, type ResearchSource } from '@/lib/redaction-center/generation-client';
import { sectionRole, sectionWordTarget, shouldIncludeAnnexes, bibliographyDirectives, getDocumentStructurePrompt, outlineGroups, sectionDirectives, getDocumentWritingGuidelines, countDocumentWords, requestedDocumentWordCount } from '@/lib/redaction-center/academic-prompts';
import { readDraft, rememberDraft, clearActiveGeneration } from '@/lib/redaction-center/generation-session';

export type ProgressiveDraft = {
  parts: GenerationPart[];
  plan: string;
  sources: ResearchSource[];
  approved: boolean;
  savedDocId?: string;
  modelId: string;
  subject: string;
  userId?: string;
  generationId: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RETRYABLE_GENERATION_ERROR = /failed to fetch|network|timeout|timed out|429|5\d\d|temporar|overload|rate.?limit|connection|stream.*closed|unexpected end|gateway/i;

async function retryInterrupted<T>(
  operation: () => Promise<T>,
  signal: AbortSignal,
  onRetry: (attempt: number) => void,
  maxAttempts = 5
): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) throw new DOMException('Generation aborted', 'AbortError');
    try {
      return await operation();
    } catch (error) {
      if (signal.aborted || attempt === maxAttempts || !RETRYABLE_GENERATION_ERROR.test(error instanceof Error ? error.message : String(error))) {
        throw error;
      }
      onRetry(attempt);
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException('Generation aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        }, Math.min(15000, 1000 * 2 ** (attempt - 1)));
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      });
    }
  }
  throw new Error('La génération n’a pas pu être reprise automatiquement.');
}

function isValidGenerationId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function safeUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {}
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function useProgressiveGeneration(data: GenerationFormData) {
  const [draft, setDraft] = useState<ProgressiveDraft>(() => ({
    parts: initialParts(data),
    plan: '',
    sources: [],
    approved: false,
    modelId: data.modelId,
    subject: data.subject || data.title,
    generationId: safeUUID(),
  }));
  const [stream, setStream] = useState('');
  const [status, setStatus] = useState('Analyse du sujet en cours');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [restored, setRestored] = useState(false);

  const controller = useRef<AbortController | null>(null);
  const activeRun = useRef<symbol | null>(null);
  const mounted = useRef(true);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const currentUserId = useRef<string>('');
  const permanentlyCanceled = useRef(false);
  const researchPromise = useRef<Promise<ResearchSource[]> | null>(null);

  // 1. Initialisation sécurisée liée à l'utilisateur courant
  useEffect(() => {
    let active = true;
    mounted.current = true;
    void supabase.auth.getUser().then(({ data: userRes }) => {
      if (!active) return;
      const uid = userRes.user?.id ?? '';
      currentUserId.current = uid;
      if (!uid || permanentlyCanceled.current) return;
      const saved = readDraft<ProgressiveDraft>(uid);
      if (saved && saved.modelId === data.modelId && saved.subject === (data.subject || data.title)) {
        // Restaurer le brouillon AVANT tout lancement réseau : évite une première
        // génération sur l'état vide suivie d'une seconde sur l'état restauré.
        const restoredDraft = {
          ...saved,
          generationId: isValidGenerationId(saved.generationId) ? saved.generationId : safeUUID(),
        };
        setDraft(restoredDraft);
        draftRef.current = restoredDraft;
        rememberDraft(uid, restoredDraft);
      }
    }).catch(() => {
      // Une indisponibilité de session ne doit pas bloquer le mode rédaction.
    }).finally(() => {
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

  // Garantit un UUID valide et stable pour toutes les requêtes d'une même rédaction,
  // y compris après restauration d'un ancien brouillon local.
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
    const ready = draft.parts.some(p => !p.completed) || (data.academicPlanMode !== 'start_writing' && !draft.approved && draft.parts.some(p => p.kind === 'plan' && p.completed)) || (data.academicPlanMode === 'start_writing' && draft.parts.some(p => p.kind === 'plan' && p.completed) && !draft.parts.some(p => p.kind === 'body'));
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
        // Reprise d'un plan déjà généré dans le mode « commencer la rédaction ».
        const savedPlanPart = draftRef.current.parts.find(p => p.kind === 'plan' && p.completed);
        if (data.academicPlanMode === 'start_writing' && savedPlanPart && !draftRef.current.parts.some(p => p.kind === 'body')) {
          const titles = planTitles(draftRef.current.plan || savedPlanPart.content, title, data.modelId);
          if (!titles.length) throw new Error('Le plan sauvegardé ne peut pas être converti en structure de rédaction. Regénérez le plan.');
          const completedPreparation = draftRef.current.parts.filter(p => ['analysis', 'research', 'plan'].includes(p.kind)).map(p => ({ ...p, completed: true }));
          const includeAnnexes = shouldIncludeAnnexes(data.modelId, draftRef.current.plan || savedPlanPart.content, data.attachments.length > 0, data.instructions);
          persist({ ...draftRef.current, parts: [...completedPreparation, ...documentParts(titles, true, data.modelId, includeAnnexes)] });
        }
        while (!abort.signal.aborted && mounted.current && !canceled) {
          const d = draftRef.current;
          const part = d.parts.find(p => !p.completed);
          if (!part) { await save(d); break; }
          if (!d.approved && data.academicPlanMode !== 'start_writing' && d.parts.some(p => p.kind === 'plan' && p.completed)) break;

          phaseStartedAt = Date.now();
          setElapsed(0);
          setStream(part.kind === 'body' || part.kind === 'references' ? part.content : '');
          let content = part.content;

          if (part.kind === 'analysis') {
            setStatus('Analyse du sujet en cours');
            content = [
              `Sujet analysé : ${title}`,
              `Catégorie : ${data.category} ; type de document : ${data.modelId}`,
              `Niveau : ${data.academicLevel ?? 'non précisé'} ; juridiction : ${data.jurisdiction ?? 'non précisée'}`,
              `Longueur demandée : ${requestedDocumentWordCount(data)} mots ; langue : ${data.language}`,
              `Norme de citation : ${data.citationStyle ?? 'APA'} ; sections : ${data.selectedSections.join(', ') || 'document complet'}`,
              `Pièces jointes analysables : ${data.attachments.filter(file => ['text', 'pdf', 'image'].includes(file.type)).length}`,
              'Opérations : lecture des consignes, identification de la discipline, contrôle des exigences du formulaire et préparation des requêtes documentaires.'
            ].join('\n');
          } else if (part.kind === 'research') {
            // La recherche est une étape distincte : ses réponses sont reçues et
            // affichées avant que la génération du plan ne puisse commencer.
            setStatus('Recherche documentaire : consultation de Google et Crossref…');
            let foundSources: ResearchSource[] = [];
            if (!/roman/.test(data.modelId)) {
              const researchQuery = [
                title,
                `Catégorie : ${data.category}`,
                `Type : ${data.modelId}`,
                `Pays : ${data.country ?? 'non précisé'} ; juridiction : ${data.jurisdiction ?? 'non précisée'}`,
                `Discipline et consignes : ${data.instructions}`
              ].join('\n');
              const pendingCrossref = searchGenerationSources(researchQuery, abort.signal);
              const pendingGoogle = searchGoogleGenerationSources(researchQuery, abort.signal);
              researchPromise.current = Promise.all([pendingGoogle, pendingCrossref]).then(([google, crossref]) => [...google, ...crossref]);
              foundSources = await researchPromise.current;
              if (abort.signal.aborted || canceled || !mounted.current) break;
              const merged = new Map<string, ResearchSource>();
              for (const source of [...draftRef.current.sources, ...foundSources]) {
                if (source.url && !merged.has(source.url)) merged.set(source.url, source);
              }
              persist({ ...draftRef.current, sources: [...merged.values()] });
            }
            const effectiveSources = draftRef.current.sources.filter(source =>
              source.origin !== 'google-query' && /^https?:\/\//i.test(source.url)
            );
            if (!/roman/.test(data.modelId) && effectiveSources.length === 0) {
              setStatus('Recherche documentaire : aucune source vérifiable reçue. Nouvelle tentative nécessaire.');
              throw new Error('Aucune source documentaire vérifiable n’a été retournée par Google ou Crossref. Le plan reste masqué. Cliquez sur « Reprendre » pour relancer la recherche.');
            }
            setStatus(`Recherche documentaire terminée : ${effectiveSources.length} source(s) effectivement retournée(s).`);
            content = `Recherche documentaire terminée. ${effectiveSources.length} source(s) effectivement retournée(s) par Google et Crossref.`;
            // Laisse le temps à l'utilisateur de voir les résultats avant le passage au plan.
            await new Promise<void>(resolve => setTimeout(resolve, 900));
          } else {
            let sourceContext = d.sources.filter(s => s.origin !== 'google-query').map(s => [
              s.authors,
              s.year ? `(${s.year})` : "",
              s.title,
              s.journal,
              s.volume ? `vol. ${s.volume}` : "",
              s.issue ? `n° ${s.issue}` : "",
              s.pages ? `pp. ${s.pages}` : "",
              s.publisher,
              s.doi ? `DOI: ${s.doi}` : s.url,
            ].filter(Boolean).join(". ")).join('\n');
            const attachments: Attachment[] = data.attachments.filter(f => ['text', 'pdf', 'image'].includes(f.type)).map(f => ({
              name: f.name, content: f.content, type: f.type === 'pdf' ? 'pdf' : f.type === 'image' ? 'image' : 'text',
              mediaType: f.type === 'pdf' ? 'application/pdf' : f.type === 'image' ? ((f as { mediaType?: string }).mediaType ?? 'image/png') : 'text/plain',
            }));
            const formRequirements = [
              `Catégorie du document : ${data.category}`,
              `Niveau académique : ${data.academicLevel ?? 'non précisé'}`,
              `Longueur sélectionnée : ${data.length} ; objectif cible : environ ${requestedDocumentWordCount(data)} mots (tolérance de ± 10 %)`,
              `Pages personnalisées : ${data.customPages ?? 'non précisées'}`,
              `Pays : ${data.country ?? 'non précisé'} ; juridiction : ${data.jurisdiction ?? 'non précisée'}`,
              `Institution : ${data.institution ?? 'non précisée'}`,
              `Périmètre : ${data.scope} ; sections choisies : ${data.selectedSections.join(', ') || 'document complet'}`,
              `Mode de plan : ${data.academicPlanMode ?? 'standard'}`,
              `Norme bibliographique : ${data.citationStyle ?? 'APA'} ; tonalité : ${data.tone ?? 'Académique'} ; langue : ${data.language}`,
            ].join('\n');
            const isLegalDocument = /jurid|droit|legal/i.test([data.category, data.modelId, data.instructions].join(' '));
            const legalResearchRules = isLegalDocument
              ? "\\nEXIGENCES RENFORCÉES EN DROIT : identifie les instruments internationaux, régionaux et nationaux applicables, les lois et règlements en vigueur, la jurisprudence pertinente et une doctrine substantielle. Priorise les textes officiels de la juridiction indiquée et les auteurs congolais ou spécialistes reconnus uniquement lorsque leurs publications sont confirmées par les notices documentaires ou les pages consultées. Cite les dispositions précises après vérification. N'invente jamais un auteur, un ouvrage, une loi, un article, une décision ou une référence de Journal officiel. Si une source ne permet pas de confirmer l'auteur, ne lui attribue aucun nom."
              : '';
            let base = `TITRE EXACT ET IMMUTABLE DU DOCUMENT : « ${title} ». Reproduis ce titre exactement dans le document final ; ne le paraphrase, ne le corrige et ne le remplace jamais.\nSUJET : ${title}\nTYPE : ${data.modelId}\nEXIGENCES DU FORMULAIRE À RESPECTER SANS EXCEPTION :\n${formRequirements}\nCONSIGNES COMPLÉMENTAIRES :\n${data.instructions}\n${getDocumentWritingGuidelines(data.modelId)}\n${legalResearchRules}\nDOCUMENTS ET NOTICES FOURNIS (ne pas inventer les éléments manquants) :\n${sourceContext.slice(0, 4000)}`;

            const generate = (prompt: string, prefix = '', phase: 'plan' | 'generation' = 'generation') =>
              retryInterrupted(
                () => streamGeneration(prompt, attachments, abort.signal, text => {
                  if (!mounted.current) return;
                  const currentText = prefix + text;
                  setStream(part.kind === 'final' ? '' : currentText);
                  // Ne valider le contenu qu'à la fin du groupe : un flux interrompu
                  // ne doit jamais écraser le dernier groupe entièrement enregistré.
                }, phase, getStableGenerationId()),
                abort.signal,
                attempt => setStatus(`Interruption temporaire : reprise automatique (${attempt}/5)…`)
              );

            if (part.kind === 'plan') {
              setStatus('Élaboration du plan par l’assistant…');
              content = data.existingPlan?.trim()
                ? data.existingPlan.trim()
                : await generate(`${base}\n${getDocumentStructurePrompt(data.modelId, title)}\nRÈGLE ABSOLUE : commence par INTRODUCTION. Ne modifie jamais le titre exact du document. N'ajoute aucune rubrique qui n'est pas prévue par la structure demandée.`, '', 'plan');
              const parsedPlan = planTitles(content, title, data.modelId);
              if (!parsedPlan.length) {
                throw new Error('Le plan reçu est vide ou illisible. Cette étape reste inachevée ; relancez la génération du plan.');
              }
              content = parsedPlan.join('\n');
            } else if (part.kind === 'references') {
              setStatus('Vérification des sources et classement bibliographique…');
              // La recherche ne retarde jamais le plan ni les chapitres. On lui accorde
              // une courte fenêtre supplémentaire uniquement avant la bibliographie.
              if (researchPromise.current) {
                await Promise.race([
                  researchPromise.current,
                  new Promise<ResearchSource[]>(resolve => setTimeout(() => resolve([]), 4500)),
                ]);
              }
              sourceContext = draftRef.current.sources.filter(s => s.origin !== 'google-query').map(s => [
                s.authors,
                s.year ? `(${s.year})` : "",
                s.title,
                s.journal,
                s.volume ? `vol. ${s.volume}` : "",
                s.issue ? `n° ${s.issue}` : "",
                s.pages ? `pp. ${s.pages}` : "",
                s.publisher,
                s.doi ? `DOI: ${s.doi}` : s.url,
              ].filter(Boolean).join(". ")).join('\n');
              base = base.replace(/DOCUMENTS ET NOTICES FOURNIS[\\s\\S]*$/, `DOCUMENTS ET NOTICES FOURNIS (ne pas inventer les éléments manquants) :\n${sourceContext.slice(0, 4000)}`);
              const excerpts = draftRef.current.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n');
              content = await generate(`${base}\n${bibliographyDirectives(data.citationStyle ?? 'APA', `${data.category} ${title} ${data.instructions}`, data.modelId)}\nNOTICES DOCUMENTAIRES RETOURNÉES PAR CROSSREF (métadonnées, pas preuve de lecture intégrale) :\n${sourceContext.slice(0, 12000) || 'Aucune notice Crossref vérifiable reçue.'}\nTexte rédigé (extraits) :\n${excerpts.slice(-12500)}`);
            } else if (part.kind === 'annexes') {
              setStatus('Élaboration des annexes à partir des documents fournis…');
              const completedBody = d.parts.filter(p => p.kind === 'body').map(p => `## ${p.title}\n${p.content.slice(-1800)}`).join('\n\n');
              content = await generate(`${base}\nÉLABORATION DES ANNEXES :
- Prépare uniquement les annexes réellement utiles au document et fondées sur les pièces jointes ou les données explicitement fournies.
- Tu peux organiser les annexes en ANNEXE 1, ANNEXE 2, etc., avec un titre explicite et une courte note de provenance.
- N'invente aucun questionnaire administré, tableau de résultats, procès-verbal, texte légal, donnée, image ou document.
- Si une pièce jointe contient un élément pouvant être reproduit ou synthétisé en annexe, indique clairement sa source et préserve son sens.
- Si aucune annexe exploitable n'est présente, indique sobrement : "Aucune annexe documentaire n'a été fournie pour ce travail."
Extraits du document pour déterminer les annexes utiles :
${completedBody.slice(-10000)}`);
            } else if (part.kind === 'final') {
              setStatus('Relecture linguistique et amélioration du style…');
              const sectionsToReview = draftRef.current.parts.filter(p => p.kind === 'body' && p.completed && !p.revised);
              for (const section of sectionsToReview) {
                if (abort.signal.aborted) break;
                const paragraphs = section.content.split(/\n\s*\n/).filter(Boolean);
                const batches: string[] = [];
                let currentBatch = '';
                for (const paragraph of paragraphs) {
                  if (currentBatch && currentBatch.length + paragraph.length > 8500) {
                    batches.push(currentBatch);
                    currentBatch = paragraph;
                  } else {
                    currentBatch = currentBatch ? currentBatch + '\n\n' + paragraph : paragraph;
                  }
                }
                if (currentBatch) batches.push(currentBatch);
                const revisedBatches: string[] = [];
                let previousContext = '';
                for (let index = 0; index < batches.length; index++) {
                  if (abort.signal.aborted) break;
                  const batch = batches[index] ?? '';
                  setStatus('Relecture stylistique : ' + section.title);
                  const reviewPrompt = base + '\nMISSION DE RÉVISION FINALE : améliore la qualité de langue, la précision du vocabulaire, la fluidité, la cohérence argumentative et les transitions.\nCONSERVATION STRICTE : ne résume pas, ne supprime aucune idée, aucun sous-titre, aucune démonstration, aucun exemple, aucune citation, aucun numéro, aucune date ni aucune référence juridique ou scientifique. Ne réduis pas le volume. N’ajoute aucun fait ni aucune source. Corrige seulement la langue et améliore la formulation.\nPartie : ' + section.title + '\nFragment ' + (index + 1) + '/' + batches.length + '.\n' + (previousContext ? 'Contexte précédent pour assurer la continuité (ne pas répéter) :\n' + previousContext + '\n' : '') + 'Texte à réviser :\n' + batch + '\nRenvoie uniquement le fragment révisé, en conservant ses titres et sa structure.';
                  try {
                    const revised = await retryInterrupted(
                      () => streamGeneration(reviewPrompt, [], abort.signal, () => {}, 'generation', getStableGenerationId()),
                      abort.signal,
                      attempt => setStatus(`Reprise automatique de la relecture (${attempt}/4)…`)
                    );
                    const originalWords = countDocumentWords(batch);
                    const revisedWords = countDocumentWords(revised);
                    revisedBatches.push(revised.trim() && revisedWords >= originalWords ? revised.trim() : batch);
                  } catch (reviewError) {
                    if (abort.signal.aborted) throw reviewError;
                    throw new Error(`La relecture de « ${section.title} » n’a pas pu être achevée. Le texte original est conservé ; cliquez sur « Reprendre » pour réessayer sans recommencer les parties déjà relues.`);
                  }
                  previousContext = batch.slice(-700);
                }
                if (!abort.signal.aborted && revisedBatches.length === batches.length) {
                  const revisedContent = revisedBatches.join('\n\n');
                  persist({
                    ...draftRef.current,
                    parts: draftRef.current.parts.map(p => p.id === section.id ? { ...p, content: revisedContent, revised: true } : p)
                  });
                }
              }
              const bodyParts = draftRef.current.parts.filter(p => p.kind === 'body');
              const finalWordCount = countDocumentWords(bodyParts.map(p => p.content).join(' '));
              const requestedTotal = requestedDocumentWordCount(data);
              const conclusionPart = bodyParts.find(p => sectionRole(p.title) === 'conclusion');
              const conclusionTarget = conclusionPart ? sectionWordTarget('conclusion', requestedTotal, bodyParts.filter(p => sectionRole(p.title) === 'body').length) : 0;
              const coreWordCount = countDocumentWords(bodyParts.filter(p => sectionRole(p.title) !== 'conclusion').map(p => p.content).join(' '));
              const coreTarget = requestedTotal - conclusionTarget;
              if (coreWordCount < coreTarget * 0.9) {
                throw new Error(`Le corps du document compte ${coreWordCount} mots sur ${Math.round(coreTarget)} visés, hors conclusion. La finalisation est suspendue pour préserver le volume des chapitres ; cliquez sur « Reprendre ».`);
              }
              content = 'Relecture linguistique et stylistique terminée.';
            } else {
              setStatus(`Rédaction : ${part.title}`);
              const target = requestedDocumentWordCount(data);
              const bodyParts = d.parts.filter(p => p.kind === 'body');
              const role = sectionRole(part.title);
              const chapters = bodyParts.filter(p => sectionRole(p.title) === 'body');
              const desired = sectionWordTarget(role, target, chapters.length);
              const outline = part.outline ?? part.title;
              const groups = outlineGroups(outline, desired, 2500);
              const outlineLineCount = Math.max(1, outline.split('\n').filter(line => line.trim()).length);

              let cursor = part.cursor ?? 0;
              while (cursor < groups.length && !abort.signal.aborted) {
                const grp = groups[cursor] ?? [];
                const isOpening = cursor === 0;
                const isFinal = cursor === groups.length - 1;
                const perGroup = Math.max(1, Math.round((desired * grp.length) / outlineLineCount));
                const directives = sectionDirectives(
                  role,
                  grp.join('\n'),
                  chapters.map(p => p.title),
                  perGroup,
                  data.citationStyle ?? 'APA',
                  isOpening,
                  [data.category, data.modelId, title, data.instructions, data.country, data.jurisdiction].filter(Boolean).join(' | ')
                );
                const previousSectionsContext = draftRef.current.parts
                  .filter(p => p.kind === 'body' && p.id !== part.id && p.content.trim())
                  .map(p => `PARTIE DÉJÀ RÉDIGÉE — ${p.title}\n${p.content}`)
                  .join('\n\n')
                  .slice(-9000);
                const chunkPrompt = `${base}\nCONTINUITÉ GLOBALE : les autres parties déjà rédigées ci-dessous servent de contexte. Ne reprends aucune de leurs idées, formulations ou exemples sauf nécessité explicite de transition ; apporte un développement nouveau et complémentaire.\n${previousSectionsContext ? `AUTRES PARTIES DÉJÀ RÉDIGÉES (contexte anti-répétition) :\n${previousSectionsContext}\n` : ''}\nSYNCHRONISATION STRICTE AU PLAN VALIDÉ : le titre de cette partie est exactement « ${part.title} ». Les seuls intitulés autorisés dans ce bloc sont ceux listés ci-dessous, dans le même ordre et avec le même libellé. Ne crée, ne supprime, ne renomme, ne déplace et ne fusionne aucun titre, chapitre, section, paragraphe ou sous-point. Ne transforme pas le titre du sujet en titre de chapitre. Rédige uniquement le contenu correspondant à ces intitulés.\n${directives}\n${isFinal ? 'Conclus cette partie de manière rigoureuse.' : 'NE CONCLUT PAS. Poursuis le raisonnement sans conclusion anticipée.'}\nPLAN VALIDÉ — intitulés exacts à respecter :\n${grp.join('\n')}\n${content ? `Dernières phrases précédentes du même bloc (continuité uniquement, sans répéter ni modifier le plan) :\n${content.slice(-800)}` : ''}`;

                const chunk = await generate(chunkPrompt, content ? `${content}\n\n` : '');
                content = content ? `${content}\n\n${chunk}` : chunk;
                cursor++;
                persist({
                  ...draftRef.current,
                  parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, cursor } : p)
                });
              }

              // Supprime les paragraphes longs déjà présents dans les parties précédentes.
              // Le comptage et les éventuels compléments sont effectués après ce nettoyage.
              const previousBodyContent = draftRef.current.parts
                .filter(p => p.kind === 'body' && p.id !== part.id && p.completed)
                .map(p => p.content);
              content = deduplicateAgainstExisting(content, previousBodyContent);
              persist({
                ...draftRef.current,
                parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, cursor } : p)
              });

              // Contrôle de longueur après les groupes : si le modèle a sous-rédigé,
              // demander un complément ciblé plutôt que valider silencieusement un texte trop court.
              let measuredWords = countDocumentWords(content);
              // La conclusion est une partie terminale : ne jamais lancer une seconde rédaction
              // de type « suite et approfondissement » si son premier jet est plus court.
              // Les compléments restent actifs pour l'introduction et les chapitres.
              const continuationAlreadySaved = role === 'conclusion' && cursor > groups.length;
              const maxSupplements = role === 'conclusion' ? 1 : 4;
              for (let attempt = 0; !continuationAlreadySaved && attempt < maxSupplements && measuredWords < desired * 0.9 && !abort.signal.aborted; attempt++) {
                const missingWords = Math.ceil(desired * 0.9) - measuredWords;
                setStatus(role === 'conclusion'
                  ? 'Achèvement de la conclusion générale…'
                  : `Complément rédactionnel : ${measuredWords.toLocaleString('fr-FR')} / ${desired.toLocaleString('fr-FR')} mots`);
                const supplementPrompt = role === 'conclusion'
                  ? `${base}\nCOMPLÉTER LA CONCLUSION EXISTANTE SANS CRÉER UNE NOUVELLE PARTIE : environ ${missingWords} mots manquent. Poursuis directement le raisonnement et les paragraphes existants. INTERDICTION ABSOLUE d'ajouter un titre, sous-titre ou rubrique, notamment « CONCLUSION GÉNÉRALE (SUITE ET APPROFONDISSEMENT) », « suite », « approfondissement » ou « complément ». Ne répète pas le titre ni les idées déjà traitées. Complète seulement la réponse à la problématique, la synthèse des chapitres, la discussion des hypothèses, les limites, les recommandations et l'ouverture. Termine le document dans ce même bloc.\nTexte déjà rédigé à poursuivre sans le recopier :\n${content.slice(-9000)}`
                  : `${base}\nObjectif de volume : rédige au moins ${missingWords} mots supplémentaires pour compléter cette partie.\nNe réécris pas le texte existant et ne répète aucune idée. Développe les aspects encore insuffisamment traités du plan, ajoute des explications, démonstrations, exemples pertinents et transitions. Respecte la discipline, les sources disponibles et le style demandé.\nPlan de cette partie :\n${outline}\nDernier extrait déjà rédigé (à ne pas répéter) :\n${content.slice(-9000)}`;
                const supplement = await generate(supplementPrompt, `${content}\n\n`);
                if (!supplement.trim()) break;
                const cleanSupplement = role === 'conclusion'
                  ? stripDuplicateTitle(stripConclusionContinuation(stripAccidentalBibliography(supplement)), part.title)
                  : supplement;
                if (cleanSupplement.trim()) content = `${content}\n\n${cleanSupplement}`;
                measuredWords = countDocumentWords(content);
                if (role === 'conclusion') cursor = groups.length + 1;
                persist({
                  ...draftRef.current,
                  parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, cursor } : p)
                });
              }
              if (role !== 'conclusion' && measuredWords < desired * 0.9 && !abort.signal.aborted) {
                throw new Error(`La section « ${part.title} » contient ${measuredWords} mots pour une cible de ${desired} (seuil de conformité : ${Math.ceil(desired * 0.9)}). Le texte est sauvegardé ; cliquez sur « Reprendre » pour compléter le volume sans perdre le contenu.`);
              }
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
          // Le flux courant appartient à la partie qui vient d'être terminée.
          // Le vider AVANT persist/save empêche son affichage une seconde fois
          // sous le titre de la partie suivante pendant la sauvegarde asynchrone.
          setStream('');
          await save(nextDraft);

          if (part.kind === 'plan' && !nextDraft.approved) {
            if (data.academicPlanMode === 'start_writing') {
              const currentDraft = draftRef.current;
              const titles = planTitles(currentDraft.plan || content, title, data.modelId);
              if (!titles.length) throw new Error('Le plan généré ne contient aucun intitulé exploitable. La rédaction ne peut pas commencer.');
              const initialDone = currentDraft.parts.filter(p => ['analysis', 'research', 'plan'].includes(p.kind)).map(p => ({ ...p, completed: true }));
              const includeAnnexes = shouldIncludeAnnexes(data.modelId, draftRef.current.plan || savedPlanPart.content, data.attachments.length > 0, data.instructions);
              persist({ ...currentDraft, parts: [...initialDone, ...documentParts(titles, true, data.modelId, includeAnnexes)] });
              setStatus('Plan élaboré. Démarrage automatique de la rédaction progressive…');
              continue;
            }
            setStatus('Plan prêt à valider');
            break;
          }
        }
      } catch (e: unknown) {
        if (!abort.signal.aborted && !canceled) {
          const msg = e instanceof Error ? e.message : 'Erreur pendant la génération';
          setError(/Failed to fetch|network|timeout|429|5\d\d|temporar|overload|connection/i.test(msg)
            ? `Le service reste indisponible après plusieurs reprises automatiques. Votre progression est conservée : ${msg}`
            : msg);
          setPaused(true);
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

  const editPlan = (plan: string) => {
    persist({ ...draftRef.current, plan });
  };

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
        `Sujet : ${data.subject || data.title}. Type : ${data.modelId}. Langue : ${data.language}.\nReformule et améliore le plan ci-dessous sans en changer le sujet, en conservant une structure universitaire cohérente. Renvoie uniquement le plan.\n\n${currentPlan}`,
        [],
        abort.signal,
        text => { if (mounted.current) editPlan(text); },
        'plan',
        getStableGenerationId()
      );
      if (!abort.signal.aborted) editPlan(result);
      setStatus('Plan reformulé. Vous pouvez le modifier ou le valider.');
    } catch (e: unknown) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : 'Reformulation impossible.');
    } finally {
      if (controller.current === abort) controller.current = null;
      if (mounted.current) setBusy(false);
    }
  };

  const approvePlan = (customPlan?: string) => {
    // La validation est atomique : un second clic ne peut pas relancer la création
    // des parties ni démarrer une deuxième rédaction.
    const currentDraft = draftRef.current;
    if (currentDraft.approved || permanentlyCanceled.current) return;
    const finalPlan = customPlan?.trim() || currentDraft.plan;
    const titles = planTitles(finalPlan, data.subject || data.title, data.modelId);
    if (!titles.length) {
      setError('Impossible de démarrer la rédaction : le plan validé ne contient aucun intitulé exploitable. Regénérez ou corrigez le plan.');
      setPaused(true);
      return;
    }
    const initialDone = currentDraft.parts.filter(p => ['analysis', 'research', 'plan'].includes(p.kind)).map(p => ({ ...p, completed: true }));
    const includeAnnexes = shouldIncludeAnnexes(data.modelId, draftRef.current.plan || savedPlanPart.content, data.attachments.length > 0, data.instructions);
    const generated = documentParts(titles, true, data.modelId, includeAnnexes);
    const updated: ProgressiveDraft = {
      ...currentDraft,
      plan: finalPlan,
      approved: true,
      parts: [...initialDone, ...generated]
    };
    persist(updated);
    setPaused(false);
    setStatus('Validation du plan confirmée. Une seule rédaction va commencer…');
    // Ne pas appeler save(updated) ici : la boucle principale sauvegarde la première
    // partie terminée. L'ancien appel parallèle pouvait insérer un second document
    // et réécrire un brouillon plus ancien pendant que la rédaction avançait.
  };

  const regeneratePlan = () => {
    const reset = draft.parts.map(p => p.kind === 'plan' ? { ...p, content: '', completed: false } : p);
    persist({ ...draft, parts: reset, plan: '', approved: false });
    setPaused(false);
  };

  return {
    parts: draft.parts,
    plan: draft.plan,
    sources: draft.sources,
    approved: draft.approved,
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
      setStatus('Génération définitivement annulée');
    },
    editPlan,
    reformulatePlan,
    validatePlan: () => approvePlan(draftRef.current.plan),
    approvePlan,
    regeneratePlan,
  };
    }
      
