import { describe, expect, it } from 'vitest';
import { isSavedGenerationSession } from '@/lib/redaction-center/generation-session';

const validSession = {
  modelId: 'memoire_fin_etudes',
  subject: 'La réforme de l’administration publique en RDC',
  plan: 'INTRODUCTION\nI. Cadre général\nCONCLUSION',
  approved: true,
  approvedPlan: 'INTRODUCTION\nI. Cadre général\nCONCLUSION',
  generationId: '2d931510-d99f-494a-8c67-87feb05e1594',
  parts: [
    {
      id: 'section_0',
      title: 'INTRODUCTION',
      weight: 50,
      completed: false,
      content: 'Premier paragraphe sauvegardé.',
      kind: 'body',
      outline: 'INTRODUCTION\nI. Cadre général',
      targetWords: 1500,
      streamCheckpoint: 'Premier paragraphe sauvegardé.',
    },
  ],
  sources: [],
};

describe('validation des sessions de rédaction sauvegardées', () => {
  it('accepte une session valide avec son checkpoint de rédaction', () => {
    expect(isSavedGenerationSession(validSession)).toBe(true);
  });

  it('rejette une session sans plan ni liste de rubriques', () => {
    expect(isSavedGenerationSession({ ...validSession, plan: undefined })).toBe(false);
    expect(isSavedGenerationSession({ ...validSession, parts: undefined })).toBe(false);
  });

  it('rejette une rubrique mal formée avant sa restauration', () => {
    expect(isSavedGenerationSession({
      ...validSession,
      parts: [{ ...validSession.parts[0], content: 42 }],
    })).toBe(false);
  });

  it('rejette les types de rubrique inconnus et les poids invalides', () => {
    expect(isSavedGenerationSession({
      ...validSession,
      parts: [{ ...validSession.parts[0], kind: 'unknown' }],
    })).toBe(false);
    expect(isSavedGenerationSession({
      ...validSession,
      parts: [{ ...validSession.parts[0], weight: Number.NaN }],
    })).toBe(false);
  });

  it('refuse les métadonnées de validation de mauvais type', () => {
    expect(isSavedGenerationSession({ ...validSession, approved: 'yes' })).toBe(false);
    expect(isSavedGenerationSession({ ...validSession, approvedPlan: 123 })).toBe(false);
  });

  it('refuse les valeurs nulles et les objets étrangers', () => {
    expect(isSavedGenerationSession(null)).toBe(false);
    expect(isSavedGenerationSession({ arbitrary: true })).toBe(false);
  });
});
