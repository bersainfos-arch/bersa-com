import { describe, expect, it } from 'vitest';
import { buildGenerationPrompt } from '@/lib/redaction-center/generation-prompt';
import { requestedDocumentWordCount, sectionDirectives, sectionWordTarget } from '@/lib/redaction-center/academic-prompts';
import type { GenerationFormData } from '@/lib/redaction-center/redaction-types';

const data: GenerationFormData = {
  modelId: 'memoire_fin_etudes',
  category: 'juridique',
  title: 'Titre du mémoire',
  subject: 'La responsabilité pénale',
  language: 'français',
  length: 'long',
  instructions: 'Respecter le droit congolais.',
  attachments: [],
  scope: 'complet',
  selectedSections: ['Introduction', 'Développement', 'Conclusion'],
  country: 'RDC',
  jurisdiction: 'RDC',
  citationStyle: 'APA',
};

describe('buildGenerationPrompt', () => {
  it('transmet un vrai sujet lisible au serveur pour le plan', () => {
    const prompt = buildGenerationPrompt({ phase: 'plan', action: 'plan', desiredWords: 7000 }, data);
    expect(prompt).toContain('La responsabilité pénale');
    expect(prompt).toContain('memoire_fin_etudes');
    expect(prompt).toContain('7000 mots');
    expect(prompt).not.toContain('[object Object]');
    expect(prompt).not.toContain('"action"');
  });

  it('injecte le contrat intelligent et le prompt spécialisé dans le plan', () => {
    const prompt = buildGenerationPrompt({ phase: 'plan', action: 'plan' }, {
      ...data,
      modelId: 'article_scientifique',
      category: 'autres',
    });
    expect(prompt).toContain('PROMPT MAÎTRE SPÉCIFIQUE AU DOCUMENT');
    expect(prompt).toContain('ARTICLE SCIENTIFIQUE');
    expect(prompt).toContain("CONTRAT D'EXÉCUTION INTELLIGENTE");
    expect(prompt).toContain('[À CONFIRMER]');
    expect(prompt).toContain("Ne jamais prétendre qu'une source");
  });

  it('traite les résultats de recherche comme des pistes et préserve leur provenance', () => {
    const prompt = buildGenerationPrompt(
      { phase: 'generation', action: 'write_section', sectionTitle: 'Sources' },
      data,
      'Introduction\\nSources\\nConclusion',
      [{
        title: 'Notice bibliographique',
        authors: 'Auteur confirmé dans la notice',
        year: '2024',
        publisher: 'Crossref',
        url: 'https://doi.org/10.0000/example',
        doi: '10.0000/example',
        origin: 'crossref',
      }, {
        title: 'Résultat Google à examiner',
        authors: '',
        year: '',
        publisher: 'Google Search',
        url: 'https://example.org/source',
        origin: 'google',
      }, {
        title: 'Requête de recherche, pas une source',
        authors: '',
        year: '',
        publisher: 'Google Search',
        url: 'https://www.google.com/search?q=exemple',
        origin: 'google-query',
      }]
    );
    expect(prompt).toContain('PISTES À CONTRÔLER, NON VALIDATION AUTOMATIQUE');
    expect(prompt).toContain('https://doi.org/10.0000/example');
    expect(prompt).toContain('https://example.org/source');
    expect(prompt).not.toContain('https://www.google.com/search?q=exemple');
    expect(prompt).toContain('pas une preuve que le contenu intégral a été consulté');
    expect(prompt).toContain('Ne jamais déclarer une source');
  });

  it('conserve les directives, le plan validé et le contexte pour chaque section', () => {
    const prompt = buildGenerationPrompt({
      phase: 'generation',
      action: 'write_section',
      sectionTitle: 'Chapitre premier',
      sectionRole: 'chapter',
      directives: 'Développer une analyse juridique approfondie.',
      context: 'Contenu déjà rédigé.',
      targetWords: 1800,
    }, data, 'Introduction\\nChapitre premier\\nConclusion');
    expect(prompt).toContain('Chapitre premier');
    expect(prompt).toContain('analyse juridique approfondie');
    expect(prompt).toContain('Contenu déjà rédigé.');
    expect(prompt).toContain('Introduction');
    expect(prompt).toContain('1800 mots');
    expect(prompt).toContain('PLAN INTÉGRAL VALIDÉ PAR L’UTILISATEUR');
    expect(prompt).toContain('Ne créer, supprimer, fusionner, déplacer ou renommer aucun chapitre');
    expect(prompt).toContain('Traiter exclusivement la rubrique actuellement demandée');
    expect(prompt).toContain('CONTEXTE DES RUBRIQUES DÉJÀ RÉDIGÉES :\nContenu déjà rédigé.');
  });

  it('n’impose pas de chapeau académique ni de sous-points artificiels aux documents administratifs courts', () => {
    const directives = sectionDirectives(
      'body',
      'Objet\\nFaits\\nDemande',
      ['Objet', 'Faits', 'Demande'],
      400,
      'AUTO',
      true,
      '',
      'lettre_demande_emploi',
      'administratif'
    );
    expect(directives).toContain('Rédige directement selon la forme utile au document court');
    expect(directives).toContain('Respecte les intitulés et champs réellement prévus par le genre');
    expect(directives).toContain('ne force aucune cible universitaire de mots ou de pages');
    expect(directives).toContain('CHAMPS ET CLAUSES');
    expect(directives).not.toContain('chapeau substantiel qui situe l’objet du chapitre');
    expect(directives).not.toContain('Sous chaque paragraphe, traite les sous-points A, B, C');
  });

  it('traite un contrat juridique comme un acte professionnel et non comme un chapitre académique', () => {
    const directives = sectionDirectives(
      'body',
      'Parties\\nObjet\\nObligations',
      ['Parties', 'Objet', 'Obligations'],
      400,
      'AUTO',
      true,
      '',
      'contrat_travail',
      'juridique'
    );
    expect(directives).toContain('ne force aucune cible universitaire de mots ou de pages');
    expect(directives).toContain('Rédige directement selon la forme utile au document court');
    expect(directives).not.toContain('Commence impérativement par un chapeau substantiel');
  });

  it('conserve les chapeaux introductifs pour les développements académiques longs', () => {
    const directives = sectionDirectives(
      'body',
      'Chapitre I\\nSection 1\\nSection 2',
      ['Chapitre I', 'Section 1', 'Section 2'],
      1800,
      'APA',
      true,
      'Droit',
      'memoire_fin_etudes',
      'juridique'
    );
    expect(directives).toContain('Commence impérativement par un chapeau substantiel');
    expect(directives).toContain('Sous chaque section, insère un chapeau');
  });

});
