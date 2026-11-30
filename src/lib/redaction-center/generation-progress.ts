// src/lib/redaction-center/generation-progress.ts
import type { GenerationFormData } from './redaction-types';

export type GenerationPart = {
  id: string;
  title: string;
  weight: number;
  content: string;
  completed: boolean;
  kind: 'analysis' | 'plan' | 'body' | 'revision' | 'final';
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
    part('analysis', 'Analyse du sujet & Recherche de sources', 5, 'analysis'),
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

  const bodyWeight = academic ? 40 : 75;
  const sectionWeight = bodyWeight / headings.length;

  return [
    ...(academic ? [part('intro', "Introduction générale détaillée", 15, 'body')] : []),
    ...headings.map((title, i) => {
      const formattedTitle = title.match(/^(chapitre|partie|section)/i)
        ? title
        : `${partPrefix} ${i + 1} : ${title}`;
      return part(`section_${i}`, formattedTitle, sectionWeight, 'body');
    }),
    ...(academic
      ? [
          part('conclusion', 'Conclusion générale & Perspectives', 10, 'body'),
          part('references', 'Bibliographie catégorisée & Sources numérotées', 10, 'body'),
        ]
      : []),
    part('revision', 'Révision méthodologique & Cohérence', 5, 'revision'),
    part('final', 'Mise en page A4 finale', 5, 'final'),
  ];
}

export function planTitles(text: string): string[] {
  return text
    .split('\n')
    .map((t) => t.replace(/^\s*(?:[-*#]+|\d+[.)])\s*/, '').trim())
    .filter((t) => t.length > 2 && !t.startsWith('http') && !t.match(/^(université|faculté|département)/i));
}

export function escapeDocumentText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Compile le document en appliquant le gras <strong> sur tous les titres et subdivisions
 */
export function compileDocument(title: string, parts: GenerationPart[]): string {
  const bodyParts = parts.filter((p) => p.kind === 'body' && p.completed);

  const renderedParts = bodyParts
    .map((p) => {
      const escapedTitle = escapeDocumentText(p.title);
      const paragraphs = p.content
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((paragraph) => {
          let line = escapeDocumentText(paragraph.trim());
          // Mise en gras automatique des titres numériques (I., II., A., B., 1., Section, Paragraphe)
          line = line.replace(
            /^([A-Z0-9IVXLCDM]+[.)\s][^\n<]+)$/gm,
            '<strong>$1</strong>'
          );
          line = line.replace(
            /^(Section\s+\d+[^:\n]*:?[^\n]*)/gim,
            '<strong>$1</strong>'
          );
          line = line.replace(
            /^(Paragraphe\s+\d+[^:\n]*:?[^\n]*)/gim,
            '<strong>$1</strong>'
          );
          line = line.replace(
            /^(Chapitre\s+[^\n:]+:?[^\n]*)/gim,
            '<strong>$1</strong>'
          );
          line = line.replace(
            /^(Partie\s+[^\n:]+:?[^\n]*)/gim,
            '<strong>$1</strong>'
          );
          return `<p style="margin-bottom: 12px; text-align: justify; line-height: 1.6;">${line.replace(/\n/g, '<br>')}</p>`;
        })
        .join('');

      return `
        <div class="document-section" style="margin-top: 24px; margin-bottom: 24px;">
          <h2 style="font-size: 16pt; font-weight: bold; margin-bottom: 14px; color: #0F172A;">
            <strong>${escapedTitle}</strong>
          </h2>
          ${paragraphs}
        </div>
      `;
    })
    .join('');

  return `
    <div class="bersa-academic-document" style="font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.6; color: #111827;">
      <h1 style="font-size: 20pt; font-weight: bold; text-align: center; margin-bottom: 28px; text-transform: uppercase;">
        <strong>${escapeDocumentText(title)}</strong>
      </h1>
      ${renderedParts}
    </div>
  `;
}
