import { describe, expect, it } from 'vitest';
import { getDocumentMasterPrompt, getDocumentStructurePrompt } from '@/lib/redaction-center/academic-prompts';

describe('bibliothèque de prompts maîtres BERSA', () => {
  it('charge le prompt complet de thèse et les deux niveaux de mémoire', () => {
    expect(getDocumentMasterPrompt('these_doctorat')).toContain('THÈSE DE DOCTORAT');
    expect(getDocumentMasterPrompt('memoire_fin_etudes', 'master')).toContain('MÉMOIRE DE MASTER');
    expect(getDocumentMasterPrompt('memoire_fin_etudes', 'licence')).toContain('MÉMOIRE DE LICENCE');
  });

  it('sélectionne les dossiers de rédaction spécialisés', () => {
    expect(getDocumentMasterPrompt('travail_pratique')).toContain('TRAVAIL DE FIN DE CYCLE');
    expect(getDocumentMasterPrompt('protocole_recherche')).toContain('PROJET ET PROTOCOLE DE RECHERCHE');
    expect(getDocumentMasterPrompt('art_scientifique')).toContain('ARTICLE SCIENTIFIQUE');
    expect(getDocumentMasterPrompt('rapport_stage')).toContain('RAPPORT DE STAGE');
    expect(getDocumentMasterPrompt('rapport_pro')).toContain('RAPPORT D\'ÉTUDE');
    expect(getDocumentMasterPrompt('ebook_livre')).toContain('LIVRE, MANUEL OU OUVRAGE');
    expect(getDocumentMasterPrompt('business_plan')).toContain('BUSINESS PLAN');
  });

  it('distingue le juridique de la correspondance administrative', () => {
    expect(getDocumentMasterPrompt('contrat_travail', '', 'juridique')).toContain('DOCUMENT JURIDIQUE');
    expect(getDocumentMasterPrompt('lettre_demande_emploi', '', 'administratif')).toContain('DOCUMENT ADMINISTRATIF');
  });

  it('reconnaît les alias réels et les catégories des 13 dossiers', () => {
    expect(getDocumentMasterPrompt('article_scientifique')).toContain('ARTICLE SCIENTIFIQUE');
    expect(getDocumentMasterPrompt('projet-protocole-recherche')).toContain('PROJET ET PROTOCOLE');
    expect(getDocumentMasterPrompt('memoire_recherche', 'Licence')).toContain('MÉMOIRE DE LICENCE');
    expect(getDocumentMasterPrompt('livre_professionnel')).toContain('LIVRE, MANUEL OU OUVRAGE');
    expect(getDocumentMasterPrompt('lettre_mission', '', 'administratif')).toContain('DOCUMENT ADMINISTRATIF');
    expect(getDocumentMasterPrompt('contrat_prestation', '', 'juridique')).toContain('DOCUMENT JURIDIQUE');
    expect(getDocumentMasterPrompt('syllabus')).toContain('SUPPORT PÉDAGOGIQUE');
    expect(getDocumentMasterPrompt('rapport_recherche')).toContain('RAPPORT D’ÉTUDE');
  });

  it('construit des plans adaptés aux alias de documents et au genre scientifique', () => {
    expect(getDocumentStructurePrompt('article_scientifique', 'Étude de terrain')).toContain('article scientifique');
    expect(getDocumentStructurePrompt('projet-protocole-recherche', 'Étude')).toContain('Projet/protocole');
    expect(getDocumentStructurePrompt('lettre_mission', 'Mission', '', 'administratif')).toContain('document administratif');
    expect(getDocumentStructurePrompt('contrat_prestation', 'Contrat', '', 'juridique')).toContain('document juridique');
    expect(getDocumentStructurePrompt('syllabus', 'Cours')).toContain('support pédagogique');
    expect(getDocumentStructurePrompt('rapport-stage', 'Stage')).toContain('Rapport de stage');
  });

  it('ne charge pas arbitrairement un prompt pour un type inconnu', () => {
    expect(getDocumentMasterPrompt('type_inconnu')).toBe('');
  });
});
