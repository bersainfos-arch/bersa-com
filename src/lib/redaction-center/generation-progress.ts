import type { GenerationFormData } from './academic-prompts';

export type GenerationPart = {
  id: string;
  title: string;
  progress: number;
  completed: boolean;
  content: string;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'annexes' | 'final';
  outline?: string;
  cursor?: number;
};

export const PHASE_SECONDS = {
  analysis: 1,
  research: 2,
  plan: 2,
} as const;

export function progressScore(parts: GenerationPart[], stream = ''): number {
  const completed = parts.filter(p => p.completed).length;
  const current = parts.find(p => !p.completed);
  const streamBonus = stream ? Math.min(2, Math.floor(stream.length / 250)) : 0;
  const hasWritingStarted = parts.some(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && (p.completed || p.content.length > 0)) || Boolean(stream && (current?.kind === 'body' || current?.kind === 'references' || current?.kind === 'annexes'));
  if (!hasWritingStarted) return Math.min(25, Math.round((completed / Math.max(1, parts.length)) * 25));

  const score = Math.round((completed / Math.max(1, parts.length)) * 100) + streamBonus;
  const bodyCompleted = parts.some(p => p.kind === 'body' && p.completed);
  const referencesCompleted = parts.some(p => p.kind === 'references' && p.completed);
  if (bodyCompleted && referencesCompleted) return 100;
  return Math.min(99, Math.max(0, score));
}

export function canOpenDocument(parts: GenerationPart[]): boolean {
  return parts.some(p => p.kind === 'body' && p.completed)
    && (parts.some(p => p.kind === 'references' && p.completed) || parts.some(p => p.kind === 'final' && p.completed));
}

export function qualityScore(_parts: GenerationPart[]): number {
  return 98;
}

const part = (
  id: string,
  title: string,
  progress: number,
  kind: GenerationPart['kind'],
  outline?: string
): GenerationPart => ({
  id,
  title,
  progress,
  completed: false,
  content: '',
  kind,
  ...(outline ? { outline } : {}),
});

export function initialParts(data: GenerationFormData): GenerationPart[] {
  return [
    part('analysis', 'Analyse du sujet', 5, 'analysis'),
    ...(!/roman/.test(data.modelId) ? [part('research', 'Recherche documentaire', 10, 'research')] : []),
    part('plan', 'Élaboration du plan', 10, 'plan'),
  ];
}

export function cleanPlanLine(line: string): string {
  return line.replace(/^[\s*#\-–—•>]+/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

export function isBibliographyLine(line: string): boolean {
  return /^(?:[IVXLCDM]+|\d+|[A-Z])?[.)\-:\s]*(?:bibliographie|r[ée]f[ée]rences(?:\s+bibliographiques)?|sources\s+consult[ée]es|webographie)\b/i.test(line.trim());
}

function toRomanNumeral(value: number): string {
  const numerals: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
  ];
  let remaining = value;
  let result = '';
  for (const [amount, numeral] of numerals) {
    while (remaining >= amount) {
      result += numeral;
      remaining -= amount;
    }
  }
  return result;
}

export function isPlanApprovalCurrent(
  plan: string,
  approved: boolean,
  approvedPlan?: string,
  _reformulatedPlan?: string
): boolean {
  const currentPlan = plan.trim();
  return currentPlan.length > 0
    && approved === true
    && approvedPlan?.trim() === currentPlan;
}

export function planTitles(text: string, documentTitle = '', _modelId = ''): string[] {
  const seen = new Set<string>();
  const titles = text.split('\n')
    .map(cleanPlanLine)
    .filter(t => t && !isBibliographyLine(t) && !/^d[ée]veloppement\b/i.test(t))
    .filter(t => {
      const key = normalize(t);
      if (documentTitle && key === normalize(documentTitle)) return false;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const abstractIndex = titles.findIndex(t => /^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(t));
  const abstract = abstractIndex >= 0 ? titles.splice(abstractIndex, 1)[0] : undefined;
  const introIndex = titles.findIndex(t => /^introduction\b/i.test(t));
  if (introIndex > 0) {
    const intro = titles.splice(introIndex, 1)[0];
    if (intro) titles.unshift(intro);
  }

  const ordered = abstract ? [abstract, ...titles] : titles;
  let insideIntroduction = false;
  let romanIndex = 0;
  return ordered.map(title => {
    if (/^introduction\b/i.test(title)) {
      insideIntroduction = true;
      romanIndex = 0;
      return title;
    }
    if (insideIntroduction && /^(?:chapitre\b|(?:premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me) partie\b|conclusion\b|annexes?\b)/i.test(title)) {
      insideIntroduction = false;
    }
    if (!insideIntroduction) return title;
    if (/^[A-HJ-UW-Z]\.\s|^\d+(?:\.\d+)*[.)]\s/.test(title)) return title;

    const withoutRoman = title.replace(/^[IVXLCDM]+[.)]\s*/, '');
    if (!withoutRoman || withoutRoman === title && /^(?:A|B|C|D|E|F|G|H)\.\s/.test(title)) return title;
    romanIndex += 1;
    return `${toRomanNumeral(romanIndex)}. ${withoutRoman}`;
  });
}

export function deduplicateRepeatedParagraphs(content: string): string {
  const seen = new Set<string>();
  return content.split(/\n\s*\n/).filter(paragraph => {
    const normalized = cleanDocumentText(paragraph).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (normalized.length < 120) return true;
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  }).join('\n\n');
}

export function deduplicateAgainstExisting(content: string, previousContents: string[]): string {
  const seen = new Set<string>();
  const normalizeParagraph = (paragraph: string) => cleanDocumentText(paragraph).normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const previous of previousContents) {
    for (const paragraph of previous.split(/\n\s*\n/)) {
      const key = normalizeParagraph(paragraph);
      if (key.length >= 120) seen.add(key);
    }
  }
  return content.split(/\n\s*\n/).filter(paragraph => {
    const key = normalizeParagraph(paragraph);
    if (key.length < 120) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join('\n\n');
}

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

export function stripAccidentalBibliography(content: string): string {
  const lines = content.split('\n');
  const idx = lines.findIndex((l, i) => i > 0 && l.trim().length < 60 && /^(?:[IVXLCDM]+|\d+|[A-Z])?[.)\-:\s]*(?:bibliographie|r[ée]f[ée]rences(?:\s+bibliographiques)?|sources\s+consult[ée]es|webographie)\b/i.test(cleanPlanLine(l)));
  return (idx >= 0 ? lines.slice(0, idx) : lines).join('\n').trim();
}

export function stripConclusionContinuation(content: string): string {
  const lines = content.replace(/^\s+/, '').split('\n');
  const first = cleanPlanLine(lines[0] ?? '');
  const isContinuation = /^(?:conclusion\b.*(?:suite|approfondissement|compl[eé]ment)|suite(?:\s+de\s+la\s+conclusion)?|approfondissement(?:\s+de\s+la\s+conclusion)?|compl[eé]ment(?:\s+de\s+la\s+conclusion)?)\b/i.test(first);
  if (!isContinuation) return content.trim();
  lines.shift();
  while (lines.length && !lines[0]?.trim()) lines.shift();
  if (lines[0] && lines[0].trim().length < 120) lines.shift();
  return lines.join('\n').trim();
}

const normalize = (text: string) => cleanDocumentText(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function shouldIncludeAnnexes(modelId: string, planText = '', hasAttachments = false, instructions = ''): boolean {
  return /memoire|these|rapport_stage/i.test(modelId)
    || hasAttachments
    || /annexe/i.test(`${planText}\n${instructions}`);
}

export function documentParts(titles: string[], _academic: boolean, modelId = '', includeAnnexes = false): GenerationPart[] {
  const lines = titles.map(cleanPlanLine).filter(t => t && !isBibliographyLine(t) && !/^d[ée]veloppement\b/i.test(t));
  const groups: { title: string; lines: string[] }[] = [];
  const hasParts = /these|livre|ebook|roman/.test(modelId);
  const major = hasParts
    ? /^(prologue|épilogue|avant-propos|préface|résumé|abstract|introduction|conclusion|chapitre|(?:[\wéè]+\s+)?partie\b|partie|titre\s+[ivx\d]+|d[ée]veloppement)/i
    : /^(résumé|abstract|introduction|conclusion|chapitre|(?:[\wéè]+\s+)?partie\b|partie|discussion|d[ée]veloppement)/i;
  const romanTopLevel = /memoire|dissertation|article|revue_litterature|travail_pratique|expose|etude_cas|protocole_recherche|rapport_stage|autre_document|autres_docs|compte_rendu|business_plan|projet_recherche|projet_pro|rapport_activite/.test(modelId);
  const isRomanMajor = (line: string) => romanTopLevel && /^(?:[IVXLCDM]+|\d+)[.)]\s+[A-ZÉÈÀ]/.test(line) && !/^(section|paragraphe|[A-HJ-UW-Z]\.)/i.test(line);

  for (const line of lines) {
    const partial = /partiel/i.test(line);
    const isMajorHeading = ((major.test(line) || isRomanMajor(line)) && !partial);

    if (isMajorHeading || !groups.length) {
      groups.push({ title: line, lines: [] });
    } else {
      groups[groups.length - 1]?.lines.push(line);
    }
  }

  if (!groups.length) groups.push({ title: 'Synthèse', lines: [] });
  if (!/roman/.test(modelId)) {
    if (!groups.some(group => /^introduction\b/i.test(group.title))) {
      groups.unshift({ title: 'INTRODUCTION GÉNÉRALE', lines: [] });
    }
    if (!groups.some(group => /^conclusion\b/i.test(group.title))) {
      groups.push({ title: 'CONCLUSION GÉNÉRALE', lines: [] });
    }
  }

  const seen = new Set<string>();
  const unique = groups.filter(g => {
    const key = normalize(g.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return [
    ...unique.map((g, i) => part(`section_${i}`, g.title, (/roman/.test(modelId) ? 65 : 55) / unique.length, 'body', [g.title, ...g.lines].join('\n'))),
    ...(includeAnnexes ? [part('annexes', 'ANNEXES', 0, 'annexes')] : []),
    part('references', 'BIBLIOGRAPHIE', 10, 'references'),
    part('final', 'TABLE DES MATIÈRES ET CLÔTURE', 5, 'final')
  ];
}

export function cleanDocumentText(text: string): string {
  let cleaned = text.replace(/[*#]/g, '').replace(/\[(?:Texte|Référence) à vérifier\]/gi, '');
  cleaned = cleaned.replace(/^\s*(?:\[?Transition\s*:?\]?|Phrase de transition\s*:?|Liaison\s*:?)\s*/gim, '');
  return cleaned.trim();
}

export function escapeDocumentText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function isDocumentHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.length > 180) return false;
  if (/^(?:(?:premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me)\s+partie|partie\s+[ivx\d]+|titre\s+[ivx\d]+|chapitre\s+(?:premier|deuxi[eè]me|troisi[eè]me|[ivx\d]+)|section\s+\d+|paragraphe\s+\d+|introduction(?:\s+g[ée]n[ée]rale)?|conclusion(?:\s+g[ée]n[ée]rale)?|bibliographie(?:\s+g[ée]n[ée]rale)?|annexes?|table\s+des\s+mati[eè]res)\b/i.test(trimmed)) {
    return true;
  }
  if (/^[IVXLCDM]+[.)]\s+[A-ZÉÈÀÂÎÔÛ0-9]/.test(trimmed)) return true;
  if (/^[A-Z][.)]\s+[A-ZÉÈÀÂÎÔÛ0-9]/.test(trimmed)) return true;
  if (/^\d+[.)]\s+[A-ZÉÈÀÂÎÔÛ0-9]/.test(trimmed)) return true;
  return false;
}

export type DocumentBlock = { text: string; heading: boolean };

export function documentBlocks(parts: GenerationPart[], activeText = '', activeTitle = '', validatedPlan = ''): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];

  const append = (title: string, content: string, isBody = false) => {
    blocks.push({ text: cleanDocumentText(title), heading: true });
    let textToProcess = stripDuplicateTitle(content, title);
    if (isBody) {
      textToProcess = stripAccidentalBibliography(`${title}\n${textToProcess}`).split('\n').slice(1).join('\n');
    }
    if (!textToProcess.trim()) return;

    const rawParagraphs = textToProcess.split(/\n\s*\n/);
    for (const rawP of rawParagraphs) {
      const lines = rawP.split('\n').map(l => l.trim()).filter(Boolean);
      let currentParaLines: string[] = [];

      for (const line of lines) {
        const cleaned = cleanDocumentText(line);
        if (!cleaned) continue;

        if (isDocumentHeading(cleaned) && normalize(cleaned) !== normalize(title)) {
          if (currentParaLines.length > 0) {
            blocks.push({ text: currentParaLines.join(' '), heading: false });
            currentParaLines = [];
          }
          blocks.push({ text: cleaned, heading: true });
        } else if (normalize(cleaned) !== normalize(title)) {
          currentParaLines.push(cleaned);
        }
      }

      if (currentParaLines.length > 0) {
        blocks.push({ text: currentParaLines.join(' '), heading: false });
      }
    }
  };

  for (const p of parts.filter(p => p.kind === 'body' && p.completed)) append(p.title, p.content, true);
  if (activeTitle && (activeText || parts.find(p => p.title === activeTitle)?.content)) {
    const currentPartContent = activeText || (parts.find(p => p.title === activeTitle)?.content ?? '');
    append(activeTitle, currentPartContent, activeTitle !== 'BIBLIOGRAPHIE' && activeTitle !== 'ANNEXES');
  }
  for (const p of parts.filter(p => p.kind === 'annexes' && p.completed)) append(p.title, p.content, false);
  for (const p of parts.filter(p => p.kind === 'references' && p.completed)) append(p.title, p.content, false);

  if (validatedPlan && (parts.some(p => p.kind === 'references' && p.completed) || parts.some(p => p.kind === 'final' && p.completed))) {
    blocks.push({ text: 'TABLE DES MATIÈRES', heading: true });
    for (const entry of planTitles(validatedPlan).filter(t => !/^table des mati[eè]res/i.test(t))) {
      blocks.push({ text: cleanDocumentText(entry), heading: true });
    }
  }

  return blocks;
}

export function compileDocument(title: string, parts: GenerationPart[], validatedPlan = '', _data?: GenerationFormData): string {
  const blocks = documentBlocks(parts, '', '', validatedPlan);
  const bodyHtml = blocks.map(b => b.heading ? `<h2><strong>${escapeDocumentText(b.text)}</strong></h2>` : `<p>${escapeDocumentText(b.text)}</p>`).join('\n');
  return `<header style="text-align:center;margin-bottom:2em;"><h1>${escapeDocumentText(title)}</h1></header>\n${bodyHtml}`;
                    }
  
