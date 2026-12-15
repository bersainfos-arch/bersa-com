import { describe, expect, it } from 'vitest';
import { buildSectionContinuityMemory } from '@/lib/redaction-center/generation-progress';

const section = (title: string, content: string, completed = true) => ({
  title,
  content,
  completed,
  kind: 'body' as const,
});

describe('mémoire de continuité documentaire', () => {
  it('retient les acquis et la dernière articulation des rubriques achevées', () => {
    const memory = buildSectionContinuityMemory([
      section('CHAPITRE I', 'I. Cadre conceptuel\n\nCette première analyse établit les concepts fondamentaux et définit les notions qui structurent le raisonnement scientifique.\n\nCette conclusion intermédiaire ouvre sur le cadre institutionnel.'),
      section('CHAPITRE II', 'II. Cadre institutionnel\n\nLe cadre institutionnel décrit les compétences, les acteurs et les mécanismes de mise en œuvre du dispositif étudié.\n\nCes constats conduisent à examiner les difficultés pratiques.'),
    ]);

    expect(memory).toContain('CHAPITRE I');
    expect(memory).toContain('CHAPITRE II');
    expect(memory).toContain('notions qui structurent');
    expect(memory).toContain('difficultés pratiques');
  });

  it('ignore les rubriques inachevées et les parties hors corps', () => {
    const memory = buildSectionContinuityMemory([
      section('CHAPITRE I', 'Une rubrique achevée qui contient suffisamment de texte pour former un repère utile.'),
      section('CHAPITRE II', 'Un contenu en cours qui ne doit pas être considéré comme acquis.', false),
      { title: 'BIBLIOGRAPHIE', content: 'Une référence bibliographique complète.', completed: true, kind: 'references' as const },
    ]);

    expect(memory).toContain('CHAPITRE I');
    expect(memory).not.toContain('CHAPITRE II');
    expect(memory).not.toContain('BIBLIOGRAPHIE');
  });

  it('respecte strictement la taille maximale et gère une limite invalide', () => {
    const memory = buildSectionContinuityMemory([
      section('CHAPITRE I', 'Une analyse approfondie présente les éléments conceptuels et méthodologiques qui fondent le travail. '.repeat(20)),
      section('CHAPITRE II', 'Une seconde analyse expose les résultats et les implications pratiques de la recherche. '.repeat(20)),
    ], 500);

    expect(memory.length).toBeLessThanOrEqual(500);
    expect(buildSectionContinuityMemory([section('CHAPITRE I', 'Texte suffisamment long pour être retenu.')], 0)).toBe('');
  });
});
