import type { GenerationFormData } from './redaction-types';

export type StepKey = 'analysis' | 'research' | 'plan' | 'writing' | 'references' | 'final';

export type GenerationPart = {
  id: string; title: string; weight: number; content: string; completed: boolean;
  outline?: string; revised?: boolean;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'final';
};

export const PHASE_SECONDS = { analysis: 4, research: 7, plan: 5 } as const;

export const academicIds = [
  'memoire_fin_etudes', 'these_doctorat', 'article_scientifique', 'ebook_livre',
  'roman_fiction', 'revue_litterature', 'protocole_recherche', 'rapport_stage',
  'etude_cas', 'dissertation_acad', 'travail_pratique', 'expose_academique', 'autres_documents'
];

export function isAcademicDocument(id: string) { return academicIds.includes(id) || /memoire|these/.test(id); }

export function progressScore(parts: GenerationPart[]): number {
  if (!parts.length) return 0;
  if (parts.some(p => p.kind === 'final') && parts.every(p => p.completed)) return 100;
  return Math.min(99, Math.floor(parts.reduce((s, p) => s + (p.completed ? p.weight : 0), 0)));
}

export function qualityScore(parts: GenerationPart[]): number {
  const body = parts.filter(p => p.kind === 'body');
  const checks = [
    parts.some(p => p.kind === 'analysis' && p.completed),
    parts.some(p => p.kind === 'research' && p.completed),
    parts.some(p => p.kind === 'plan' && p.completed),
    body.length > 0 && body.every(p => p.completed),
    parts.some(p => p.kind === 'references' && p.completed),
    parts.some(p => p.kind === 'final' && p.completed)
  ];
  return Math.round(checks.filter(Boolean).length / checks.length * 100);
}

export function getCurrentStep(parts: GenerationPart[]): StepKey {
  const part = parts.find(p => !p.completed);
  return !part ? (parts.some(p => p.kind === 'final') ? 'final' : 'plan') : part.kind === 'body' ? 'writing' : part.kind;
}

function part(id: string, title: string, weight: number, kind: GenerationPart['kind'], outline = ''): GenerationPart {
  return { id, title, weight, kind, content: '', completed: false, outline };
}

export function initialParts(_data: GenerationFormData): GenerationPart[] {
  return [part('analysis', 'Analyse', 10, 'analysis'), part('research', 'Recherche', 10, 'research'), part('plan', 'Plan', 10, 'plan')];
}

export function planTitles(text: string): string[] {
  return text.split('\n')
    .map(t => t.replace(/^\s*[#*]+\s*/, '').trim())
    .filter(t => {
      if (t.length < 2 || t.length > 160) return false;
      if (/^https?:|^(université|faculté|département)\b/i.test(t)) return false;
      if (/^table des mati[eè]res\b/i.test(t)) return false;
      if (/\b(nous allons|ce chapitre aborde|dans cette section|il s'agira de|cette étude présente)\b/i.test(t)) return false;
      return true;
    });
}

const normalize = (text: string) => cleanDocumentText(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function documentParts(titles: string[], _academic: boolean, modelId = ''): GenerationPart[] {
  // Exclure formellement la bibliographie des titres du corps pour éviter qu'elle s'écrive au début
  const lines = titles.filter(t => !/^(bibliographie|références\s*bibliographiques|références|table des mati[eè]res)\b/i.test(t));
  const groups: { title: string; lines: string[] }[] = [];
  const hasParts = /these|livre|ebook|roman/.test(modelId);
  const major = hasParts ? /^(introduction|conclusion|(?:\w+\s+)?partie|développement)\b/i : /^(introduction|conclusion|chapitre|discussion|développement)\b/i;
  
  for (const line of lines) {
    if (major.test(line) || !groups.length) groups.push({ title: line, lines: [] });
    else groups[groups.length - 1]?.lines.push(line);
  }
  if (!groups.length) groups.push({ title: 'Synthèse', lines: [] });
  
  const seen = new Set<string>();
  const unique = groups.filter(g => { const key = normalize(g.title); if (seen.has(key)) return false; seen.add(key); return true; });
  
  return [
    ...unique.map((g, i) => part(`section_${i}`, g.title, 55 / unique.length, 'body', [g.title, ...g.lines].join('\n'))),
    part('references', 'BIBLIOGRAPHIE', 10, 'references'),
    part('final', 'Finalisation', 5, 'final')
  ];
}

export function cleanDocumentText(text: string): string {
  return text.replace(/[*#]/g, '').replace(/\[(?:Texte|Référence) à vérifier\]/gi, '').trim();
}

export function escapeDocumentText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function isDocumentHeading(line: string): boolean {
  return /^(?:(?:premi[eè]re|deuxi[eè]me|troisi[eè]me)\s+partie|partie|titre|chapitre|section|paragraphe|introduction|conclusion|discussion|développement|bibliographie|table des matières)\b/i.test(line) || /^(?:[IVXLCDM]+|[A-Z]|\d+)[.)]\s/.test(line);
}

export type DocumentBlock = { text: string; heading: boolean };

export function documentBlocks(parts: GenerationPart[], activeText = '', activeTitle = '', validatedPlan = ''): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const append = (title: string, content: string, isBody = false) => {
    blocks.push({ text: cleanDocumentText(title), heading: true });
    let textToProcess = content;
    // Supprimer tout paragraphe accidentel de bibliographie au milieu d'un chapitre
    if (isBody) {
      textToProcess = textToProcess.replace(/\n\s*(?:BIBLIOGRAPHIE|RÉFÉRENCES\s*BIBLIOGRAPHIQUES)[\s\S]*$/i, '');
    }
    let first = true;
    for (const raw of textToProcess.split(/\n\s*\n|\n(?=\s*(?:[A-ZIVX]+[.)]|Chapitre|Section|Paragraphe|Partie|Titre)\s)/)) {
      const text = cleanDocumentText(raw);
      if (!text) continue;
      if (first && normalize(text.split('\n')[0] ?? '') === normalize(title)) {
        const remaining = text.split('\n').slice(1).join('\n').trim();
        if (remaining) blocks.push({ text: remaining, heading: false });
      } else if (normalize(text) !== normalize(title)) {
        blocks.push({ text, heading: !text.includes('\n') && isDocumentHeading(text) && text.length < 200 });
      }
      first = false;
    }
  };

  // 1. D'abord les chapitres du corps
  for (const p of parts.filter(p => p.kind === 'body' && p.completed)) append(p.title, p.content, true);
  
  // 2. Texte actif en cours d'écriture
  if (activeText && activeTitle) append(activeTitle, activeText, activeTitle !== 'BIBLIOGRAPHIE');

  // 3. Uniquement ensuite la bibliographie à la fin
  for (const p of parts.filter(p => p.kind === 'references' && p.completed)) append(p.title, p.content, false);

  // 4. Et enfin la table des matières tout à la fin
  if (validatedPlan && parts.some(p => p.kind === 'references' && p.completed)) {
    append('TABLE DES MATIÈRES', planTitles(validatedPlan).filter(t => !/^table des mati[eè]res/i.test(t)).join('\n\n'), false);
  }
  return blocks;
}

function linkedText(text: string): string {
  return escapeDocumentText(text).replace(/https?:\/\/[^\s<]+/g, url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`).replace(/\n/g, '<br>');
}

export function compileDocument(title: string, parts: GenerationPart[], validatedPlan = '', formData?: GenerationFormData): string {
  const header = [formData?.country, formData?.institution].filter(Boolean).map(t => `<p><strong>${escapeDocumentText(t ?? '')}</strong></p>`).join('');
  const body = documentBlocks(parts, '', '', validatedPlan).map(b => b.heading
    ? `<h2><strong>${linkedText(b.text)}</strong></h2>` : `<p>${linkedText(b.text)}</p>`).join('');
  return `<div class="bersa-academic-document" style="font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.6;">${header}<h1><strong>${escapeDocumentText(title)}</strong></h1>${body}</div>`;
}

export function canOpenDocument(parts: GenerationPart[]) { return progressScore(parts) === 100; }
          
