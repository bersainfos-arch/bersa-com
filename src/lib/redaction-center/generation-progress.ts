import type { GenerationFormData } from './redaction-types';

export type StepKey = 'analysis' | 'research' | 'plan' | 'writing' | 'references' | 'final';

export type GenerationPart = {
  id: string; title: string; weight: number; content: string; completed: boolean;
  outline?: string; revised?: boolean; cursor?: number;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'final';
};
export const PHASE_SECONDS = { analysis: 3, research: 4, plan: 3 } as const;

export const academicIds = [
  'memoire_fin_etudes', 'these_doctorat', 'article_scientifique', 'ebook_livre',
  'roman_fiction', 'revue_litterature', 'protocole_recherche', 'rapport_stage',
  'etude_cas', 'dissertation_acad', 'travail_pratique', 'expose_academique', 'autres_documents'
];

export function isAcademicDocument(id: string) { return academicIds.includes(id) || /memoire|these/.test(id); }

export function progressScore(parts: GenerationPart[]): number {
  if (!parts.length) return 0;
  if (parts.some(p => p.kind === 'final') && parts.every(p => p.completed)) return 100;
  const bodyAndRefs = parts.filter(p => p.kind === 'body' || p.kind === 'references');
  if (bodyAndRefs.length > 0 && bodyAndRefs.every(p => p.completed)) return 100;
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

const BIBLIO_LINE = /^(?:[IVXLCDM]+|\d+|[A-Z])?[.)\-:\s]*(bibliographie|r[ée]f[ée]rences(?:\s+bibliographiques)?|sources\s+consult[ée]es|webographie|table\s+des\s+mati[eè]res|annexes?)\b/i;

/** Retire puces, tirets, numéros parasites et marques Markdown devant un titre de plan. */
export function cleanPlanLine(line: string): string {
  let t = line.replace(/[*#_`>]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-–—•·▪●◦]+\s*/, '');
  // « 1. Chapitre premier » / « 2) Partie » → mot-clé en tête
  t = t.replace(/^(?:\d+(?:\.\d+)*|[IVXLCDM]+)[.)]\s+(?=(?:introduction|conclusion|chapitre|partie|titre|premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me|discussion|d[ée]veloppement)\b)/i, '');
  // Introduction : « 1.1 Contexte » → « I. Contexte » n'est pas déductible ; on garde le texte sans numéro décimal
  t = t.replace(/^\d+\.\d+(?:\.\d+)*\.?\s+/, '');
  return t.replace(/\s*:\s*$/, '').trim();
}

export function isBibliographyLine(line: string): boolean { return BIBLIO_LINE.test(cleanPlanLine(line)); }

export function planTitles(text: string): string[] {
  const seen = new Set<string>();
  return text.split('\n')
    .map(cleanPlanLine)
    .filter(t => {
      if (t.length < 2 || t.length > 180) return false;
      if (/^https?:|^(universit[ée]|facult[ée]|d[ée]partement)\b/i.test(t)) return false;
      if (/^(plan|plan d[ée]taill[ée]|proposition de plan|voici)\b/i.test(t)) return false;
      if (/\b(nous allons|ce chapitre (aborde|traite|pr[ée]sente)|dans cette section|il s'agira|cette [ée]tude|permet de|vise [àa]|consiste [àa])\b/i.test(t)) return false;
      // Une phrase explicative longue terminée par un point n'est pas un titre
      if (t.length > 110 && /[.;]$/.test(t) && !isDocumentHeading(t)) return false;
      const key = t.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Supprime la première ligne du texte rédigé si elle répète le titre déjà affiché. */
export function stripDuplicateTitle(content: string, title: string): string {
  const lines = content.replace(/^\s+/, '').split('\n');
  const target = normalize(cleanPlanLine(title));
  const role = /^(introduction|conclusion)/.exec(target)?.[1];
  const repeats = (line: string) => {
    const key = normalize(cleanPlanLine(line));
    return key === target || (!!role && key.startsWith(role) && line.trim().length < 60);
  };
  while (lines.length && (repeats(lines[0] ?? '') || !lines[0]?.trim())) lines.shift();
  return lines.join('\n').trim();
}

/** Coupe toute bibliographie ou table des matières glissée dans le corps du texte. */
export function stripAccidentalBibliography(content: string): string {
  const lines = content.split('\n');
  const idx = lines.findIndex((l, i) => i > 0 && l.trim().length < 60 && isBibliographyLine(l));
  return (idx >= 0 ? lines.slice(0, idx) : lines).join('\n').trim();
}

const normalize = (text: string) => cleanDocumentText(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function documentParts(titles: string[], _academic: boolean, modelId = ''): GenerationPart[] {
  // Exclure formellement la bibliographie des titres du corps pour éviter qu'elle s'écrive au début
  const lines = titles.map(cleanPlanLine).filter(t => t && !isBibliographyLine(t) && !/^d[ée]veloppement\b/i.test(t));
  const groups: { title: string; lines: string[] }[] = [];
  const hasParts = /these|livre|ebook|roman/.test(modelId);
  const major = hasParts
    ? /^(introduction|conclusion|(?:[\wéè]+\s+)?partie\b|partie|titre\s+[ivx\d]+|d[ée]veloppement)/i
    : /^(introduction|conclusion|chapitre|(?:[\wéè]+\s+)?partie\b|partie|discussion|d[ée]veloppement)/i;
  const isRomanMajor = (line: string) => /^(?:[IVXLCDM]+|\d+)[.)]\s+[A-ZÉÈÀ]/.test(line) && !/^(section|paragraphe|[A-Z]\.)/i.test(line);

  for (const line of lines) {
    // Une seule introduction et une seule conclusion : les doublons fusionnent dans le premier groupe
    const partial = /partiel/i.test(line);
    const role = partial ? undefined : /^(introduction|conclusion)\b/i.exec(line)?.[1]?.toLowerCase();
    const existing = role ? groups.find(g => g.title.toLowerCase().startsWith(role)) : undefined;
    if (existing) continue;
    if (((major.test(line) || isRomanMajor(line)) && !partial) || !groups.length) {
      groups.push({ title: line, lines: [] });
    } else {
      groups[groups.length - 1]?.lines.push(line);
    }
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
    let textToProcess = stripDuplicateTitle(content, title);
    // Supprimer toute bibliographie accidentelle au milieu d'un chapitre
    if (isBody) textToProcess = stripAccidentalBibliography(`${title}\n${textToProcess}`).split('\n').slice(1).join('\n');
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

export function canOpenDocument(parts: GenerationPart[]): boolean {
  if (!parts.length) return false;
  const body = parts.filter(p => p.kind === 'body');
  const hasBody = body.length > 0 && body.every(p => p.completed);
  const hasRefs = parts.some(p => p.kind === 'references' && p.completed);
  return progressScore(parts) === 100 || (hasBody && hasRefs);
        }
      
