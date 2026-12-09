import { useEffect, useRef, useState } from 'react';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import type { Attachment } from '@/lib/attachments';
import { initialParts, documentParts, planTitles, stripDuplicateTitle, stripAccidentalBibliography, type GenerationPart, PHASE_SECONDS } from '@/lib/redaction-center/generation-progress';
import { streamGeneration, searchGenerationSources, type ResearchSource } from '@/lib/redaction-center/generation-client';
import { rememberDraft, readDraft, clearActiveGeneration } from '@/lib/redaction-center/generation-session';
import { getDocumentStructurePrompt, sectionRole, sectionWordTarget, sectionDirectives, bibliographyDirectives, outlineHeadingCount, paragraphsPerHeading, outlineGroups } from '@/lib/redaction-center/academic-prompts';
import { supabase } from '@/integrations/supabase/client';

export interface GenerationDraft {
  formData: GenerationFormData;
  parts: GenerationPart[];
  plan: string;
  approved: boolean;
  sources: ResearchSource[];
  savedDocId?: string;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); });
  });

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function useProgressiveGeneration(data: GenerationFormData) {
  const [parts, setParts] = useState<GenerationPart[]>(() => initialParts(data));
  const [plan, setPlan] = useState('');
  const [approved, setApproved] = useState(false);
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [stream, setStream] = useState('');
  const [status, setStatus] = useState('Démarrage de l’Atelier…');
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const draftRef = useRef<GenerationDraft>({ formData: data, parts: initialParts(data), plan: '', approved: false, sources: [] });
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const existing = readDraft<GenerationDraft>();
    if (existing?.formData && Array.isArray(existing.parts) && (existing.formData.subject === data.subject || existing.formData.title === data.title)) {
      draftRef.current = existing;
      setParts(existing.parts);
      setPlan(existing.plan);
      setApproved(existing.approved);
      setSources(existing.sources);
    } else {
      draftRef.current = { formData: data, parts: initialParts(data), plan: '', approved: false, sources: [] };
    }
    setReady(true);
    return () => { mounted.current = false; controller.current?.abort(); };
  }, [data]);

  const persist = (d: GenerationDraft) => {
    draftRef.current = d;
    setParts(d.parts);
    setPlan(d.plan);
    setApproved(d.approved);
    setSources(d.sources);
    rememberDraft(d);
  };

  const save = async (draft: GenerationDraft) => {
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes?.user?.id;
      if (!userId) return;
      const title = data.subject || data.title;
      const content = draft.parts.filter(p => p.kind === 'body' || p.kind === 'references').map(p => `${p.title}\n\n${p.content}`).join('\n\n');
      if (draft.savedDocId) {
        await supabase.from('user_docs').update({ content, updated_at: new Date().toISOString() }).eq('id', draft.savedDocId);
      } else {
        const { data: created } = await supabase.from('user_docs').insert({ user_id: userId, title, content, category: data.modelId }).select('id').single();
        if (created?.id) persist({ ...draftRef.current, savedDocId: created.id });
      }
    } catch {}
  };

  const run = async () => {
    if (running.current || paused) return;
    running.current = true;
    setBusy(true);
    setError(null);
    controller.current = new AbortController();
    const abort = controller.current;
    const startTick = Date.now();
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - startTick) / 1000)), 500);

    try {
      const title = data.subject || data.title;
      while (!abort.signal.aborted && mounted.current) {
        const draft = draftRef.current;
        const part = draft.parts.find(p => !p.completed);
        if (!part) { await save(draft); break; }
        if (!draft.approved && draft.parts.some(p => p.kind === 'plan' && p.completed)) break;

        setElapsed(0);
        setStream(part.kind === 'body' || part.kind === 'references' ? part.content : '');
        let content = part.content;
        const start = Date.now();

        if (part.kind === 'analysis') {
          setStatus('Analyse du sujet en cours');
          await wait(PHASE_SECONDS.analysis * 1000, abort.signal);
          content = `Sujet : ${title}. Type : ${data.modelId}. Langue : ${data.language}.`;
        } else if (part.kind === 'research') {
          setStatus('Interrogation du catalogue Crossref…');
          const found = await searchGenerationSources(title, abort.signal);
          const updated = { ...draftRef.current, sources: found };
          persist(updated);
          setStatus(found.length ? 'Notices bibliographiques reçues' : 'Recherche terminée.');
          await wait(Math.max(0, PHASE_SECONDS.research * 1000 - (Date.now() - start)), abort.signal);
          content = JSON.stringify(found);
        } else {
          const sourceContext = draft.sources.map(s => `${s.authors} (${s.year}). ${s.title}. ${s.publisher}. ${s.url}`).join('\n');
          const attachments: Attachment[] = data.attachments.filter(f => ['text', 'pdf', 'image'].includes(f.type)).slice(0, 3).map(f => ({
            name: f.name, content: f.content, type: f.type === 'pdf' ? 'pdf' : f.type === 'image' ? 'image' : 'text',
            mediaType: f.type === 'pdf' ? 'application/pdf' : f.type === 'image' ? ((f as { mediaType?: string }).mediaType ?? 'image/png') : 'text/plain',
          }));
          const base = `Sujet : ${title}. Type : ${data.modelId}. Langue : ${data.language}.\nInstructions : ${data.instructions.slice(0, 6500)}\nNorme : ${data.citationStyle ?? 'APA'}. Ton : ${data.tone ?? 'Académique'}.\n${sourceContext.slice(0, 4000)}`;

          const generate = (prompt: string, prefix = '', phase: 'plan' | 'generation' = 'generation') =>
            streamGeneration(prompt, attachments, abort.signal, text => {
              if (!mounted.current) return;
              const currentText = prefix + text;
              setStream(part.kind === 'plan' || part.kind === 'final' ? '' : currentText);
              if (part.kind === 'body' || part.kind === 'references') {
                persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content: currentText } : p) });
              }
            }, phase);

          if (part.kind === 'plan') {
            setStatus('Élaboration du plan par l’assistant…');
            content = data.existingPlan?.trim()
              ? await generate(`${base}\nConserve exactement ce plan fourni. Corrige les fautes d'orthographe.\n${data.existingPlan}`, '', 'plan')
              : await generate(`${base}\n${getDocumentStructurePrompt(data.modelId, title)}`, '', 'plan');
            content = planTitles(content).join('\n');
            await wait(Math.max(0, PHASE_SECONDS.plan * 1000 - (Date.now() - start)), abort.signal);
          } else if (part.kind === 'references') {
            setStatus('Classement des références citées…');
            const excerpts = draft.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n');
            content = await generate(`${base}\n${bibliographyDirectives(data.citationStyle ?? 'APA', `${title} ${data.instructions.slice(0, 400)}`)}\nTexte rédigé (extraits) :\n${excerpts.slice(-12500)}`);
          } else if (part.kind === 'final') {
            setStatus('Révision du texte et finalisation…');
            content = 'Révision terminée.';
          } else {
            setStatus(`Rédaction : ${part.title}`);
            const target = data.wordCount ?? ({ court: 3000, moyen: 7000, long: 15000, tres_long: 30000, personnalise: 10000 }[data.length] || 10000);
            const bodyParts = draft.parts.filter(p => p.kind === 'body');
            const role = sectionRole(part.title);
            const chapters = bodyParts.filter(p => sectionRole(p.title) === 'body');
            const desired = sectionWordTarget(role, target, chapters.length);
            const outline = part.outline ?? part.title;
            const paragraphs = paragraphsPerHeading(desired, outlineHeadingCount(outline));
            const style = data.citationStyle ?? 'APA';
            const majors = chapters.map(p => {
              const sections = (p.outline ?? '').split('\n').filter(l => /^(section|titre|chapitre)\b/i.test(l.trim()));
              return [p.title, ...sections].join(' — ');
            });
            const groups = role === 'conclusion' ? [outline.split('\n')] : outlineGroups(outline, desired);
            const perGroup = Math.ceil((desired * 1.15) / groups.length);
            let cursor = part.cursor ?? (content ? groups.length : 0);
            const keep = (c: number) => persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, cursor: c } : p) });
            
            const writeChunk = async (instruction: string) => {
              const prefix = content ? content + '\n\n' : '';
              const already = content ? `\nDernières lignes déjà rédigées (ne les répète pas, poursuis directement) :\n${content.slice(-1800)}` : '';
              let raw = await generate(`${base}\n${instruction}${already}`, prefix);
              if (wordCount(raw) < 15) {
                await wait(1000, abort.signal);
                raw = await generate(`${base}\nPoursuis directement le développement académique :\n${instruction}`, prefix);
              }
              if (wordCount(raw) < 10) return false;
              const next = stripAccidentalBibliography(`${part.title}\n${stripDuplicateTitle(raw, part.title)}`).split('\n').slice(1).join('\n').trim();
              content = prefix + (next || raw.trim());
              return true;
            };

            for (; cursor < groups.length; cursor++) {
              const group = (groups[cursor] ?? []).join('\n');
              const first = cursor === 0;
              const last = cursor === groups.length - 1;
              const step = groups.length > 1 ? ` (étape ${cursor + 1} sur ${groups.length})` : '';
              const flow = last ? 'Termine cette partie par une brève transition.' : "Ne conclus pas : d'autres intitulés de cette partie suivront.";
              const ok = await writeChunk(`Rédige la partie « ${part.title} »${step} : au moins ${role === 'conclusion' ? desired : perGroup} mots dans cette réponse (tu peux dépasser sans restriction). Traite tous les intitulés ci-dessous, sans en sauter aucun. ${flow}\n${sectionDirectives(role, group, majors, paragraphs, style, first)}`);
              if (!ok) throw new Error('Interruption momentanée. Votre texte est conservé, cliquez sur « Reprendre ».');
              keep(cursor + 1);
            }

            const maxExtraPasses = Math.min(12, Math.ceil((desired - wordCount(content)) / 2000) + 2);
            for (let extra = 0; role === 'body' && wordCount(content) < desired && extra < maxExtraPasses; extra++) {
              const missing = Math.min(3000, desired - wordCount(content));
              const ok = await writeChunk(`Le volume minimum de la partie « ${part.title} » (${desired} mots) n'est pas encore atteint. Ajoute au moins ${missing} mots de nouveaux paragraphes d'analyse qui prolongent le dernier intitulé traité : exemples concrets, débats doctrinaux entre auteurs, données factuelles, commentaires critiques, avec citations conformes à la norme ${style}. Paragraphes bien distincts séparés par une ligne vide, aucun nouveau titre, aucune répétition, aucune conclusion anticipée du travail.`);
              if (!ok) break;
              keep(groups.length);
            }
          }
        }

        if (abort.signal.aborted || !mounted.current) break;
        const updated = { ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, completed: true } : p) };
        if (part.kind === 'plan') { updated.plan = content; setPlan(content); }
        persist(updated);
        setStream('');
        await save(updated);
        if (part.kind === 'plan') break;
      }
    } catch (issue) {
      if (!abort.signal.aborted && mounted.current) {
        const raw = issue instanceof Error ? issue.message : '';
        const isNetwork = /Failed to fetch|NetworkError|Load failed|aborted/i.test(raw);
        const friendlyMessage = isNetwork
          ? 'Connexion momentanément instable. Votre document est conservé, cliquez sur « Reprendre ».'
          : (raw || 'Interruption momentanée. Votre texte est conservé intact.');
        setError(friendlyMessage);
        setPaused(true);
      }
    } finally {
      clearInterval(interval);
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => { if (ready) void run(); }, [ready]);

  const reformulatePlan = async () => {
    if (busy) return;
    setBusy(true);
    setStatus('Reformulation du plan par l’assistant…');
    setError(null);
    try {
      const title = data.subject || data.title;
      const base = `Sujet : ${title}. Type : ${data.modelId}. Langue : ${data.language}.\nInstructions : ${data.instructions.slice(0, 5000)}`;
      const prompt = `${base}\n${getDocumentStructurePrompt(data.modelId, title)}\nPropose une nouvelle perspective structurée et originale, avec un agencement thématique enrichi.`;
      const fresh = await streamGeneration(prompt, [], new AbortController().signal, () => {}, 'plan');
      const formatted = planTitles(fresh).join('\n');
      editPlan(formatted);
      setStatus('Nouveau plan formulé.');
    } catch {
      setError('Impossible de reformuler le plan pour l’instant.');
    } finally {
      setBusy(false);
    }
  };

  const validatePlan = () => {
    const titles = planTitles(plan);
    if (!titles.length) return;
    const bodyParts = documentParts(titles, true, data.modelId);
    const updated: GenerationDraft = {
      ...draftRef.current,
      plan,
      approved: true,
      parts: [...draftRef.current.parts.filter(p => p.kind !== 'body' && p.kind !== 'references' && p.kind !== 'final'), ...bodyParts]
    };
    persist(updated);
    setPaused(false);
    setError(null);

    // Déblocage automatique : si une sauvegarde précédente tourne encore, on relance dès libération
    const trigger = () => {
      if (!running.current) {
        void run();
      } else {
        setTimeout(trigger, 150);
      }
    };
    trigger();
  };

  const pause = () => { controller.current?.abort(); setPaused(true); };
  const resume = () => { setError(null); setPaused(false); void run(); };
  const cancel = () => { controller.current?.abort(); clearActiveGeneration(); };
  const editPlan = (text: string) => { setPlan(text); draftRef.current.plan = text; rememberDraft(draftRef.current); };

  return { parts, plan, approved, sources, stream, status, error, paused, busy, elapsed, pause, resume, cancel, validatePlan, reformulatePlan, editPlan };
    }
                                                                                                
