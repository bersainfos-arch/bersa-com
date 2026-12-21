import type { GenerationFormData } from './redaction-types';
import { countDocumentWords } from './academic-prompts';

export type StepKey = 'analysis' | 'research' | 'plan' | 'writing' | 'references' | 'annexes' | 'final';

/**
 * Builds a compact, deterministic continuity memory from completed sections.
 * Full section text remains in the saved session; only these anchors enter the
 * next prompt, keeping long-document context bounded without an AI dependency.
 */
export function buildSectionContinuityMemory(
  parts: Pick<GenerationPart, 'title' | 'content' | 'completed' | 'kind'>[],
  maxChars = 5200
): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return '';
  const completed = parts.filter(part =>
    part.kind === 'body' && part.completed && part.content.trim()
  );
  const blocks = completed.map(part => {
    const paragraphs = part.content
      .split(/\n\s*\n/)
      .map(value => value.replace(/\s+/g, ' ').trim())
      .filter(value => value.length >= 45 && !/^#{1,6}\s/.test(value));
    const headings = part.content.split(/\n/)
      .map(line => line.trim().replace(/^#{1,6}\s*/, ''))
      .filter(line => line.length >= 5 && line.length <= 140 && (
        /^(?:[IVXLCDM]+|\d+(?:\.\d+)*)(?:[.)]|-|:)\s+/.test(line)
        || /^(?:section|sous-section|paragraphe)\b/i.test(line)
      ))
      .slice(0, 4);
    const opening = paragraphs[0]?.slice(0, 360) ?? '';
    const closing = paragraphs.length > 1
      ? paragraphs[paragraphs.length - 1]?.slice(-360) ?? ''
      : '';
    return [
      `RUBRIQUE ACHEVÉE : ${part.title}`,
      headings.length ? `Repères traités : ${headings.join(' ; ')}` : '',
      opening ? `Acquis principaux : ${opening}` : '',
      closing && closing !== opening ? `Dernière articulation : ${closing}` : '',
    ].filter(Boolean).join('\n');
  });
  const selected: string[] = [];
  let used = 0;
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block) continue;
    const cost = block.length + 2;
    if (used + cost > maxChars) {
      if (selected.length === 0) {
        selected.push(block.slice(0, Math.max(0, maxChars - 1)) + '…');
      }
      break;
    }
    selected.push(block);
    used += cost;
  }
  return selected.reverse().join('\n\n');
}

export type GenerationPart = {
  id: string;
  title: string;
  weight: number;
  completed: boolean;
  content: string;
  kind: 'analysis' | 'research' | 'plan' | 'body' | 'references' | 'annexes' | 'final';
  outline?: string;
  cursor?: number;
  targetWords?: number;
  streamCheckpoint?: string | undefined;
};

export const PHASE_SECONDS = {
  analysis: 1,
  research: 4,
  plan: 2,
} as const;

export function progressScore(parts: GenerationPart[], activeStream = ''): number {
  if (!parts.length) return 0;
  if (parts.every(p => p.completed)) return 100;

  const completedWeight = parts.reduce((s, p) => s + (p.completed ? p.weight : 0), 0);
  const currentPart = parts.find(p => !p.completed);
  let partialWeight = 0;

  if (currentPart && activeStream.length > 0) {
    if (currentPart.kind === 'body') {
      partialWeight = Math.min(currentPart.weight * 0.8, (activeStream.length / 3000) * currentPart.weight);
    } else if (currentPart.kind === 'references' || currentPart.kind === 'annexes') {
      partialWeight = Math.min(currentPart.weight * 0.85, (activeStream.length / 2000) * currentPart.weight);
    }
  }

  const hasWriting = parts.some(p => (p.kind === 'body' || p.kind === 'references' || p.kind === 'annexes') && (p.completed || p.content.length > 0)) || Boolean(activeStream && (currentPart?.kind === 'body' || currentPart?.kind === 'references' || currentPart?.kind === 'annexes'));
  if (!hasWriting) {
    const initialCompleted = parts.filter(p => p.completed).length;
    return Math.min(25, Math.round((initialCompleted / Math.max(1, parts.length)) * 25));
  }

  return Math.min(99, Math.max(0, Math.floor(completedWeight + partialWeight)));
}

/** A bibliography must contain real entries, not merely a heading or a placeholder. */
export function bibliographyEntryCount(content: string): number {
  const lines = content.split(/\n+/).map(line => line.trim()).filter(Boolean);
  const headings = /^(?:[IVXLCDM]+[.)]?\s*)?(?:bibliographie(?:\s+g[ée]n[ée]rale)?|r[ée]f[ée]rences(?:\s+bibliographiques)?|doctrine|jurisprudence|webographie|sources\s+consult[ée]es|instruments\s+juridiques|documents\s+officiels|ouvrages(?:\s+scientifiques)?|articles\s+scientifiques|th[èe]ses(?:\s+et\s+m[ée]moires)?|rapports(?:\s+institutionnels)?)(?:\b.*)?$/i;
  const metadata = /\b(?:1[5-9]\d{2}|20\d{2}|21\d{2})\b|https?:\/\/|doi\s*:|10\.\d{4,9}\//i;
  return lines.filter(line =>
    line.length >= 20
    && !headings.test(line)
    && !/^(?:[A-E][.)]|[1-5][.)])\s*(?:instruments|jurisprudence|doctrine|documents|webographie)/i.test(line)
    && !/^(?:aucune|pas de) (?:source|r[ée]f[ée]rence)/i.test(line)
    && metadata.test(line)
  ).length;
}

export function hasUsableBibliography(content: string): boolean {
  const cleaned = content.trim();
  if (!cleaned || /\b(?:à compléter|r[ée]f[ée]rence vérifiée\.?|r[ée]f[ée]rence déjà terminée\.?|aucune source disponible|insérer les références|bibliographie à venir)\b/i.test(cleaned)) return false;
  return bibliographyEntryCount(cleaned) >= 1;
}

export function canOpenDocument(parts: GenerationPart[]): boolean {
  if (!parts.length) return false;
  const bodyParts = parts.filter(p => p.kind === 'body');
  const referenceParts = parts.filter(p => p.kind === 'references');
  const annexParts = parts.filter(p => p.kind === 'annexes');
  const finalPart = parts.find(p => p.kind === 'final');

  const hasBody = bodyParts.length > 0 && bodyParts.every(p => p.completed && p.content.trim().length > 0);
  // Une rubrique références n'est exigée que si le plan ou le type de document en prévoit une.
  const hasRefs = referenceParts.length === 0 || referenceParts.every(p => p.completed && hasUsableBibliography(p.content));
  const hasAnnexes = annexParts.length === 0 || annexParts.every(p => p.completed && p.content.trim().length > 0);
  return hasBody && hasRefs && hasAnnexes && (!finalPart || finalPart.completed);
}

export function finalizationIssues(parts: GenerationPart[], targetWords = 0): string[] {
  const issues: string[] = [];
  const body = parts.filter(p => p.kind === 'body');
  const references = parts.find(p => p.kind === 'references');
  const annexes = parts.filter(p => p.kind === 'annexes');

  if (!body.length || body.some(p => !p.completed || !p.content.trim())) {
    issues.push('Le corps du document doit être entièrement rédigé.');
  }
  if (targetWords > 0) {
    const actualWords = countDocumentWords(body.map(p => p.content).join('\n\n'));
    if (actualWords < targetWords) {
      issues.push(`Le document n'a pas encore atteint le nombre de mots demandé : ${actualWords}/${targetWords}. La rédaction doit continuer avant la finalisation.`);
    }
  }
  const conclusionIndex = body.findIndex(p => /^conclusion(?:\s+g[ée]n[ée]rale)?\b/i.test(p.title.trim()));
  if (conclusionIndex >= 0 && conclusionIndex !== body.length - 1) {
    issues.push('La conclusion doit être la dernière partie du corps du document.');
  }
  if (references && (!references.completed || !hasUsableBibliography(references.content))) {
    issues.push('La bibliographie prévue par le type de document doit être terminée et contenir au moins une référence exploitable.');
  }
  if (annexes.some(p => !p.completed || !p.content.trim())) {
    issues.push('Les annexes doivent être terminées avant la finalisation.');
  }
  return issues;
}

export function qualityScore(parts: GenerationPart[], targetWords = 0, requireMethodology = false): number {
  const body = parts.filter(p => p.kind === 'body');
  if (!body.length) return 0;
  const allBodyComplete = body.every(p => p.completed && p.content.trim().length > 0);
  const allSectionsDeveloped = body
    .filter(p => !/^(?:r[ée]sum[ée]|abstract)(?:\s|$)/i.test(p.title))
    .every(p => p.content.split(/\n\s*\n/).filter(x => x.trim().length > 0).length >= 2);
  const allText = body.map(p => p.content).join('\n\n');
  const wordCount = countDocumentWords(allText);
  const volumeOk = targetWords <= 0 || wordCount >= targetWords;
  const introText = body.find(p => /^introduction\b/i.test(p.title))?.content ?? '';
  const methodologyOk = !requireMethodology || (/\bm[ée]thodes?\b/i.test(introText) && /\btechniques?\b/i.test(introText));
  const referenceParts = parts.filter(p => p.kind === 'references');
  const referencesOk = referenceParts.length === 0 || referenceParts.every(p => p.completed && hasUsableBibliography(p.content));
  const annexesOk = !parts.some(p => p.kind === 'annexes') || parts.filter(p => p.kind === 'annexes').every(p => p.completed);
  const finalParts = parts.filter(p => p.kind === 'final');
  const finalOk = finalParts.length === 0 || finalParts.every(p => p.completed);
  const checks = [allBodyComplete, allSectionsDeveloped, volumeOk, methodologyOk, referencesOk && annexesOk && finalOk];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

export function getCurrentStep(parts: GenerationPart[]): StepKey {
  const part = parts.find(p => !p.completed);
  return !part ? (parts.some(p => p.kind === 'final') ? 'final' : 'plan') : part.kind === 'body' ? 'writing' : part.kind;
}

function part(id: string, title: string, weight: number, kind: GenerationPart['kind'], outline = ''): GenerationPart {
  return { id, title, weight, kind, content: '', completed: false, outline };
}

export function requiresDocumentResearch(modelId: string): boolean {
  return /memoire|these|dissertation|travail_pratique|art_scientifique|revue_litterature|protocole_recherche|etude_cas|projet_recherche|rapport_stage|rapport_pro|rapport_activite|business_plan|contrat_|statuts_|mise_en_demeure|proces_verbal_ag|ebook_livre/i.test(modelId);
}

export function initialParts(data: GenerationFormData): GenerationPart[] {
  const researchRequired = requiresDocumentResearch(data.modelId);
  return [
    part('analysis', 'Analyse du sujet', 5, 'analysis'),
    ...(researchRequired ? [part('research', 'Recherche documentaire', 10, 'research')] : []),
    part('plan', 'Élaboration du plan', 10, 'plan'),
  ];
}

const BIBLIO_LINE = /^(?:[IVXLCDM]+|\d+|[A-Z])?[.)\-:\s]*(?:bibliographie|r[ée]f[ée]rences(?:\s+bibliographiques)?|sources\s+consult[ée]es|webographie)\b/i;

export function cleanPlanLine(line: string): string {
  let t = line.replace(/[*#_`>]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-–—•·▪●◦]+\s*/, '');
  t = t.replace(/^(?:\d+(?:\.\d+)*|[IVXLCDM]+)[.)]\s+(?=(?:introduction|conclusion|chapitre|partie|titre|(?:(?:premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me)\s+partie)|discussion|d[ée]veloppement)\b)/i, '');
  return t.replace(/\s*:\s*$/, '').trim();
}

export function cleanPlanFormatting(text: string): string {
  return text.split('\n').map(line => line
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/^\s*[*•·▪●◦]+\s*/, '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  ).join('\n').trim();
}

export function requiresBibliography(modelId: string): boolean {
  return /art_scientifique|memoire|these|dissertation|revue_litterature|protocole_recherche|etude_cas|projet_recherche|business_plan/i.test(modelId);
}

export function planIncludesAnnexes(planText: string): boolean {
  return /^(?:(?:[IVXLCDM]+|\d+)[.)]\s*)?annexes?\b/im.test(cleanPlanFormatting(planText));
}

export function planIncludesTableOfContents(planText: string): boolean {
  return /^(?:(?:[IVXLCDM]+|\d+)[.)]\s*)?table des mati[eè]res\b/im.test(cleanPlanFormatting(planText));
}

export function ensurePlanEndMatter(text: string, modelId = ''): string {
  const cleaned = cleanPlanFormatting(text);
  const includeAnnexes = planIncludesAnnexes(cleaned);
  const includeContents = planIncludesTableOfContents(cleaned);
  const lines = cleaned.split('\n').map(cleanPlanLine).filter(Boolean)
    .filter(line => !/^(?:(?:[IVXLCDM]+|\d+)[.)]\s*)?(?:bibliographie|r[ée]f[ée]rences(?: bibliographiques)?|annexes?|table des mati[eè]res)$/i.test(line));
  const result = [...lines];
  if (requiresBibliography(modelId)) result.push('BIBLIOGRAPHIE');
  if (includeAnnexes) result.push('ANNEXES');
  if (includeContents) result.push('TABLE DES MATIÈRES');
  return result.join('\n');
}

export function isBibliographyLine(line: string): boolean {
  return BIBLIO_LINE.test(cleanPlanLine(line));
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
  return currentPlan.length > 0 && approved === true && approvedPlan?.trim() === currentPlan;
    }
    export function planTitles(text: string, documentTitle = '', _modelId = ''): string[] {
  const seen = new Set<string>();
  const titles = text.split('\n')
    .map(cleanPlanLine)
    .filter(title => title && !isBibliographyLine(title) && !/^(?:annexes?|table des mati[eè]res)\b/i.test(title) && !/^d[ée]veloppement\b/i.test(title))
    .filter(title => {
      const key = normalize(title);
      if (documentTitle && key === normalize(documentTitle)) return false;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  // Conserver l'ordre donné par le plan : le résumé et l'introduction ne
  // sont plus déplacés automatiquement. La numérotation académique existante
  // reste appliquée aux rubriques non numérotées de l'introduction.
  let insideIntroduction = false;
  let romanIndex = 0;
  return titles.map(title => {
    if (/^introduction\b/i.test(title)) {
      insideIntroduction = true;
      romanIndex = 0;
      return title;
    }
    if (insideIntroduction && /^(?:VIII[.)]\s*Organisation du travail\b|r[ée]sum[ée]\b|abstract\b|chapitre\b|(?:premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me) partie\b|conclusion\b|annexes?\b)/i.test(title)) {
      insideIntroduction = false;
    }
    if (!insideIntroduction) return title;
    if (/^[A-HJ-UW-Z]\.\s|^\d+(?:\.\d+)*[.)]\s/.test(title)) return title;

    const withoutRoman = title.replace(/^[IVXLCDM]+[.)]\s*/, '');
    if (!withoutRoman || (withoutRoman === title && /^(?:A|B|C|D|E|F|G|H)\.\s/.test(title))) return title;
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
    return key === target || (Boolean(role) && key.startsWith(role ?? '') && line.trim().length < 60);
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

export function shouldIncludeAnnexes(_modelId: string, planText = '', hasAttachments = false, instructions = ''): boolean {
  return hasAttachments || /annexe/i.test(`${planText}\n${instructions}`);
}

export function documentParts(titles: string[], _academic: boolean, modelId = '', includeAnnexes = false, includeTableOfContents = false): GenerationPart[] {
  const lines = titles.map(cleanPlanLine).filter(t => t && !isBibliographyLine(t) && !/^(?:annexes?|table des mati[eè]res)\b/i.test(t) && !/^d[ée]veloppement\b/i.test(t));
  const groups: { title: string; lines: string[] }[] = [];
  const hasParts = /these|livre|ebook|roman/.test(modelId);
  const major = hasParts
    ? /^(prologue|épilogue|avant-propos|préface|résumé|abstract|introduction|conclusion|chapitre|(?:[\wéè]+\s+)?partie\b|partie|titre\s+[ivx\d]+|d[ée]veloppement)/i
    : /^(résumé|abstract|introduction|conclusion|chapitre|(?:[\wéè]+\s+)?partie\b|partie|discussion|d[ée]veloppement)/i;
  const romanTopLevel = /memoire|these|dissertation|article|revue_litterature|travail_pratique|expose|etude_cas|protocole_recherche|rapport_stage|autre_document|autres_docs|compte_rendu|business_plan|projet_recherche|projet_pro|rapport_activite/.test(modelId);
  const isRomanMajor = (line: string) => romanTopLevel && /^[IVXLCDM]+[.)]\s+[A-ZÉÈÀ]/.test(line) && !/^(section|paragraphe|[A-HJ-UW-Z]\.)/i.test(line);

  let conclusionSeen = false;
  let insideIntroduction = false;
  for (const line of lines) {
    if (conclusionSeen) continue;
    if (/^introduction\b/i.test(line)) insideIntroduction = /memoire|these/.test(modelId);
    if (/^conclusion(?:\s+g[ée]n[ée]rale)?\s*$/i.test(line)) { conclusionSeen = true; insideIntroduction = false; }
    const partial = /partiel/i.test(line);
    const role = partial ? undefined : /^(introduction|conclusion)\b/i.exec(line)?.[1]?.toLowerCase();
    const isGenericRoleTitle = (title: string) => role === 'introduction'
      ? /^introduction(?:\s+g[ée]n[ée]rale)?$/i.test(title.trim())
      : role === 'conclusion'
        ? /^conclusion(?:\s+g[ée]n[ée]rale)?$/i.test(title.trim())
        : false;
    const existing = groups.find(g =>
      normalize(g.title) === normalize(line)
      || (Boolean(role) && isGenericRoleTitle(g.title) && isGenericRoleTitle(line))
    );
    if (existing) continue;
    const isIntroOrganization = /^VIII[.)]\s*Organisation du travail$/i.test(line);
    const isNewRomanSection = isRomanMajor(line) && !insideIntroduction;
    if (((major.test(line) || isNewRomanSection) && !partial) || !groups.length) {
      groups.push({ title: line, lines: [] });
    } else {
      groups[groups.length - 1]?.lines.push(line);
    }
    // Dans un plan de mémoire/thèse, la rubrique VIII clôt l'introduction.
    // Les rubriques romaines suivantes appartiennent alors au corps du travail.
    if (isIntroOrganization) insideIntroduction = false;
  }

  if (!groups.length) groups.push({ title: 'Synthèse', lines: [] });
  const requiresOpeningAndClosing = /memoire|these|dissertation|travail_pratique|art_scientifique|revue_litterature|protocole_recherche|etude_cas|projet_recherche|rapport_stage|rapport_pro|rapport_activite|expose_acad/i.test(modelId);
  if (requiresOpeningAndClosing) {
    if (!groups.some(group => /^introduction\\b/i.test(group.title))) {
      groups.unshift({ title: 'INTRODUCTION GÉNÉRALE', lines: [] });
    }
    if (!groups.some(group => /^conclusion\\b/i.test(group.title))) {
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
    ...(requiresBibliography(modelId) ? [part('references', 'BIBLIOGRAPHIE', 10, 'references')] : []),
    ...(includeAnnexes ? [part('annexes', 'ANNEXES', 5, 'annexes')] : []),
    ...(includeTableOfContents ? [part('final', 'TABLE DES MATIÈRES', 5, 'final')] : [])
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

  // Les rubriques interrompues restent visibles après une reprise : leur dernier
  // checkpoint est du contenu réel, même si completed vaut encore false.
  const activeBodyPart = activeText ? parts.find(p => p.kind === 'body' && !p.completed && p.title === activeTitle) : undefined;
  for (const p of parts.filter(p => p.kind === 'body' && (p.completed || p.content.trim() || p === activeBodyPart))) {
    if (activeText && p === activeBodyPart) {
      // Le flux est cumulatif. N'ajouter que sa partie postérieure au dernier
      // checkpoint pour ne ni masquer le texte sauvegardé ni le dupliquer.
      const tail = p.streamCheckpoint && activeText.startsWith(p.streamCheckpoint)
        ? activeText.slice(p.streamCheckpoint.length)
        : activeText;
      append(p.title, [p.content, tail].filter(Boolean).join('\n\n'), true);
    } else {
      append(p.title, p.content, true);
    }
  }
  if (activeText && activeTitle && activeTitle !== 'BIBLIOGRAPHIE' && activeTitle !== 'ANNEXES' && !activeBodyPart) {
    append(activeTitle, activeText, true);
  }
  const activeReference = activeText ? parts.find(p => p.kind === 'references' && !p.completed && p.title === activeTitle) : undefined;
  for (const p of parts.filter(p => p.kind === 'references' && (p.completed || p.content.trim() || p === activeReference))) {
    if (activeText && p === activeReference) {
      const tail = p.streamCheckpoint && activeText.startsWith(p.streamCheckpoint) ? activeText.slice(p.streamCheckpoint.length) : activeText;
      append(p.title, [p.content, tail].filter(Boolean).join('\n\n'), false);
    } else append(p.title, p.content, false);
  }
  if (activeText && activeTitle === 'BIBLIOGRAPHIE' && !activeReference) append(activeTitle, activeText, false);
  const activeAnnex = activeText ? parts.find(p => p.kind === 'annexes' && !p.completed && p.title === activeTitle) : undefined;
  for (const p of parts.filter(p => p.kind === 'annexes' && (p.completed || p.content.trim() || p === activeAnnex))) {
    if (activeText && p === activeAnnex) {
      const tail = p.streamCheckpoint && activeText.startsWith(p.streamCheckpoint) ? activeText.slice(p.streamCheckpoint.length) : activeText;
      append(p.title, [p.content, tail].filter(Boolean).join('\n\n'), false);
    } else append(p.title, p.content, false);
  }
  if (activeText && activeTitle === 'ANNEXES' && !activeAnnex) append(activeTitle, activeText, false);

  if (validatedPlan && parts.some(p => p.kind === 'final' && p.completed)) {
    blocks.push({ text: 'TABLE DES MATIÈRES', heading: true });
    for (const entry of planTitles(validatedPlan).filter(t => !/^(?:table des mati[eè]res|bibliographie|annexes?)\b/i.test(t))) {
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
      
