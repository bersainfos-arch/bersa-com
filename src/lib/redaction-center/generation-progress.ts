import type { GenerationFormData } from './redaction-types';

export type StepKey = 'analysis' | 'research' | 'plan' | 'writing' | 'references' | 'annexes' | 'final';

export type GenerationPart = {
  id: string;
  title: string;
  weight: number;
  content: string;
  completed: boolean;
  outline?: string;
  revised?: boolean;
  cursor?: number;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'annexes' | 'final';
};

// Aucune attente artificielle : l'avancement suit les réponses réelles du serveur.
export const PHASE_SECONDS = { analysis: 3, research: 4, plan: 5 } as const;

export function progressScore(parts: GenerationPart[]): number {
  if (!parts.length) return 0;
  if (parts.some(p => p.kind === 'final') && parts.every(p => p.completed)) return 100;
  return Math.min(99, Math.floor(parts.reduce((s, p) => s + (p.completed ? p.weight : 0), 0)));
}

export function canOpenDocument(parts: GenerationPart[]): boolean {
  if (!parts.length) return false;
  const bodyParts = parts.filter(p => p.kind === 'body');
  const referenceParts = parts.filter(p => p.kind === 'references');
  const annexParts = parts.filter(p => p.kind === 'annexes');
  const finalPart = parts.find(p => p.kind === 'final');
  const hasBody = bodyParts.length > 0 && bodyParts.every(p => p.completed && p.content.trim().length > 0);
  const hasRefs = referenceParts.every(p => p.completed && p.content.trim().length > 0);
  const hasAnnexes = annexParts.every(p => p.completed);
  return hasBody && hasRefs && hasAnnexes && Boolean(finalPart?.completed);
}

/** Score de conformité mesurable du document, distinct de l'avancement technique. */
export function qualityScore(parts: GenerationPart[], targetWords = 0, requireMethodology = false): number {
  const body = parts.filter(p => p.kind === 'body');
  if (!body.length) return 0;
  const allBodyComplete = body.every(p => p.completed && p.content.trim().length > 0);
  const allSectionsDeveloped = body.filter(p => !/^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(p.title)).every(p => p.content.split(/\n\s*\n/).filter(x => x.trim().length > 0).length >= 2);
  const seen = new Set<string>();
  let repeated = 0;
  let substantial = 0;
  const allText = body.map(p => p.content).join('\n\n');
  for (const paragraph of allText.split(/\n\s*\n/)) {
    const key = cleanDocumentText(paragraph).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (key.length < 120) continue;
    substantial++;
    if (seen.has(key)) repeated++;
    else seen.add(key);
  }
  const duplicateFree = substantial === 0 || repeated === 0;
  const wordCount = (allText.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? []).length;
  const volumeOk = targetWords <= 0 || (wordCount >= targetWords * 0.9 && wordCount <= targetWords * 1.1);
  const introText = body.find(p => /^introduction\b/i.test(p.title))?.content ?? '';
  const methodologyOk = !requireMethodology || (/\bm[ée]thodes?\b/i.test(introText) && /\btechniques?\b/i.test(introText));
  const referencesOk = !parts.some(p => p.kind === 'references') || parts.some(p => p.kind === 'references' && p.completed && p.content.trim());
  const annexesOk = !parts.some(p => p.kind === 'annexes') || parts.filter(p => p.kind === 'annexes').every(p => p.completed);
  const finalOk = parts.some(p => p.kind === 'final' && p.completed);
  const checks = [allBodyComplete, allSectionsDeveloped, duplicateFree, volumeOk, methodologyOk, referencesOk && annexesOk && finalOk];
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
  return [
    part('analysis', 'Analyse', 10, 'analysis'),
    part('research', 'Recherche', 10, 'research'),
    part('plan', 'Plan', 10, 'plan')
  ];
}

const BIBLIO_LINE = /^(?:[IVXLCDM]+|\d+|[A-Z])?[.)\-:\s]*(bibliographie|r[ée]f[ée]rences(?:\s+bibliographiques)?|sources\s+consult[ée]es|webographie|table\s+des\s+mati[eè]res|annexes?)\b/i;

export function cleanPlanLine(line: string): string {
  let t = line.replace(/[*#_`>]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-–—•·▪●◦]+\s*/, '');
  t = t.replace(/^(?:\d+(?:\.\d+)*|[IVXLCDM]+)[.)]\s+(?=(?:introduction|conclusion|chapitre|partie|titre|premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me|discussion|d[ée]veloppement)\b)/i, '');
  t = t.replace(/^\d+\.\d+(?:\.\d+)*\.?\s+/, '');
  return t.replace(/\s*:\s*$/, '').trim();
}

export function isBibliographyLine(line: string): boolean {
  return BIBLIO_LINE.test(cleanPlanLine(line));
}

export function planTitles(text: string, documentTitle = '', modelId = ''): string[] {
  const seen = new Set<string>();
  const titles = text.split('\n')
    .map(cleanPlanLine)
    .filter(t => {
      if (t.length < 2 || t.length > 180) return false;
      if (documentTitle && normalize(t) === normalize(documentTitle)) return false;
      if (/^https?:|^(universit[ée]|facult[ée]|d[ée]partement)\b/i.test(t)) return false;
      if (/^(plan|plan d[ée]taill[ée]|proposition de plan|voici)\b/i.test(t)) return false;
      if (/\b(nous allons|ce chapitre (aborde|traite|pr[ée]sente)|dans cette section|il s'agira|cette [ée]tude|permet de|vise [àa]|consiste [àa])\b/i.test(t)) return false;
      if (t.length > 110 && /[.;]$/.test(t) && !isDocumentHeading(t)) return false;
      const key = t.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  // Tous les documents non fictionnels commencent par une introduction.
  // On conserve les intitulés existants et leur ordre ; seule l'introduction manquante est ajoutée.
  if (!/roman/i.test(modelId)) {
    const article = /article_scientifique/i.test(modelId);
    const abstractIndex = article ? titles.findIndex(t => /^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(t)) : -1;
    if (abstractIndex >= 0) {
      const abstract = titles.splice(abstractIndex, 1)[0];
      if (abstract) titles.unshift(abstract);
    }
    const introIndex = titles.findIndex(t => /^introduction\b/i.test(t));
    const introTarget = abstractIndex >= 0 ? 1 : 0;
    if (introIndex > introTarget) {
      const intro = titles.splice(introIndex, 1)[0];
      if (intro) titles.splice(introTarget, 0, intro);
    } else if (introIndex < 0) {
      titles.splice(introTarget, 0, 'INTRODUCTION GÉNÉRALE');
    }
  } else {
    const introIndex = titles.findIndex(t => /^introduction\b/i.test(t));
    if (introIndex > 0) {
      const intro = titles.splice(introIndex, 1)[0];
      if (intro) titles.unshift(intro);
    }
  }
  // Dans l'introduction des documents académiques, normalise les rubriques principales
  // en chiffres romains. Les sous-rubriques A./B. et 1./2. restent inchangées.
  if (!/roman/i.test(modelId)) {
    const introIndex = titles.findIndex(t => /^introduction\b/i.test(t));
    if (introIndex >= 0) {
      let roman = 0;
      let insideIntro = true;
      for (let i = introIndex + 1; i < titles.length && insideIntro; i++) {
        const line = titles[i] ?? '';
        if (/^(?:chapitre|premi[eè]re\s+partie|deuxi[eè]me\s+partie|troisi[eè]me\s+partie|conclusion)\b/i.test(line)) {
          insideIntro = false;
          break;
        }
        const romanLabels = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
        const existingRoman = /^(?:[IVXLCDM]+)[.)]\s+(.+)$/.exec(line);
        if (existingRoman) {
          const label = romanLabels[roman] ?? String(roman + 1);
          titles[i] = label + '. ' + existingRoman[1];
          roman++;
          continue;
        }
        // Les lettres A/B/C et les chiffres arabes restent des sous-rubriques.
        if (/^[A-HJ-UW-Z][.)]\s|^\d+[.)]\s/.test(line)) continue;
        const label = romanLabels[roman] ?? String(roman + 1);
        titles[i] = label + '. ' + line;
        roman++;
      }
    }
  }
  return titles;
}

/** Supprime uniquement les paragraphes strictement identiques répétés dans un même bloc.
 * Les paragraphes courts (titres, formules, listes) sont préservés.
 */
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

/** Élimine les paragraphes longs déjà présents dans les parties précédentes du document. */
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

/** Supprime les en-têtes artificiels générés lorsqu'un modèle poursuit une conclusion. */
export function stripConclusionContinuation(content: string): string {
  const lines = content.replace(/^\s+/, '').split('\n');
  const first = cleanPlanLine(lines[0] ?? '');
  const isContinuation = /^(?:conclusion\b.*(?:suite|approfondissement|compl[eé]ment)|suite(?:\s+de\s+la\s+conclusion)?|approfondissement(?:\s+de\s+la\s+conclusion)?|compl[eé]ment(?:\s+de\s+la\s+conclusion)?)\b/i.test(first);
  if (!isContinuation) return content.trim();
  lines.shift();
  while (lines.length && !lines[0]?.trim()) lines.shift();
  // Retire également le sous-titre qui suit immédiatement cet en-tête de continuation.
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
  // Les numéros romains constituent des parties autonomes pour les dissertations,
  // articles et travaux courts ; dans un mémoire, ils restent des rubriques internes
  // de l'introduction jusqu'au premier chapitre explicitement nommé.
  const romanTopLevel = /dissertation|article|revue_litterature|travail_pratique|expose|etude_cas|protocole_recherche|rapport_stage|autre_document|autres_docs|compte_rendu|business_plan|projet_recherche|projet_pro|rapport_activite/.test(modelId);
  const isRomanMajor = (line: string) => romanTopLevel && /^(?:[IVXLCDM]+|\d+)[.)]\s+[A-ZÉÈÀ]/.test(line) && !/^(section|paragraphe|[A-HJ-UW-Z]\.)/i.test(line);

  for (const line of lines) {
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
  if (!/roman/.test(modelId)) {
    if (!groups.some(group => /^introduction\b/i.test(group.title))) {
      groups.unshift({ title: 'INTRODUCTION GÉNÉRALE', lines: [] });
    }
    if (!groups.some(group => /^conclusion\b/i.test(group.title))) {
      groups.push({ title: 'CONCLUSION GÉNÉRALE', lines: [] });
    }
  }

  const seen = new Set<string>();
  const unique = groups.filter(g => { const key = normalize(g.title); if (seen.has(key)) return false; seen.add(key); return true; });

  return [
    ...unique.map((g, i) => part(`section_${i}`, g.title, (/roman/.test(modelId) ? 65 : 55) / unique.length, 'body', [g.title, ...g.lines].join('\n'))),
    ...(/roman/.test(modelId) ? [] : [part('references', 'BIBLIOGRAPHIE', 10, 'references')]),
    ...(includeAnnexes ? [part('annexes', 'ANNEXES', 0, 'annexes')] : []),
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
  return /^(?:(?:premi[eè]re|deuxi[eè]me|troisi[eè]me)\s+partie|partie|titre|chapitre|section|paragraphe|introduction|conclusion|discussion|développement|bibliographie|annexe|table des matières)\b/i.test(line) || /^(?:[IVXLCDM]+|[A-Z]|\d+)[.)]\s/.test(line);
}

export type DocumentBlock = { text: string; heading: boolean };

export function documentBlocks(parts: GenerationPart[], activeText = '', activeTitle = '', validatedPlan = ''): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  const append = (title: string, content: string, isBody = false) => {
    blocks.push({ text: cleanDocumentText(title), heading: true });
    let textToProcess = stripDuplicateTitle(content, title);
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

  for (const p of parts.filter(p => p.kind === 'body' && p.completed)) append(p.title, p.content, true);
  if (activeText && activeTitle) append(activeTitle, activeText, activeTitle !== 'BIBLIOGRAPHIE' && activeTitle !== 'ANNEXES');
  for (const p of parts.filter(p => p.kind === 'references' && p.completed)) append(p.title, p.content, false);
  for (const p of parts.filter(p => p.kind === 'annexes' && p.completed)) append(p.title, p.content, false);
  // La table des matières reprend le plan approuvé et clôt le document, après bibliographie et annexes.
  if (validatedPlan && (parts.some(p => p.kind === 'references' && p.completed) || parts.some(p => p.kind === 'final' && p.completed))) {
    blocks.push({ text: 'TABLE DES MATIÈRES', heading: true });
    for (const entry of planTitles(validatedPlan).filter(t => !/^table des mati[eè]res/i.test(t))) {
      blocks.push({ text: cleanDocumentText(entry), heading: true });
    }
  }
  return blocks;
}

function linkedText(text: string): string {
  return escapeDocumentText(text).replace(/https?:\/\/[^\s<]+/g, url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`).replace(/\n/g, '<br>');
}

export function compileDocument(title: string, parts: GenerationPart[], validatedPlan = '', formData?: GenerationFormData): string {
  const header = [formData?.country, formData?.institution].filter(Boolean).map(t => `<p><strong>${escapeDocumentText(t ?? '')}</strong></p>`).join('');
  const body = documentBlocks(parts, '', '', validatedPlan).map(b => b.heading
    ? `<h2 style="font-weight:700; margin:1.1em 0 .55em; page-break-after:avoid;"><strong>${linkedText(b.text)}</strong></h2>`
    : `<p style="margin:0 0 .9em; text-align:justify; text-indent:1.1cm; line-height:1.6;">${linkedText(b.text)}</p>`).join('');
  return `<div class="bersa-academic-document" style="font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.6;">${header}<h1 style="font-weight:700; text-align:center; margin:0 0 1.2em;"><strong>${escapeDocumentText(title)}</strong></h1>${body}</div>`;
}
