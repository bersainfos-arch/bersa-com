import { describe, expect, it } from 'vitest';
import { missingOutlineHeadings, normalizeOutlineHeading } from '@/lib/redaction-center/outline-validation';

describe('normalizeOutlineHeading', () => {
  it('neutralise les marqueurs Markdown, la numérotation et les accents', () => {
    expect(normalizeOutlineHeading('### **I. État de la question**')).toBe('etatdel question'.replace(/ /g, ''));
    expect(normalizeOutlineHeading('  **A. Méthodes de recherche**  ')).toBe('methodesderecherche');
  });
});

describe('missingOutlineHeadings', () => {
  const outline = [
    'INTRODUCTION GÉNÉRALE',
    'I. CONTEXTE ET ÉTAT DE LA QUESTION',
    'II. PROBLÉMATIQUE',
    'A. Question principale',
  ].join('\\n');

  it('accepte les titres Markdown formatés sur des lignes autonomes', () => {
    const content = [
      '### INTRODUCTION GÉNÉRALE',
      '#### **I. CONTEXTE ET ÉTAT DE LA QUESTION**',
      '## II. PROBLÉMATIQUE',
      '**A. Question principale**',
      'Développement substantiel.',
    ].join('\\n');
    expect(missingOutlineHeadings(outline, content, 'INTRODUCTION GÉNÉRALE')).toEqual([]);
  });

  it('ne considère pas une simple mention dans un paragraphe comme un titre traité', () => {
    const content = 'Ce travail examine le contexte et état de la question avant de poser la problématique.';
    expect(missingOutlineHeadings(outline, content, 'INTRODUCTION GÉNÉRALE')).toEqual([
      'I. CONTEXTE ET ÉTAT DE LA QUESTION',
      'II. PROBLÉMATIQUE',
      'A. Question principale',
    ]);
  });

  it('signale les intitulés présents dans un ordre contraire au plan approuvé', () => {
    const content = [
      '### INTRODUCTION GÉNÉRALE',
      '## II. PROBLÉMATIQUE',
      '## I. CONTEXTE ET ÉTAT DE LA QUESTION',
      '**A. Question principale**',
    ].join('\\n');
    expect(missingOutlineHeadings(outline, content, 'INTRODUCTION GÉNÉRALE')).toEqual([
      'I. CONTEXTE ET ÉTAT DE LA QUESTION',
      'II. PROBLÉMATIQUE',
    ]);
  });

  it('ignore la rubrique Organisation du travail qui doit rester en prose', () => {
    const withOrganization = outline + '\\nVIII. Organisation du travail';
    const content = [
      '### INTRODUCTION GÉNÉRALE',
      '## I. CONTEXTE ET ÉTAT DE LA QUESTION',
      '## II. PROBLÉMATIQUE',
      '**A. Question principale**',
    ].join('\\n');
    expect(missingOutlineHeadings(withOrganization, content, 'INTRODUCTION GÉNÉRALE')).toEqual([]);
  });
});
