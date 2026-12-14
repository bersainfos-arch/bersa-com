import { createParser } from 'eventsource-parser';
import { readAttachment, type Attachment } from '@/lib/attachments';

export interface ResearchSource {
  title: string;
  authors: string;
  year: string;
  publisher: string;
  url: string;
  journal?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  type?: string;
  origin?: 'crossref' | 'google' | 'google-query';
  domain?: string;
  searchEntryPointHtml?: string;
}

export async function importGenerationFile(file: File): Promise<Attachment> {
  const attachment = await readAttachment(file);
  if (attachment.type === 'other') throw new Error('Choisissez un fichier PDF, DOCX ou texte.');
  return attachment;
}

export async function streamGeneration(
  text: string,
  attachments: Attachment[],
  signal: AbortSignal,
  onText: (text: string) => void,
  phase: 'plan' | 'generation' = 'generation',
  generationId?: string
): Promise<string> {
  const response = await generationRequest(
    { action: 'generate', text: text.slice(0, 30000), attachments, phase, generationId },
    signal
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Erreur HTTP ${response.status} : ${errText || 'Le serveur de rédaction est momentanément indisponible.'}`);
  }
  if (!response.body) throw new Error('Réponse vide. Veuillez relancer.');

  let result = '';
  let failure = '';
  let finished = false;

  const parser = createParser({
    onEvent(event) {
      try {
        const item = JSON.parse(event.data) as { type: string; text?: string; message?: string };
        if (item.type === 'delta' || item.type === 'chunk') {
          result += item.text ?? '';
          onText(result);
        }
        if (item.type === 'error') failure = item.message ?? 'Rédaction interrompue.';
        if (item.type === 'done') finished = true;
      } catch {}
    },
  });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.feed(decoder.decode(value, { stream: true }));
    }
  } catch (readErr) {
    if (signal.aborted) throw readErr;
    throw new Error('Connexion interrompue en cours de rédaction. Le fragment reçu n’est pas validé ; cliquez sur Reprendre.');
  } finally {
    reader.releaseLock();
  }

  if (failure) throw new Error(failure);
  if (!finished) {
    throw new Error('Le flux de rédaction s’est terminé sans confirmation complète. Le texte partiel est conservé à l’écran ; cliquez sur Reprendre.');
  }
  if (!result.trim()) throw new Error('L’assistant a terminé sans produire de texte. Cliquez sur Reprendre.');
  return result;
}

function createResearchSignal(parent: AbortSignal, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const abortParent = () => controller.abort();
  if (parent.aborted) controller.abort();
  else parent.addEventListener('abort', abortParent, { once: true });
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      parent.removeEventListener('abort', abortParent);
    },
  };
}

export async function searchGenerationSources(subject: string, signal: AbortSignal): Promise<ResearchSource[]> {
  const bounded = createResearchSignal(signal, 10000);
  try {
    const response = await generationRequest({ action: 'generate', text: subject.slice(0, 1200), phase: 'research' }, bounded.signal);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data as ResearchSource[] : [];
  } catch {
    return [];
  } finally {
    bounded.dispose();
  }
}

export async function searchGoogleGenerationSources(subject: string, signal: AbortSignal): Promise<ResearchSource[]> {
  const bounded = createResearchSignal(signal, 15000);
  try {
    const response = await generationRequest({ action: 'generate', text: subject.slice(0, 1200), phase: 'google-research' }, bounded.signal);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data as ResearchSource[] : [];
  } catch {
    return [];
  } finally {
    bounded.dispose();
  }
}

async function generationRequest(body: unknown, signal: AbortSignal, maxRetries = 2): Promise<Response> {
  // L'endpoint Gemini /api/writer ne dépend pas de Supabase : ne pas attendre une session.
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const response = await fetch('/api/writer', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
      return response;
    } catch {
      if (signal.aborted || attempt === maxRetries) break;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }

  throw new Error('Connexion momentanément indisponible. Cliquez sur « Reprendre » pour poursuivre.');
    }
