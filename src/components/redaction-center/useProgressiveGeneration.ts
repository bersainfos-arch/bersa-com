import { useEffect, useRef, useState } from 'react';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import type { Attachment } from '@/lib/attachments';
import { initialParts, documentParts, planTitles, stripDuplicateTitle, stripAccidentalBibliography, type GenerationPart, PHASE_SECONDS } from '@/lib/redaction-center/generation-progress';
import { streamGeneration, searchGenerationSources, type ResearchSource } from '@/lib/redaction-center/generation-client';
import { rememberDraft, readDraft, clearActiveGeneration } from '@/lib/redaction-center/generation-session';
import { getDocumentStructurePrompt, sectionRole, sectionWordTarget, sectionDirectives, bibliographyDirectives, outlineHeadingCount, paragraphsPerHeading } from '@/lib/redaction-center/academic-prompts';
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
            const target = data.wordCount ?? ({ court: 6000, moyen: 10000, long: 20000, tres_long: 30000, personnalise: 10000 }[data.length]);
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
            // Plusieurs passages jusqu'à atteindre au minimum la cible de mots (chaque passage compte dans le quota journalier).
            const maxPasses = Math.ceil(desired / 3000) + 2;
            for (let pass = 0; wordCount(content) < desired && pass < maxPasses; pass++) {
              const missing = desired - wordCount(content);
              const chunk = Math.min(4500, missing);
              const already = content ? `\nPoursuis directement après cet extrait, sans rien répéter, en reprenant au prochain intitulé ou au prochain paragraphe non encore traité :\n${content.slice(-2500)}` : '';
              const prompt = `${base}\nRédige la partie « ${part.title} » : au moins ${chunk} mots dans cette réponse (il reste au minimum ${missing} mots pour cette partie ; tu peux dépasser). Commence directement par le texte, sans réécrire le titre « ${part.title} », sans bibliographie ni liste de références ; ne conclus pas prématurément la partie si des intitulés restent à traiter.\n${sectionDirectives(role, outline, majors, paragraphs, style)}${already}`;
              const prefix = content ? content + '\n\n' : '';
              const raw = await generate(prompt, prefix);
              if (wordCount(raw) < 15) {
                if (pass === 0 && !content) throw new Error('Interruption momentanée. Reprenez pour poursuivre.');
                break;
              }
              const next = stripAccidentalBibliography(`${part.title}\n${stripDuplicateTitle(raw, part.title)}`).split('\n').slice(1).join('\n').trim();
              content = prefix + next;
              persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content } : p) });
              if (role === 'conclusion') break;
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
          ? 'Connexion temporairement instable. Votre document est conservé intact.'
          : (raw || 'Interruption momentanée. Votre texte est conservé.');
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
    } catch (e) {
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
    void run();
  };

  const pause = () => { controller.current?.abort(); setPaused(true); };
  const resume = () => { setError(null); setPaused(false); void run(); };
  const cancel = () => { controller.current?.abort(); clearActiveGeneration(); };
  const editPlan = (text: string) => { setPlan(text); draftRef.current.plan = text; rememberDraft(draftRef.current); };

  return { parts, plan, approved, sources, stream, status, error, paused, busy, elapsed, pause, resume, cancel, validatePlan, reformulatePlan, editPlan };
  }
                  
