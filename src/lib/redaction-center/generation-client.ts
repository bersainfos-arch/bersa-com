import { createParser } from 'eventsource-parser';
import { supabase } from '@/integrations/supabase/client';
import { readAttachment, type Attachment } from '@/lib/attachments';

export async function importGenerationFile(file: File): Promise<Attachment> {
  if (/\.doc$/i.test(file.name)) {
    const text = await file.text();
    if (!/<(?:html|p|div|body)[\s>]/i.test(text)) throw new Error('Ce fichier DOC ancien doit être converti en DOCX ou PDF.');
    const { importDocumentFile } = await import('@/lib/document-import');
    const result = await importDocumentFile(file);
    const doc = new DOMParser().parseFromString(result.html, 'text/html');
    return { name: file.name, type: 'text', mediaType: 'text/plain', content: doc.body.innerText.slice(0, 50000) };
  }
  const attachment = await readAttachment(file);
  if (attachment.type === 'other') throw new Error('Choisissez un fichier PDF, DOCX ou texte.');
  return attachment;
}

export async function streamGeneration(text: string, attachments: Attachment[], signal: AbortSignal, onText: (text: string) => void) {
  const current = await supabase.auth.getSession();
  let session = current.data.session;
  if (!session) throw new Error('Connectez-vous pour rédiger votre document.');
  if ((session.expires_at ?? 0) * 1000 < Date.now() + 60000) {
    session = (await supabase.auth.refreshSession()).data.session;
  }
  if (!session) throw new Error('Connexion indisponible. Votre brouillon est conservé.');
  const send = (token: string) => fetch('/api/writer', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'generate', text: text.slice(0, 25000), attachments }),
  });
  let response = await send(session.access_token);
  if (response.status === 401) {
    const refreshed = (await supabase.auth.refreshSession()).data.session;
    if (refreshed) response = await send(refreshed.access_token);
  }
  if (!response.ok) throw new Error(await response.text());
  if (!response.body) throw new Error('Réponse vide. Réessayez.');
  let result = '', failure = '', finished = false;
  const parser = createParser({ onEvent(event) {
    const item = JSON.parse(event.data) as { type: string; text?: string; message?: string };
    if (item.type === 'delta') { result += item.text ?? ''; onText(result); }
    if (item.type === 'error') failure = item.message ?? 'Rédaction interrompue.';
    if (item.type === 'done') finished = true;
  } });
  const reader = response.body.getReader(), decoder = new TextDecoder();
  try {
    for (;;) { const chunk = await reader.read(); if (chunk.done) break; parser.feed(decoder.decode(chunk.value, { stream: true })); }
    parser.feed(decoder.decode());
  } finally { reader.releaseLock(); }
  if (failure) throw new Error(failure);
  if (!finished || !result.trim()) throw new Error('Rédaction interrompue : la partie reste à terminer.');
  return result.trim();
}