import type { GenerationFormData } from './redaction-types';
export const ACTIVE_GENERATION_KEY = 'bersa_active_generation_session';
export function rememberGeneration(userId: string, data: GenerationFormData) {
  localStorage.setItem(ACTIVE_GENERATION_KEY, JSON.stringify({ userId, data }));
}
export function readActiveGeneration(userId: string): GenerationFormData | null {
  try {
    const saved = JSON.parse(localStorage.getItem(ACTIVE_GENERATION_KEY) ?? 'null') as { userId?: string; data?: GenerationFormData } | null;
    return saved?.userId === userId && saved.data?.modelId && saved.data.subject ? saved.data : null;
  } catch { return null; }
}
export function clearActiveGeneration() { localStorage.removeItem(ACTIVE_GENERATION_KEY); localStorage.removeItem('bersa_generation_draft'); }

const DRAFT_KEY = 'bersa_generation_draft';
/** Brouillon progressif (plan, parties, sources) conservé sur l'appareil pour la reprise. */
export function rememberDraft<T>(draft: T) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* stockage plein : la sauvegarde distante reste active */ }
}
export function readDraft<T>(): T | null {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as T | null; } catch { return null; }
}
export function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignoré */ } }
