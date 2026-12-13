import { describe, expect, it } from 'vitest';
import { planTitles, documentParts, stripDuplicateTitle, stripAccidentalBibliography } from '@/lib/redaction-center/generation-progress';

describe('nettoyage de la génération', () => {
  it('reconnaît tous les chapitres même précédés de puces ou numéros', () => {
    const plan = '- Introduction\nI. Contexte\n1. Chapitre premier : Cadre\nSection 1. Concepts\n* Chapitre deuxième : Terrain\nSection 1. Données\n3) Chapitre troisième : Résultats\nConclusion\nVIII. Bibliographie';
    const body = documentParts(planTitles(plan), true, 'memoire_fin_etudes').filter(p => p.kind === 'body');
    expect(body.map(p => p.title)).toEqual(['Introduction', 'Chapitre premier : Cadre', 'Chapitre deuxième : Terrain', 'Chapitre troisième : Résultats', 'Conclusion']);
  });
  it('retire le titre répété au début du texte', () => {
    expect(stripDuplicateTitle('**Chapitre premier : Cadre**\nLe texte.', 'Chapitre premier : Cadre')).toBe('Le texte.');
  });
  it('coupe la bibliographie glissée dans un chapitre', () => {
    expect(stripAccidentalBibliography('Analyse.\nSuite.\nVIII. Bibliographie\nDupont (2020).')).toBe('Analyse.\nSuite.');
  });
});

import { sectionWordTarget, sectionRole, countDocumentWords } from '@/lib/redaction-center/academic-prompts';

describe('structure de la rédaction', () => {
  it("n'écrit jamais Développement ni deux introductions", () => {
    const plan = 'Introduction\nI. Contexte\nDéveloppement\nChapitre premier : Cadre\nSection 1. Concepts\nIntroduction générale\nConclusion partielle\nChapitre deuxième : Terrain\nConclusion générale';
    const body = documentParts(planTitles(plan), true, 'memoire_fin_etudes').filter(p => p.kind === 'body');
    expect(body.map(p => p.title)).toEqual(['Introduction', 'Chapitre premier : Cadre', 'Chapitre deuxième : Terrain', 'Conclusion générale']);
  });
  it("retire un titre d'introduction répété au début", () => {
    expect(stripDuplicateTitle('INTRODUCTION GÉNÉRALE\nLe texte.', 'Introduction')).toBe('Le texte.');
  });
  it('limite la conclusion générale à environ une page et demie', () => {
    expect(sectionWordTarget(sectionRole('Conclusion générale'), 30000, 5)).toBeLessThanOrEqual(600);
  });
});
