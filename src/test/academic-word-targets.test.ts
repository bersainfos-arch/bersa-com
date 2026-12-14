import { describe, expect, it } from 'vitest';
import {
  countDocumentWords,
  requestedDocumentWordCount,
  sectionWordTarget,
  type SectionRole,
} from '@/lib/redaction-center/academic-prompts';

function allocatedTotal(roles: SectionRole[], requested: number): number {
  return roles.reduce((sum, role, index) =>
    sum + sectionWordTarget(role, requested, roles.length, roles, index), 0);
}

describe('répartition du volume de rédaction', () => {
  it('répartit exactement le volume entre résumé, introduction, corps et conclusion', () => {
    const roles: SectionRole[] = ['abstract', 'introduction', 'body', 'body', 'conclusion'];
    expect(allocatedTotal(roles, 10000)).toBe(10000);
    expect(allocatedTotal(roles, 25001)).toBe(25001);
  });

  it('répartit exactement le volume sans résumé', () => {
    const roles: SectionRole[] = ['introduction', 'body', 'body', 'body', 'conclusion'];
    expect(allocatedTotal(roles, 5000)).toBe(5000);
    expect(allocatedTotal(roles, 12345)).toBe(12345);
  });

  it('ne perd aucun mot lorsque le document ne contient que des rubriques de corps', () => {
    const roles: SectionRole[] = ['body', 'body', 'body'];
    expect(allocatedTotal(roles, 10001)).toBe(10001);
  });

  it('compte les mots accentués, composés et les nombres selon la même règle', () => {
    const text = "L’administration publique et l’État congolais appliquent-ils la réforme 2026 ?";
    expect(countDocumentWords(text)).toBe(9);
  });

  it('convertit les choix de longueur en objectifs explicites', () => {
    expect(requestedDocumentWordCount({ length: 'court' })).toBe(5000);
    expect(requestedDocumentWordCount({ length: 'moyen' })).toBe(10000);
    expect(requestedDocumentWordCount({ length: 'long' })).toBe(25000);
    expect(requestedDocumentWordCount({ length: 'tres_long' })).toBe(50000);
    expect(requestedDocumentWordCount({ wordCount: 7350, length: 'court' })).toBe(7350);
  });
});
