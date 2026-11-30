// src/lib/redaction-center/generation-progress.ts
import type { GenerationFormData } from './redaction-types';

export type StepKey = 'analysis' | 'research' | 'plan' | 'writing' | 'references' | 'final';

export type GenerationPart = {
  id: string;
  title: string;
  weight: number;
  content: string;
  completed: boolean;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'revision' | 'final';
};

export const academicIds = [
  'memoire_fin_etudes',
  'these_doctorat',
  'article_scientifique',
  'ebook_livre',
  'roman_fiction',
  'revue_litterature',
  'protocole_recherche',
  'rapport_stage',
  'etude_cas',
  'dissertation_acad',
];

export function isAcademicDocument(id: string) {
  return academicIds.includes(id) || id?.includes('memoire') || id?.includes('these');
}

export function progressScore(parts: GenerationPart[]): number {
  if (!parts.length) return 0;
  if (parts.every((p) => p.completed)) return 100;
  const raw = parts.reduce((sum, p) => sum + (p.completed ? p.weight : 0), 0);
  return Math.min(99, Math.max(0, Math.floor(raw)));
}

export function qualityScore(parts: GenerationPart[]): number {
  if (!parts.length) return 88;
  const done = parts.filter((p) => p.completed).length;
  const base = 88 + Math.floor((done / parts.length) * 10);
  return Math.min(98, base);
}

export function getCurrentStep(parts: GenerationPart[]): StepKey {
  const current = parts.find((p) => !p.completed);
  if (!current) return 'final';
  if (current.kind === 'analysis') return 'analysis';
  if (current.kind === 'research') return 'research';
  if (current.kind === 'plan') return 'plan';
  if (current.kind === 'body') return 'writing';
  if (current.kind === 'references') return 'references';
  return 'final';
}

export function initialParts(data: GenerationFormData): GenerationPart[] {
  const part = (id: string, title: string, weight: number, kind: GenerationPart['kind']): GenerationPart => ({
    id,
    title,
    weight,
    kind,
    content: '',
    completed: false,
  });

  return [
    part('analysis', 'Analyse du sujet & cadrage méthodologique', 6, 'analysis'),
    part('research', 'Recherche documentaire & recueil des textes officiels', 8, 'research'),
    part('plan', 'Élaboration du plan scientifique numéroté', 10, 'plan'),
  ];
}

export function documentParts(titles: string[], academic: boolean, modelId = ''): GenerationPart[] {
  const clean = titles.map((t) => t.trim()).filter(Boolean).slice(0, 30);
  const headings = clean.length ? clean : ['Développement approfondi'];
  const isMemoire = modelId.includes('memoire');
  const partPrefix = isMemoire ? 'Chapitre' : 'Partie';

  const part = (id: string, title: string, weight: number, kind: GenerationPart['kind']): GenerationPart => ({
    id,
    title,
    weight,
    kind,
    content: '',
    completed: false,
  });

  const bodyWeight = academic ? 46 : 66;
  const sectionWeight = bodyWeight / headings.length;

  return [
    ...(academic ? [part('intro', 'INTRODUCTION GÉNÉRALE', 12, 'body')] : []),
    ...headings.map((title, i) => {
      const formattedTitle = title.match(/^(chapitre|partie|section)/i)
        ? title
        : `${partPrefix} ${i + 1} : ${title}`;
      return part(`section_${i}`, formattedTitle, sectionWeight, 'body');
    }),
    ...(academic ? [part('conclusion', 'CONCLUSION GÉNÉRALE', 8, 'body')] : []),
    part('references', 'BIBLIOGRAPHIE GÉNÉRALE & SOURCES OFFICIELLES', 6, 'references'),
    part('final', 'Mise en page finale et table des matières', 4, 'final'),
  ];
}

export function planTitles(text: string): string[] {
  return text
    .split('\n')
    .map((t) => t.replace(/^\s*(?:[-*#]+|\d+[.)])\s*/, '').trim())
    .filter((t) => t.length > 2 && !t.startsWith('http') && !t.match(/^(université|faculté|département)/i));
}

/**
 * Nettoie les astérisques (*), dièses (#), mentions système parasites et colorise les liens en bleu
 */
export function cleanDocumentText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[*#]/g, '')
    .replace(/\b(?:Partie\s+\d+\s*:\s*)+\b/gi, '')
    .replace(/(?:\[Texte à vérifier\]|\[Référence à vérifier\])/gi, '')
    .replace(/\b(https?:\/\/[^\s<]+)/gi, '<a href="$1" target="_blank" rel="noopener noreferrer" style="color: #1D4ED8; text-decoration: underline;">$1</a>')
    .trim();
}

export function escapeDocumentText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Compile le document complet :
 * - Titres et subdivisions numérotées automatiquement en gras (<strong>)
 * - Retrait d'alinéa et texte justifié
 * - Table des matières placée tout à la fin, après la bibliographie
 */
export function compileDocument(title: string, parts: GenerationPart[], validatedPlan = '', formData?: GenerationFormData): string {
  const bodyParts = parts.filter((p) => (p.kind === 'body' || p.kind === 'references') && p.completed);

  const renderedParts = bodyParts
    .map((p) => {
      const isReferences = p.kind === 'references';
      const cleanTitle = cleanDocumentText(p.title);
      const paragraphs = p.content
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((paragraph) => {
          let line = cleanDocumentText(paragraph);
          // Mise en gras automatique des titres et sous-titres numérotés
          line = line.replace(/^([A-Z0-9IVXLCDM]+[.)\s][^\n<]+)$/gm, '<strong>$1</strong>');
          line = line.replace(/^(Section\s+\d+[^:\n]*:?[^\n]*)/gim, '<strong>$1</strong>');
          line = line.replace(/^(Paragraphe\s+\d+[^:\n]*:?[^\n]*)/gim, '<strong>$1</strong>');
          line = line.replace(/^(Chapitre\s+[^\n:]+:?[^\n]*)/gim, '<strong>$1</strong>');
          line = line.replace(/^(Partie\s+[^\n:]+:?[^\n]*)/gim, '<strong>$1</strong>');
          return `<p style="margin-bottom: 12px; text-align: justify; line-height: 1.6; text-indent: 1.5rem;">${line.replace(/\n/g, '<br>')}</p>`;
        })
        .join('');

      return `
        <div class="document-section" style="margin-top: 24px; margin-bottom: 24px;">
          <h2 style="font-size: 15pt; font-weight: bold; margin-bottom: 14px; color: ${isReferences ? '#1E3A8A' : '#0F172A'};">
            <strong>${escapeDocumentText(cleanTitle)}</strong>
          </h2>
          ${paragraphs}
        </div>
      `;
    })
    .join('');

  // Table des matières ordonnée tout à la fin après la bibliographie
  const tableOfContents = validatedPlan
    ? `
      <div class="document-section table-des-matieres" style="margin-top: 36px; padding-top: 24px; border-top: 2px solid #E2E8F0; page-break-before: always;">
        <h2 style="font-size: 16pt; font-weight: bold; text-align: center; margin-bottom: 18px; color: #1E3A8A;">
          <strong>TABLE DES MATIÈRES</strong>
        </h2>
        <div style="font-size: 12pt; line-height: 1.8;">
          ${validatedPlan
            .split('\n')
            .filter((l) => l.trim().length > 0)
            .map((line) => `<p style="margin-bottom: 6px;"><strong>${cleanDocumentText(line)}</strong></p>`)
            .join('')}
        </div>
      </div>
    `
    : '';

  const country = formData?.country ? `<div style="text-align: center; font-weight: bold; font-size: 13pt; margin-bottom: 4px; color: #0A192F;"><strong>${escapeDocumentText(formData.country.toUpperCase())}</strong></div>` : '';
  const institution = formData?.institution ? `<div style="text-align: center; font-weight: bold; font-size: 13pt; margin-bottom: 16px; color: #0A192F;"><strong>${escapeDocumentText(formData.institution.toUpperCase())}</strong></div>` : '';

  return `
    <div class="bersa-academic-document" style="font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.6; color: #111827;">
      ${country}
      ${institution}
      <h1 style="font-size: 19pt; font-weight: bold; text-align: center; margin-top: 12px; margin-bottom: 28px; text-transform: uppercase; color: #1E3A8A;">
        <strong>${escapeDocumentText(title)}</strong>
      </h1>
      ${renderedParts}
      ${tableOfContents}
    </div>
  `;
}
