import type { GenerationFormData } from './redaction-types';

export type GenerationPart = { id: string; title: string; weight: number; content: string; completed: boolean; kind: 'analysis' | 'plan' | 'body' | 'revision' | 'final' };
export const academicIds = ['memoire_fin_etudes', 'these_doctorat'];
export function isAcademicDocument(id: string) { return academicIds.includes(id); }
export function progressScore(parts: GenerationPart[]) {
  if (!parts.length) return 0;
  if (parts.every(p => p.completed)) return 100;
  return Math.min(99, Math.floor(parts.reduce((n, p) => n + (p.completed ? p.weight : 0), 0) + 0.000001));
}
export function initialParts(data: GenerationFormData): GenerationPart[] {
  const part = (id: string, title: string, weight: number, kind: GenerationPart['kind']): GenerationPart => ({ id, title, weight, kind, content: '', completed: false });
  return [part('analysis', 'Analyse du sujet', 5, 'analysis'), part('plan', 'Plan', 10, 'plan')];
}
export function documentParts(titles: string[], academic: boolean): GenerationPart[] {
  const clean = titles.map(t => t.trim()).filter(Boolean).slice(0, 30);
  const headings = clean.length ? clean : ['Développement'];
  const part = (id: string, title: string, weight: number, kind: GenerationPart['kind']): GenerationPart => ({ id, title, weight, kind, content: '', completed: false });
  return [
    ...(academic ? [part('intro', 'Introduction générale', 15, 'body')] : []),
    ...headings.map((title, i) => part(`section_${i}`, title, (academic ? 40 : 75) / headings.length, 'body')),
    ...(academic ? [part('conclusion', 'Conclusion générale', 10, 'body'), part('references', 'Bibliographie', 10, 'body')] : []),
    part('revision', 'Révision', 5, 'revision'), part('final', 'Finalisation', 5, 'final'),
  ];
}
export function planTitles(text: string) {
  return text.split('\n').map(t => t.replace(/^\s*(?:[-*#]+|\d+[.)])\s*/, '').trim()).filter(Boolean);
}
export function escapeDocumentText(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function compileDocument(title: string, parts: GenerationPart[]) {
  return `<h1>${escapeDocumentText(title)}</h1>` + parts.filter(p => p.kind === 'body' && p.completed).map(p => `<h2>${escapeDocumentText(p.title)}</h2>` + p.content.split(/\n\s*\n/).filter(Boolean).map(t => `<p>${escapeDocumentText(t).replace(/\n/g, '<br>')}</p>`).join('')).join('');
}