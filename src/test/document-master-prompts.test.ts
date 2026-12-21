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
    expect(getDocumentMasterPrompt('projet_pro')).toContain('BUSINESS PLAN');
    expect(getDocumentMasterPrompt('compte_rendu')).toContain('DOCUMENT ADMINISTRATIF');
    expect(getDocumentMasterPrompt('expose_acad')).toContain('SUPPORT PÉDAGOGIQUE');
    expect(getDocumentMasterPrompt('guide_pratique')).toContain('LIVRE, MANUEL OU OUVRAGE');
  });

  it('charge le prompt des supports visuels sans réutiliser un prompt générique', () => {
    expect(getDocumentMasterPrompt('affiche_recrutement', '', 'affiches')).toContain('SUPPORTS DE COMMUNICATION VISUELLE');
    expect(getDocumentMasterPrompt('invitation_soutenance')).toContain('SUPPORTS DE COMMUNICATION VISUELLE');
  });

  it('charge le prompt CV professionnel sans réutiliser un prompt générique', () => {
    expect(getDocumentMasterPrompt('cv_classique', '', 'cv')).toContain('CV PROFESSIONNEL');
    expect(getDocumentMasterPrompt('curriculum_vitae')).toContain('CV PROFESSIONNEL');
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
    expect(getDocumentMasterPrompt('rapport_recherche')).toContain("RAPPORT D'ÉTUDE");
  });

  it('construit des plans adaptés aux alias de documents et au genre scientifique', () => {
    expect(getDocumentStructurePrompt('article_scientifique', 'Étude de terrain')).toContain('article scientifique');
    expect(getDocumentStructurePrompt('projet-protocole-recherche', 'Étude')).toContain('Projet/protocole');
    expect(getDocumentStructurePrompt('lettre_mission', 'Mission', '', 'administratif')).toContain('document administratif');
    expect(getDocumentStructurePrompt('contrat_prestation', 'Contrat', '', 'juridique')).toContain('document juridique');
    expect(getDocumentStructurePrompt('syllabus', 'Cours')).toContain('support pédagogique');
    expect(getDocumentStructurePrompt('cv_classique', 'Candidature', '', 'cv')).toContain('CV professionnel');
    expect(getDocumentStructurePrompt('affiche_recrutement', 'Recrutement', '', 'affiches')).toContain('support de communication visuelle');
    expect(getDocumentStructurePrompt('expose_acad', 'Exposé')).toContain('support pédagogique');
    expect(getDocumentStructurePrompt('projet_pro', 'Projet')).toContain('plan d'affaires');
    expect(getDocumentStructurePrompt('guide_pratique', 'Guide')).toContain('ouvrage/livre/manuel');
    expect(getDocumentStructurePrompt('rapport-stage', 'Stage')).toContain('Rapport de stage');
  });

  it('charge les 15 agents maîtres enrichis avec leur protocole d’automatisation', () => {
    const markers = [
      ['these_doctorat', '', 'Orchestration intelligente doctorale'],
      ['memoire_master', '', 'assistant de mémoire de master'],
      ['memoire', 'licence', 'assistant de mémoire de licence'],
      ['tfc_graduat', '', 'assistant TFC'],
      ['projet_protocole_recherche', '', 'ingénieur de protocole'],
      ['article_scientifique', '', 'agent éditorial scientifique'],
      ['rapport_stage', '', 'assistant de stage fondé sur les preuves'],
      ['rapport_recherche', '', 'agent de rapport orienté décision'],
      ['ouvrage_livre', '', 'architecte éditorial'],
      ['document_administratif', '', 'assistant de production administrative'],
      ['document_juridique', '', 'analyste juridique'],
      ['business_plan_projet', '', 'analyste de viabilité'],
      ['support_pedagogique', '', 'concepteur pédagogique adaptatif'],
      ['cv_professionnel', '', 'conseiller en recrutement'],
      ['affiche_recrutement', '', 'supports de communication visuelle'],
    ] as const;
    for (const [typeId, level, marker] of markers) {
      const prompt = getDocumentMasterPrompt(typeId, level);
      expect(prompt.length).toBeGreaterThan(1000);
      expect(prompt.toLowerCase()).toContain(marker.toLowerCase());
    }
  });

  it('conserve la sélection du prompt administratif et juridique par catégorie seule', () => {
    expect(getDocumentMasterPrompt('document', '', 'administratif')).toContain('assistant de production administrative');
    expect(getDocumentMasterPrompt('document', '', 'juridique')).toContain('analyste juridique');
  });

  it('ne charge pas arbitrairement un prompt pour un type inconnu', () => {
    expect(getDocumentMasterPrompt('type_inconnu')).toBe('');
  });
});
