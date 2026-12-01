import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Attachment } from '@/lib/attachments';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';
import { compileDocument, documentParts, initialParts, planTitles, PHASE_SECONDS, type GenerationPart } from '@/lib/redaction-center/generation-progress';
import { getDocumentStructurePrompt } from '@/lib/redaction-center/academic-prompts';
import { searchGenerationSources, streamGeneration, type ResearchSource } from '@/lib/redaction-center/generation-client';
import { rememberGeneration, clearActiveGeneration } from '@/lib/redaction-center/generation-session';

interface Draft { parts: GenerationPart[]; approved: boolean; plan: string; documentId: string; sources: ResearchSource[] }
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(new DOMException('Arrêt', 'AbortError')); return; }
  const abort = () => { clearTimeout(timer); reject(new DOMException('Arrêt', 'AbortError')); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
  signal.addEventListener('abort', abort, { once: true });
});
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

const getDeviceSessionId = () => {
  try {
    let id = localStorage.getItem('bersa_guest_device_id');
    if (!id) {
      id = 'local_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('bersa_guest_device_id', id);
    }
    return id;
  } catch {
    return 'local_active';
  }
};

export function useProgressiveGeneration(data: GenerationFormData) {
  const title = data.subject || data.title;
  const [parts, setParts] = useState<GenerationPart[]>([]);
  const [plan, setPlan] = useState('');
  const [approved, setApproved] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [stream, setStream] = useState('');
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const draftRef = useRef<Draft>({ parts: [], approved: false, plan: '', documentId: '', sources: [] });
  const key = useRef('');
  const uid = useRef('');
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const mounted = useRef(false);

  const persist = (draft: Draft) => {
    draftRef.current = draft;
    try { localStorage.setItem(key.current, JSON.stringify(draft)); }
    catch { setError('Stockage de cet appareil plein : gardez cette page ouverte pour conserver le texte.'); }
    if (mounted.current) { setParts([...draft.parts]); setApproved(draft.approved); setSources(draft.sources); }
  };

  useEffect(() => {
    mounted.current = true;
    void (async () => {
      let activeUserId = getDeviceSessionId();
      try {
        const { data: auth } = await supabase.auth.getSession();
        if (auth?.session?.user?.id) {
          activeUserId = auth.session.user.id;
        }
      } catch {}

      if (!mounted.current) return;
      uid.current = activeUserId;
      key.current = `bersa_generation_v5_${uid.current}_${data.modelId}_${encodeURIComponent(title)}`;
      let draft: Draft = { parts: initialParts(data), approved: false, plan: data.existingPlan?.trim() ?? '', documentId: crypto.randomUUID(), sources: [] };
      try {
        const saved = JSON.parse(localStorage.getItem(key.current) ?? 'null') as Draft | null;
        if (saved?.parts?.length && saved.documentId) draft = { ...saved, sources: saved.sources ?? [] };
        rememberGeneration(uid.current, data);
      } catch { setError('La sauvegarde sur cet appareil est indisponible.'); }
      persist(draft); setPlan(draft.plan); setReady(true);
    })().catch(() => setError('Interruption momentanée. Votre document est conservé sur cet appareil.'));
    return () => { mounted.current = false; controller.current?.abort(); };
  }, [data, title]);

  const save = async (draft: Draft) => {
    if (!uid.current || uid.current.startsWith('local_')) return;
    try {
      const result = await supabase.from('user_docs').upsert({ id: draft.documentId, user_id: uid.current, title: title.slice(0, 200), category: data.category,
        content: compileDocument(title, draft.parts, draft.plan, data), word_count: wordCount(draft.parts.filter(p => p.kind === 'body').map(p => p.content).join(' ')) });
      if (result.error) setStatus('Sauvegarde sur cet appareil ; synchronisation à reprendre.');
    } catch {}
  };

  const run = async () => {
    if (running.current || !mounted.current) return;
    running.current = true; setBusy(true); setPaused(false); setError('');
    const abort = new AbortController(); controller.current = abort;
    const interval = setInterval(() => setElapsed(v => v + 1), 1000);
    try {
      while (!abort.signal.aborted && mounted.current) {
        const draft = draftRef.current;
        const part = draft.parts.find(p => !p.completed);
        if (!part) { await save(draft); break; }
        if (!draft.approved && draft.parts.some(p => p.kind === 'plan' && p.completed)) break;
        setElapsed(0); setStream(part.kind === 'body' || part.kind === 'references' ? part.content : '');
        let content = part.content;
        const start = Date.now();
        if (part.kind === 'analysis') {
          setStatus('Analyse du sujet en cours');
          await wait(PHASE_SECONDS.analysis * 1000, abort.signal);
          content = `Sujet : ${title}. Type : ${data.modelId}. Langue : ${data.language}. Consignes et pièces jointes prises en compte.`;
        } else if (part.kind === 'research') {
          setStatus('Interrogation du catalogue Crossref…');
          const found = await searchGenerationSources(title, abort.signal);
          const updated = { ...draftRef.current, sources: found }; persist(updated);
          setStatus(found.length ? 'Notices bibliographiques reçues de Crossref' : 'Aucune notice pertinente reçue ; aucune référence ne sera inventée.');
          await wait(Math.max(0, PHASE_SECONDS.research * 1000 - (Date.now() - start)), abort.signal);
          content = JSON.stringify(found);
        } else {
          const sourceContext = draft.sources.map(s => `${s.authors} (${s.year}). ${s.title}. ${s.publisher}. ${s.url}`).join('\n');
          const attachments: Attachment[] = data.attachments.filter(f => ['text', 'pdf', 'image'].includes(f.type)).slice(0, 3).map(f => ({
            name: f.name, content: f.content, type: f.type === 'pdf' ? 'pdf' : f.type === 'image' ? 'image' : 'text',
            mediaType: f.type === 'pdf' ? 'application/pdf' : f.type === 'image' ? ((f as { mediaType?: string }).mediaType ?? 'image/png') : 'text/plain',
          }));
          const base = `Sujet : ${title}. Type : ${data.modelId}. Langue : ${data.language}.\nInstructions : ${data.instructions.slice(0, 6500)}\nNorme : ${data.citationStyle ?? 'Respecter les instructions'}. Ton : ${data.tone ?? 'Adapté au document'}.\nSources : notices Crossref réelles, pas preuve de lecture intégrale. N'utiliser que les sources pertinentes ; n'invente ni citations ni résultats.\n${sourceContext.slice(0, 4000)}`;
          const generate = (prompt: string, prefix = '') => streamGeneration(prompt, attachments, abort.signal, text => {
            if (!mounted.current) return;
            const currentText = prefix + text; setStream(part.kind === 'plan' || part.kind === 'final' ? '' : currentText);
            if (part.kind === 'body' || part.kind === 'references') persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content: currentText } : p) });
          });
          if (part.kind === 'plan') {
            setStatus('Préparation des intitulés du plan…');
            content = data.existingPlan?.trim() ? await generate(`${base}\nCorrige seulement les fautes du plan ci-dessous. Ne change aucun titre, ordre, numéro ou structure. Ne développe rien. Retourne seulement le plan.\n${data.existingPlan}`)
              : await generate(`${base}\n${getDocumentStructurePrompt(data.modelId, title)}`);
            content = planTitles(content).join('\n');
            await wait(Math.max(0, PHASE_SECONDS.plan * 1000 - (Date.now() - start)), abort.signal);
          } else if (part.kind === 'references') {
            setStatus('Classement des références citées…');
            const excerpts = draft.parts.filter(p => p.kind === 'body').map(p => p.content).join('\n');
            content = await generate(`${base}\nProduis seulement les entrées bibliographiques réellement citées dans le texte suivant, selon la norme demandée. Pas de titre BIBLIOGRAPHIE, pas de table des matières, pas de doublons. Si aucune référence n'est citée, écris « Aucune référence citée. ».\n${excerpts.slice(-12500)}`);
          } else if (part.kind === 'final') {
            setStatus('Révision du texte et finalisation…');
            for (const section of draftRef.current.parts.filter(p => (p.kind === 'body' || p.kind === 'references') && !p.revised)) {
              const chunks = section.content.match(/[\s\S]{1,7000}(?:\s|$)/g) ?? [section.content];
              const revised: string[] = [];
              for (const chunk of chunks) revised.push(await generate(`${base}\nCorrige uniquement orthographe, grammaire et ponctuation de cet extrait. Conserve absolument tous les paragraphes, titres, faits et références. Ni résumé, ni ajout, ni commentaire.\n${chunk}`));
              persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === section.id ? { ...p, content: revised.join('\n\n'), revised: true } : p) });
            }
            content = 'Révision terminée.';
          } else {
            setStatus(`Rédaction : ${part.title}`);
            const target = data.wordCount ?? ({ court: 6000, moyen: 10000, long: 20000, tres_long: 30000, personnalise: 10000 }[data.length]);
            const bodyCount = Math.max(1, draft.parts.filter(p => p.kind === 'body').length);
            const desired = Math.ceil(target / bodyCount);
            while (wordCount(content) < desired) {
              const remaining = desired - wordCount(content);
              const amount = Math.min(1200, remaining);
              const prompt = `${base}\nRédige seulement « ${part.title} ». Plan de cette section :\n${part.outline ?? part.title}\nPlan complet validé :\n${draft.plan.slice(0, 3500)}\nVise ${amount} mots pour cet extrait, sur ${desired} mots pour la section. Plusieurs paragraphes enrichis et argumentés, adaptés au type. Aucun titre racine répété, aucune bibliographie, aucune table des matières. Ne rédige pas les sections voisines.\n${content ? `Continue exactement après cet extrait, sans répétition ni nouvelle introduction :\n${content.slice(-2200)}` : 'Commence la section et suis ses sous-titres, avec un chapeau adapté.'}`;
              const prefix = content ? content + '\n\n' : '';
              const next = await generate(prompt, prefix);
              if (wordCount(next) < 20) throw new Error('Réponse trop courte. Votre texte est conservé ; reprenez pour continuer.');
              content = prefix + next;
              persist({ ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content } : p) });
              if (remaining <= 100) break;
            }
          }
        }
        if (abort.signal.aborted || !mounted.current) break;
        const updated = { ...draftRef.current, parts: draftRef.current.parts.map(p => p.id === part.id ? { ...p, content, completed: true } : p) };
        if (part.kind === 'plan') { updated.plan = content; setPlan(content); }
        persist(updated); setStream(''); await save(updated);
        if (part.kind === 'plan') break;
      }
    } catch (issue) {
      if (!abort.signal.aborted && mounted.current) { setError(issue instanceof Error ? issue.message : 'Interruption momentanée. Votre texte est conservé.'); setPaused(true); }
    } finally { clearInterval(interval); running.current = false; if (mounted.current) setBusy(false); }
  };

  useEffect(() => { if (ready) void run(); }, [ready]);

  const validatePlan = () => {
    if (running.current || !planTitles(plan).length) return;
    const updated = { ...draftRef.current, approved: true, plan, parts: [...draftRef.current.parts.filter(p => ['analysis', 'research', 'plan'].includes(p.kind)), ...documentParts(planTitles(plan), true, data.modelId)] };
    persist(updated); void run();
  };

  const editPlan = (text: string) => { setPlan(text); persist({ ...draftRef.current, plan: text }); };
  const pause = () => { controller.current?.abort(); setPaused(true); };
  const cancel = () => { pause(); clearActiveGeneration(); try { localStorage.removeItem(key.current); } catch {} };

  return { parts, plan, approved, busy, paused, error, status, elapsed, stream, sources, validatePlan, editPlan, pause, resume: run, cancel };
}
  
