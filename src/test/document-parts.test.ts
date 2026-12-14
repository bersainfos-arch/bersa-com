import { describe, expect, it } from 'vitest';
import { documentParts } from '@/lib/redaction-center/generation-progress';

describe('documentParts', () => {
  it('conserve les introductions et conclusions distinctes présentes dans le plan', () => {
    const titles = [
      'INTRODUCTION GÉNÉRALE',
      'I. CONTEXTE ET ÉTAT DE LA QUESTION',
      'INTRODUCTION DU CHAPITRE PREMIER',
      'A. Fondements du chapitre',
      'CHAPITRE I : CADRE JURIDIQUE',
      'A. Principes applicables',
      'CONCLUSION DU CHAPITRE I',
      'CONCLUSION GÉNÉRALE',
    ];

    const body = documentParts(titles, true, 'memoire_fin_etudes')
      .filter(part => part.kind === 'body');

    expect(body.map(part => part.title)).toEqual([
      'INTRODUCTION GÉNÉRALE',
      'INTRODUCTION DU CHAPITRE PREMIER',
      'CHAPITRE I : CADRE JURIDIQUE',
      'CONCLUSION DU CHAPITRE I',
      'CONCLUSION GÉNÉRALE',
    ]);
    expect(body[1]?.outline).toContain('A. Fondements du chapitre');
    expect(body[2]?.outline).toContain('A. Principes applicables');
  });

  it('garde les sous-titres attachés à leur rubrique et dans leur ordre', () => {
    const titles = [
      'INTRODUCTION GÉNÉRALE',
      'CHAPITRE I : PREMIÈRE RUBRIQUE',
      'A. Premier sous-point',
      '1. Première subdivision',
      'B. Deuxième sous-point',
      'CHAPITRE II : DEUXIÈME RUBRIQUE',
      'A. Sous-point suivant',
      'CONCLUSION GÉNÉRALE',
    ];

    const body = documentParts(titles, true, 'memoire_fin_etudes')
      .filter(part => part.kind === 'body');

    expect(body).toHaveLength(4);
    expect(body[1]?.outline).toBe([
      'CHAPITRE I : PREMIÈRE RUBRIQUE',
      'A. Premier sous-point',
      '1. Première subdivision',
      'B. Deuxième sous-point',
    ].join('\n'));
    expect(body[2]?.outline).toBe([
      'CHAPITRE II : DEUXIÈME RUBRIQUE',
      'A. Sous-point suivant',
    ].join('\n'));
  });
});
