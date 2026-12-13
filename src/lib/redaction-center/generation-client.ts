import { createParser } from 'eventsource-parser';
import { supabase } from '@/integrations/supabase/client';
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
    throw new Error(errText || 'Le serveur de rédaction est momentanément indisponible.');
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

export async function searchGenerationSources(subject: string, signal: AbortSignal): Promise<ResearchSource[]> {
  try {
    const response = await generationRequest({ action: 'generate', text: subject, phase: 'research' }, signal);
    if (!response.ok) return [];
    return (await response.json()) as ResearchSource[];
  } catch {
    return [];
  }
}

export async function searchGoogleGenerationSources(subject: string, signal: AbortSignal): Promise<ResearchSource[]> {
  try {
    const response = await generationRequest({ action: 'generate', text: subject, phase: 'google-research' }, signal);
    if (!response.ok) return [];
    return (await response.json()) as ResearchSource[];
  } catch {
    return [];
  }
}

async function generationRequest(body: unknown, signal: AbortSignal, maxRetries = 2): Promise<Response> {
  let token: string | undefined;
  try {
    const sessionRes = await supabase.auth.getSession();
    token = sessionRes.data?.session?.access_token;
  } catch {}

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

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
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }

  throw new Error('Connexion momentanément indisponible. Cliquez sur « Reprendre » pour poursuivre.');
    }
