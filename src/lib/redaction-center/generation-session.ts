import type { GenerationFormData, } from './redaction-types';
import type { GenerationPart } from './generation-progress';
import type { ResearchSource } from './generation-client';

export const ACTIVE_GENERATION_PREFIX = 'bersa_active_generation_session';
export const DRAFT_PREFIX = 'bersa_generation_draft';

export function rememberGeneration(userId: string, data: GenerationFormData) {
  if (!userId) return;
  try {
    localStorage.setItem(`${ACTIVE_GENERATION_PREFIX}_${userId}`, JSON.stringify({ userId, data }));
  } catch {}
}

export function readActiveGeneration(userId: string): GenerationFormData | null {
  if (!userId) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(`${ACTIVE_GENERATION_PREFIX}_${userId}`) ?? 'null') as { userId?: string; data?: GenerationFormData } | null;
    return saved?.userId === userId && saved.data?.modelId && saved.data.subject ? saved.data : null;
  } catch {
    return null;
  }
}

export function clearActiveGeneration(userId?: string) {
  if (userId) {
    const activeKey = `${ACTIVE_GENERATION_PREFIX}_${userId}`;
    const draftKey = `${DRAFT_PREFIX}_${userId}`;
    const scopedDraftPrefix = `${DRAFT_PREFIX}_${userId}_`;
    // Supprimer toutes les sessions de rédaction de cet utilisateur, y compris
    // les clés détaillées (type + sujet), sans toucher aux données d'un autre compte.
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key === activeKey || key === draftKey || key?.startsWith(scopedDraftPrefix)) {
        if (key) localStorage.removeItem(key);
      }
    }
  }
  // Nettoie uniquement les anciennes clés globales non cloisonnées.
  localStorage.removeItem(ACTIVE_GENERATION_PREFIX);
  localStorage.removeItem(DRAFT_PREFIX);
}

export function rememberDraft<T>(userId: string, draft: T) {
  if (!userId) return;
  try {
    localStorage.setItem(`${DRAFT_PREFIX}_${userId}`, JSON.stringify(draft));
  } catch {
    /* stockage plein : la sauvegarde distante reste prioritaire */
  }
}

export function readDraft<T>(userId: string): T | null {
  if (!userId) return null;
  try {
    return JSON.parse(localStorage.getItem(`${DRAFT_PREFIX}_${userId}`) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function clearDraft(userId?: string) {
  if (userId) localStorage.removeItem(`${DRAFT_PREFIX}_${userId}`);
  localStorage.removeItem(DRAFT_PREFIX);
}


// Compatibilité avec le format de session utilisé par le rédacteur progressif.
export interface SavedGenerationSession {
  modelId: string;
  subject: string;
  parts: GenerationPart[];
  plan: string;
  approvedPlan?: string | undefined;
  reformulatedPlan?: string | undefined;
  approved?: boolean;
  generationId?: string;
  sources?: ResearchSource[];
}

function sessionKey(modelId: string, subject: string, userId: string): string {
  return DRAFT_PREFIX + '_' + userId + '_' + encodeURIComponent(modelId) + '_' + encodeURIComponent(subject);
}

export function saveGenerationSession(session: SavedGenerationSession, userId: string | null): void {
  if (!userId) return;
  try { localStorage.setItem(sessionKey(session.modelId, session.subject, userId), JSON.stringify(session)); }
  catch { /* La rédaction continue même si le stockage local est indisponible. */ }
}

export function readSavedGenerationSession(modelId: string, subject: string, userId: string | null): SavedGenerationSession | null {
  if (!userId) return null;
  try { return JSON.parse(localStorage.getItem(sessionKey(modelId, subject, userId)) ?? 'null') as SavedGenerationSession | null; }
  catch { return null; }
}

export function clearSavedGenerationSession(modelId: string, subject: string, userId: string | null): void {
  if (!userId) return;
  try { localStorage.removeItem(sessionKey(modelId, subject, userId)); }
  catch { /* L'annulation ne doit pas être bloquée par le stockage. */ }
}
