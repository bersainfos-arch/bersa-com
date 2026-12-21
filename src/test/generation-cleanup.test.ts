import { describe, expect, it } from 'vitest';
import { cleanPlanFormatting, ensurePlanEndMatter, planTitles, documentParts, qualityScore, finalizationIssues, stripDuplicateTitle, stripAccidentalBibliography, stripConclusionContinuation, shouldIncludeAnnexes, requiresDocumentResearch, planIncludesAnnexes, planIncludesTableOfContents, canOpenDocument, documentBlocks, deduplicateRepeatedParagraphs, deduplicateAgainstExisting, isPlanApprovalCurrent, hasUsableBibliography, bibliographyEntryCount } from '@/lib/redaction-center/generation-progress';

describe('bibliographie obligatoire et exploitable', () => {
  it('refuse une rubrique vide, un simple titre ou un texte de remplacement', () => {
    expect(hasUsableBibliography('BIBLIOGRAPHIE\nI. Doctrine\nII. Webographie')).toBe(false);
    expect(hasUsableBibliography('Référence vérifiée.')).toBe(false);
    expect(hasUsableBibliography('')).toBe(false);
  });

  it('rejette une ligne générique sans donnée bibliographique vérifiable', () => {
    expect(hasUsableBibliography('Référence déjà terminée.')).toBe(false);
    expect(hasUsableBibliography('Auteur inconnu, ouvrage important, éditeur à préciser.')).toBe(false);
  });

  it('reconnaît une référence réelle et ignore les seuls titres de rubriques', () => {
    const bibliography = 'I. Instruments juridiques\nII. Jurisprudence\nIII. Doctrine\nDUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.';
    expect(bibliographyEntryCount(bibliography)).toBe(1);
    expect(hasUsableBibliography(bibliography)).toBe(true);
  });

  it('bloque ouverture et finalisation lorsque la bibliographie est absente ou vide', () => {
    const base = [
      { id: 'body', title: 'Introduction', weight: 70, content: 'Introduction rédigée.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'BIBLIOGRAPHIE\nI. Doctrine', completed: true, kind: 'references' as const },
      { id: 'final', title: 'TABLE DES MATIÈRES', weight: 5, content: 'Table.', completed: true, kind: 'final' as const },
    ];
    expect(canOpenDocument(base)).toBe(false);
    expect(finalizationIssues(base)).toContain('La bibliographie prévue par le type de document doit être terminée et contenir au moins une référence exploitable.');
    const valid = base.map(part => part.kind === 'references' ? { ...part, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.' } : part);
    expect(canOpenDocument(valid)).toBe(true);
    expect(finalizationIssues(valid)).toEqual([]);
  });
});

describe('nettoyage de la génération', () => {
  it('supprime les astérisques et marqueurs Markdown du plan affiché', () => {
    expect(cleanPlanFormatting('## **INTRODUCTION**\n* Chapitre premier : **Cadre juridique**')).toBe('INTRODUCTION\nChapitre premier : Cadre juridique');
  });
  it('reconnaît tous les chapitres même précédés de puces ou numéros', () => {
    const plan = '- Introduction\nI. Contexte\n1. Chapitre premier : Cadre\nSection 1. Concepts\n* Chapitre deuxième : Terrain\nSection 1. Données\n3) Chapitre troisième : Résultats\nConclusion\nVIII. Bibliographie';
    const body = documentParts(planTitles(plan), true, 'memoire_fin_etudes').filter(p => p.kind === 'body');
    expect(body.map(p => p.title)).toEqual(['Introduction', 'Chapitre premier : Cadre', 'Chapitre deuxième : Terrain', 'Chapitre troisième : Résultats', 'Conclusion']);
  });
  it('préserve strictement l’ordre et les intitulés du plan validé', () => {
    const plan = 'Chapitre premier : Cadre général\nRÉSUMÉ\nINTRODUCTION GÉNÉRALE\nI. Contexte et justification\nA. Délimitation du sujet\nChapitre deuxième : Analyse\nConclusion générale';
    expect(planTitles(plan, '', 'memoire_fin_etudes')).toEqual([
      'Chapitre premier : Cadre général',
      'RÉSUMÉ',
      'INTRODUCTION GÉNÉRALE',
      'I. Contexte et justification',
      'A. Délimitation du sujet',
      'Chapitre deuxième : Analyse',
      'Conclusion générale',
    ]);
  });
  it('retire le titre répété au début du texte', () => {
    expect(stripDuplicateTitle('**Chapitre premier : Cadre**\nLe texte.', 'Chapitre premier : Cadre')).toBe('Le texte.');
  });
  it('coupe la bibliographie glissée dans un chapitre', () => {
    expect(stripAccidentalBibliography('Analyse.\nSuite.\nVIII. Bibliographie\nDupont (2020).')).toBe('Analyse.\nSuite.');
  });
});

import { sectionWordTarget, sectionRole, sectionDirectives, countDocumentWords, requestedDocumentWordCount } from '@/lib/redaction-center/academic-prompts';

describe('structure de la rédaction', () => {
  it("n'écrit jamais Développement ni deux introductions", () => {
    const plan = 'Introduction\nI. Contexte\nDéveloppement\nChapitre premier : Cadre\nSection 1. Concepts\nIntroduction générale\nConclusion partielle\nChapitre deuxième : Terrain\nConclusion générale';
    const body = documentParts(planTitles(plan), true, 'memoire_fin_etudes').filter(p => p.kind === 'body');
    expect(body.map(p => p.title)).toEqual(['Introduction', 'Chapitre premier : Cadre', 'Chapitre deuxième : Terrain', 'Conclusion générale']);
  });
  it("retire un titre d'introduction répété au début", () => {
    expect(stripDuplicateTitle('INTRODUCTION GÉNÉRALE\nLe texte.', 'Introduction')).toBe('Le texte.');
  });
  it('traite le résumé d’un article comme une partie courte distincte', () => {
    expect(sectionRole('RÉSUMÉ')).toBe('abstract');
    expect(sectionWordTarget(sectionRole('Résumé'), 15000, 4)).toBe(150);
    expect(sectionDirectives('abstract', 'RÉSUMÉ', [], 250)).toContain('en un seul bloc concis');
  });
  it('répartit le volume demandé entre introduction, chapitres et conclusion', () => {
    expect(sectionWordTarget(sectionRole('Introduction générale'), 30000, 5)).toBe(4500);
    expect(sectionWordTarget(sectionRole('Conclusion générale'), 30000, 5)).toBe(1500);
    expect(sectionWordTarget(sectionRole('body'), 30000, 5)).toBe(4800);
  });
  it('répartit exactement le volume cible lorsque les rôles des rubriques sont connus', () => {
    const roles = ['introduction', 'body', 'body', 'conclusion'] as const;
    const targets = roles.map((role, index) => sectionWordTarget(role, 7000, roles.length, [...roles], index));
    expect(targets).toEqual([1050, 2800, 2800, 350]);
    expect(targets.reduce((total, target) => total + target, 0)).toBe(7000);
  });
  it('impose une conclusion unique sans suite, approfondissement ni sous-titres', () => {
    const directives = sectionDirectives('conclusion', 'CONCLUSION GÉNÉRALE', [], 350);
    expect(directives).toContain('conclusion unique et complète');
    expect(directives).toContain('suite et approfondissement');
    expect(directives).toContain("N'ajoute aucun sous-titre intermédiaire");
  });
  it('retire le doublon de titre et le sous-titre d’une conclusion relancée', () => {
    const duplicate = 'CONCLUSION GÉNÉRALE (SUITE ET APPROFONDISSEMENT)\nLes impératifs d’une refondation.\nTexte de conclusion qui poursuit le raisonnement.';
    expect(stripConclusionContinuation(duplicate)).toBe('Texte de conclusion qui poursuit le raisonnement.');
  });
  it('sépare les rubriques principales des rapports et protocoles', () => {
    const plan = planTitles('INTRODUCTION\nI. Présentation de l’organisme\nII. Missions réalisées\nIII. Bilan du stage\nCONCLUSION GÉNÉRALE\nANNEXES', 'Rapport', 'rapport_stage');
    const parts = documentParts(plan, true, 'rapport_stage', shouldIncludeAnnexes('rapport_stage', 'INTRODUCTION\\nCONCLUSION\\nANNEXES'));
    expect(parts.filter(p => p.kind === 'body').map(p => p.title)).toEqual(['INTRODUCTION', 'I. Présentation de l’organisme', 'II. Missions réalisées', 'III. Bilan du stage', 'CONCLUSION GÉNÉRALE']);
    expect(parts.some(p => p.kind === 'annexes')).toBe(true);
  });
  it('place le résumé d’un article avant l’introduction et dans un bloc distinct', () => {
    const plan = planTitles('RÉSUMÉ\nINTRODUCTION\nI. Cadre théorique\nII. Méthodes\nIII. Résultats\nIV. Discussion\nCONCLUSION', 'Article', 'article_scientifique');
    const parts = documentParts(plan, true, 'article_scientifique');
    expect(parts.slice(0, 2).map(p => p.title)).toEqual(['RÉSUMÉ', 'INTRODUCTION']);
    expect(parts.filter(p => p.kind === 'body').map(p => p.title)).toContain('I. Cadre théorique');
  });
  it('active les annexes lorsque le plan ou le type de rapport les prévoit', () => {
    expect(shouldIncludeAnnexes('rapport_stage')).toBe(false);
    expect(shouldIncludeAnnexes('etude_cas', 'CONCLUSION\nANNEXES ET SOURCES')).toBe(true);
    expect(shouldIncludeAnnexes('article_scientifique')).toBe(false);
  });
  it('compte correctement les mots accentués et composés', () => {
    expect(countDocumentWords('L’administration publique est-elle efficace ?')).toBe(4);
  });
  it('utilise le même comptage Unicode pour le seuil de finalisation et le score qualité', () => {
    const bodyText = "L’administration est-elle RDC‑2026.\n\nUne seconde idée.";
    const parts = [
      { id: 'body', title: 'Introduction', weight: 70, content: bodyText, completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.', completed: true, kind: 'references' as const },
      { id: 'final', title: 'TABLE DES MATIÈRES ET CLÔTURE', weight: 5, content: 'Table.', completed: true, kind: 'final' as const },
    ];
    expect(countDocumentWords(bodyText)).toBe(6);
    expect(finalizationIssues(parts, 7).some(issue => issue.includes('6/7'))).toBe(true);
    expect(qualityScore(parts, 7)).toBe(80);
    expect(finalizationIssues(parts, 6)).toEqual([]);
    expect(qualityScore(parts, 6)).toBe(100);
  });
  it('compte exactement les mots français, accents, apostrophes, traits d’union et nombres', () => {
    expect(countDocumentWords("L’administration publique est-elle efficace ?")).toBe(4);
    expect(countDocumentWords("Aujourd’hui, l’État congolais réforme 2026 : 2 objectifs.")).toBe(7);
    expect(countDocumentWords("   — … !!!  ")).toBe(0);
    expect(countDocumentWords("Kinshasa-RDC et droit pénal.")).toBe(4);
  });
  it('traduit chaque longueur de formulaire en objectif de mots', () => {
    expect(requestedDocumentWordCount({ length: 'court' })).toBe(5000);
    expect(requestedDocumentWordCount({ length: 'moyen' })).toBe(10000);
    expect(requestedDocumentWordCount({ length: 'long' })).toBe(25000);
    expect(requestedDocumentWordCount({ length: 'tres_long' })).toBe(50000);
    expect(requestedDocumentWordCount({ length: 'personnalise', wordCount: 3000 })).toBe(3000);
    expect(requestedDocumentWordCount({ length: 'court', wordCount: 4200 })).toBe(4200);
  });
});


describe('validation obligatoire du plan', () => {
  it('autorise la rédaction dès la validation du texte exact, même sans reformulation', () => {
    const plan = 'INTRODUCTION\nI. Contexte\nCHAPITRE I — Cadre';
    expect(isPlanApprovalCurrent(plan, false, undefined, undefined)).toBe(false);
    expect(isPlanApprovalCurrent(plan, true, plan, undefined)).toBe(true);
    expect(isPlanApprovalCurrent(plan, true, plan, plan)).toBe(true);
    expect(isPlanApprovalCurrent(plan, true, `${plan}\nII. Ajout`, plan)).toBe(false);
  });

  it('révoque la validation si le plan est modifié', () => {
    const approvedPlan = 'INTRODUCTION\nI. Contexte\nCHAPITRE I — Cadre';
    const editedPlan = 'INTRODUCTION\nI. Contexte\nII. Problématique\nCHAPITRE I — Cadre';
    expect(isPlanApprovalCurrent(editedPlan, true, approvedPlan, approvedPlan)).toBe(false);
    expect(isPlanApprovalCurrent(approvedPlan, true, approvedPlan, editedPlan)).toBe(true);
  });
});

describe('plan et fin du document', () => {
  it('ajoute toujours la bibliographie, les annexes puis la table des matières au plan', () => {
    expect(ensurePlanEndMatter('INTRODUCTION\\nChapitre premier : Cadre\\nCONCLUSION\\nVIII. Bibliographie', 'memoire_fin_etudes').split('\\n').slice(-1))
      .toEqual(['BIBLIOGRAPHIE']);
  });

  it('ne crée aucune rubrique de rédaction après la conclusion', () => {
    const parts = documentParts(planTitles('INTRODUCTION\nChapitre premier : Cadre\nCONCLUSION\nSection après conclusion'), true, 'memoire_fin_etudes');
    expect(parts.filter(part => part.kind === 'body').map(part => part.title)).not.toContain('Section après conclusion');
  });
});

describe('routage des documents courts et recherche', () => {
  it('ne crée pas une recherche documentaire pour les correspondances courtes', () => {
    expect(requiresDocumentResearch('lettre_demande_emploi')).toBe(false);
    expect(requiresDocumentResearch('note_de_service')).toBe(false);
    expect(requiresDocumentResearch('support_pedagogique')).toBe(false);
    expect(requiresDocumentResearch('contrat_travail')).toBe(true);
    expect(requiresDocumentResearch('memoire_fin_etudes')).toBe(true);
  });

  it('ne force pas introduction et conclusion dans une lettre administrative', () => {
    const parts = documentParts(['Objet', 'Destinataire', 'Demande'], false, 'lettre_demande_emploi');
    const bodyTitles = parts.filter(part => part.kind === 'body').map(part => part.title);
    expect(bodyTitles).toEqual(['Objet']);
    expect(bodyTitles.some(title => /^introduction|^conclusion/i.test(title))).toBe(false);
  });
});

describe('éléments finaux adaptés au plan', () => {
  it('ne force pas les annexes ou la table des matières pour chaque mémoire', () => {
    expect(shouldIncludeAnnexes('memoire_fin_etudes')).toBe(false);
    expect(shouldIncludeAnnexes('memoire_fin_etudes', 'ANNEXES')).toBe(true);
    expect(shouldIncludeAnnexes('memoire_fin_etudes', '', true)).toBe(true);
    expect(planIncludesAnnexes('Introduction\nChapitre premier')).toBe(false);
    expect(planIncludesAnnexes('Conclusion\nANNEXES')).toBe(true);
    expect(planIncludesTableOfContents('Introduction\nChapitre premier')).toBe(false);
    expect(planIncludesTableOfContents('TABLE DES MATIÈRES')).toBe(true);
  });

  it('ne crée une étape sommaire que si elle figure dans le plan validé', () => {
    const titles = planTitles('Introduction\nChapitre premier : Cadre\nConclusion');
    const withoutContents = documentParts(titles, true, 'memoire_fin_etudes', false, false);
    const withContents = documentParts(titles, true, 'memoire_fin_etudes', false, true);
    expect(withoutContents.some(part => part.kind === 'final')).toBe(false);
    expect(withContents.some(part => part.kind === 'final')).toBe(true);
  });
});

describe('annexes et table des matières', () => {
  it('prévoit une étape annexes lorsqu’elle est demandée', () => {
    const parts = documentParts(planTitles('Introduction\nChapitre premier : Cadre\nConclusion'), true, 'memoire_fin_etudes', true, true);
    expect(parts.some(part => part.kind === 'annexes')).toBe(true);
  });

  it('n’autorise pas l’ouverture avant la fin des annexes', () => {
    const parts = documentParts(planTitles('Introduction\nChapitre premier : Cadre\nConclusion'), true, 'memoire_fin_etudes', true, true)
      .map(part => ({ ...part, completed: true, content: part.kind === 'body' ? 'Premier paragraphe de contenu académique.\n\nDeuxième paragraphe de contenu académique.' : part.kind === 'references' ? 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.' : part.kind === 'annexes' ? 'Annexe terminée.' : part.content }));
    const pending = parts.map(part => part.kind === 'annexes' ? { ...part, completed: false } : part);
    expect(canOpenDocument(pending)).toBe(false);
    expect(canOpenDocument(parts)).toBe(true);
    expect(canOpenDocument(parts.map(part => part.kind === 'body' ? { ...part, completed: false } : part))).toBe(false);
    expect(canOpenDocument(parts.map(part => part.kind === 'final' ? { ...part, completed: false } : part))).toBe(false);
  });

  it('ne présente la table des matières qu’après la finalisation des annexes', () => {
    const parts = [
      { id: 'body', title: 'Conclusion générale', weight: 50, content: 'Conclusion terminée.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.', completed: true, kind: 'references' as const },
      { id: 'annex', title: 'ANNEXES', weight: 5, content: 'Annexe terminée.', completed: true, kind: 'annexes' as const },
      { id: 'final', title: 'TABLE DES MATIÈRES ET CLÔTURE', weight: 5, content: '', completed: false, kind: 'final' as const },
    ];
    expect(documentBlocks(parts, '', '', 'Introduction\\nConclusion').some(block => block.text === 'TABLE DES MATIÈRES')).toBe(false);
    const finalized = parts.map(part => part.kind === 'final' ? { ...part, completed: true } : part);
    expect(documentBlocks(finalized, '', '', 'Introduction\\nConclusion').some(block => block.text === 'TABLE DES MATIÈRES')).toBe(true);
  });

  it('affiche la bibliographie avant les annexes même pendant leur génération progressive', () => {
    const parts = [
      { id: 'body', title: 'Conclusion générale', weight: 50, content: 'Conclusion terminée.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.', completed: true, kind: 'references' as const },
      { id: 'annex', title: 'ANNEXES', weight: 5, content: '', completed: false, kind: 'annexes' as const },
    ];
    const blocks = documentBlocks(parts, 'Annexe en cours de rédaction.', 'ANNEXES');
    expect(blocks.findIndex(block => block.text === 'BIBLIOGRAPHIE')).toBeLessThan(blocks.findIndex(block => block.text === 'ANNEXES'));
    expect(blocks.findIndex(block => block.text === 'ANNEXES')).toBeLessThan(blocks.findIndex(block => block.text === 'Annexe en cours de rédaction.'));
  });

  it('vérifie le corps, la bibliographie et les annexes avant la finalisation', () => {
    const parts = [
      { id: 'intro', title: 'Introduction', weight: 20, content: 'Introduction rédigée.', completed: true, kind: 'body' as const },
      { id: 'conclusion', title: 'Conclusion générale', weight: 20, content: 'Conclusion rédigée.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.', completed: true, kind: 'references' as const },
      { id: 'annex', title: 'ANNEXES', weight: 5, content: 'Annexe utile.', completed: true, kind: 'annexes' as const },
    ];
    expect(finalizationIssues(parts)).toEqual([]);
    expect(finalizationIssues(parts, 4)).toEqual([]);
    expect(finalizationIssues(parts, 100).some(issue => issue.includes('Le document n\'a pas encore atteint le nombre de mots demandé : 4/100.'))).toBe(true);
    const novelParts = [
      { id: 'chapter', title: 'Chapitre final', weight: 20, content: 'Fin du récit.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.', completed: true, kind: 'references' as const },
    ];
    expect(finalizationIssues(novelParts)).toEqual([]);
    expect(finalizationIssues(parts.map(part => part.kind === 'references' ? { ...part, completed: false } : part))).toContain('La bibliographie prévue par le type de document doit être terminée et contenir au moins une référence exploitable.');
    expect(finalizationIssues(parts.map(part => part.kind === 'annexes' ? { ...part, content: '' } : part))).toContain('Les annexes doivent être terminées avant la finalisation.');
    expect(finalizationIssues([...parts, { id: 'after', title: 'Introduction', weight: 1, content: 'Interdit.', completed: true, kind: 'body' as const }])).toContain('La conclusion doit être la dernière partie du corps du document.');
  });

  it('n’affiche pas une ancienne partie une seconde fois quand le flux actif est vidé', () => {
    const parts = [
      { id: 'chapter1', title: 'Chapitre premier : Cadre', weight: 30, content: 'Développement unique du premier chapitre.', completed: true, kind: 'body' as const },
      { id: 'chapter2', title: 'Chapitre deuxième : Analyse', weight: 30, content: '', completed: false, kind: 'body' as const },
    ];
    const blocks = documentBlocks(parts, '', 'Chapitre deuxième : Analyse');
    expect(blocks.filter(block => block.text === 'Développement unique du premier chapitre.')).toHaveLength(1);
    expect(blocks.filter(block => block.text === 'Chapitre deuxième : Analyse')).toHaveLength(0);
  });

  it('place la bibliographie après la conclusion, puis les annexes et la table des matières en dernier', () => {
    const parts = [
      { id: 'intro', title: 'Introduction', weight: 50, content: 'Présentation du sujet.', completed: true, kind: 'body' as const },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, content: 'Auteur. (2020). Ouvrage.', completed: true, kind: 'references' as const },
      { id: 'annex', title: 'ANNEXES', weight: 0, content: 'ANNEXE 1\nDocument fourni.', completed: true, kind: 'annexes' as const },
      { id: 'final', title: 'TABLE DES MATIÈRES ET CLÔTURE', weight: 5, content: 'TABLE DES MATIÈRES', completed: true, kind: 'final' as const },
    ];
    const blocks = documentBlocks(parts, '', '', 'Introduction\nChapitre premier : Cadre\nBIBLIOGRAPHIE\nANNEXES');
    expect(blocks.findIndex(block => block.text === 'BIBLIOGRAPHIE')).toBeLessThan(blocks.findIndex(block => block.text === 'ANNEXES'));
    expect(blocks.findIndex(block => block.text === 'BIBLIOGRAPHIE')).toBeLessThan(blocks.findIndex(block => block.text === 'TABLE DES MATIÈRES'));
    expect(blocks[blocks.length - 1]?.text).toBe('Chapitre premier : Cadre');
    expect(stripAccidentalBibliography('Contenu\nANNEXE 1\nDocument joint.')).toContain('ANNEXE 1');
  });
});


describe('cohérence académique', () => {
  it('numérote les rubriques principales de l’introduction en chiffres romains', () => {
    const titles = planTitles('INTRODUCTION\nContexte et état de la question\nProblématique\nHypothèses\nA. Choix du sujet\n1. Intérêt théorique\nChapitre premier : Cadre');
    expect(titles.slice(1, 4)).toEqual(['I. Contexte et état de la question', 'II. Problématique', 'III. Hypothèses']);
    expect(titles).toContain('A. Choix du sujet');
    expect(titles).toContain('1. Intérêt théorique');
  });

  it('sépare les chapitres numérotés en chiffres romains après la clôture de l’introduction', () => {
    const plan = planTitles('INTRODUCTION\nI. Contexte et état de la question\nII. Problématique\nVIII. Organisation du travail\nI. Cadre théorique et conceptuel\nSection 1. Notions fondamentales\nII. Analyse pratique\nSection 1. Données du terrain\nCONCLUSION GÉNÉRALE', 'Titre du mémoire', 'memoire_fin_etudes');
    const body = documentParts(plan, true, 'memoire_fin_etudes').filter(part => part.kind === 'body');
    expect(body.map(part => part.title)).toEqual(['INTRODUCTION', 'I. Cadre théorique et conceptuel', 'II. Analyse pratique', 'CONCLUSION GÉNÉRALE']);
    expect(body[0]?.outline).toContain('VIII. Organisation du travail');
    expect(body[1]?.outline).toContain('Section 1. Notions fondamentales');
  });

  it('renumérote les rubriques romaines existantes sans confondre I avec A', () => {
    const titles = planTitles('INTRODUCTION\nII. Contexte\nIV. Problématique\nA. Choix du sujet\nV. Méthodes\nChapitre premier : Cadre');
    expect(titles.slice(1, 3)).toEqual(['I. Contexte', 'II. Problématique']);
    expect(titles).toContain('A. Choix du sujet');
    expect(titles).toContain('III. Méthodes');
  });

  it('évite de répéter un paragraphe déjà rédigé dans une autre partie', () => {
    const repeated = 'Cette recherche examine les fondements institutionnels et juridiques de la réforme administrative, en confrontant les textes applicables, les pratiques observées et les analyses doctrinales afin de dégager une interprétation cohérente et documentée.';
    const next = deduplicateAgainstExisting('Nouvelle idée distincte et suffisamment développée pour le raisonnement.\n\n' + repeated, [repeated]);
    expect(next).not.toContain(repeated);
    expect(next).toContain('Nouvelle idée distincte');
  });

  it('supprime les paragraphes longs strictement identiques sans toucher aux courts', () => {
    const repeated = 'Cette recherche examine les fondements institutionnels et juridiques de la réforme administrative, en confrontant les textes applicables, les pratiques observées et les analyses doctrinales afin de dégager une interprétation cohérente et documentée.';
    const result = deduplicateRepeatedParagraphs('Note courte.\n\n' + repeated + '\n\n' + repeated);
    expect(result.match(/Cette recherche examine/g)).toHaveLength(1);
    expect(result).toContain('Note courte.');
  });
});

describe('score de conformité du document', () => {
  it('reconnaît correctement le contenu de l’introduction pour les contrôles méthodologiques', () => {
    const parts = [
      { id: 'intro', title: 'INTRODUCTION GÉNÉRALE', weight: 50, kind: 'body' as const, completed: true, content: 'I. Méthodes de recherche\n\nII. Techniques documentaires' },
      { id: 'refs', title: 'BIBLIOGRAPHIE', weight: 10, kind: 'references' as const, completed: true, content: 'DUPONT, J. (2020). Droit constitutionnel. Paris : LGDJ.' },
      { id: 'final', title: 'Finalisation', weight: 5, kind: 'final' as const, completed: true, content: 'Relecture terminée' },
    ];
    expect(qualityScore(parts, 0, true)).toBe(100);
  });
});


describe('reprise et affichage des checkpoints', () => {
  it('affiche le contenu sauvegardé d’une rubrique inachevée après interruption', () => {
    const parts = [
      { id: 'intro', title: 'Introduction', weight: 30, content: 'Introduction complète.', completed: true, kind: 'body' as const },
      { id: 'chapter', title: 'Chapitre premier : Cadre', weight: 40, content: 'Premier paragraphe sauvegardé.\n\nDeuxième paragraphe sauvegardé.', completed: false, kind: 'body' as const },
    ];
    const blocks = documentBlocks(parts, '', 'Chapitre premier : Cadre');
    expect(blocks.some(block => block.text === 'Premier paragraphe sauvegardé.')).toBe(true);
    expect(blocks.some(block => block.text === 'Deuxième paragraphe sauvegardé.')).toBe(true);
  });

  it('affiche immédiatement une rubrique active avant son premier checkpoint', () => {
    const parts = [
      { id: 'chapter', title: 'Chapitre premier : Cadre', weight: 40, content: '', completed: false, kind: 'body' as const },
    ];
    const blocks = documentBlocks(parts, 'Premier paragraphe en cours de réception.', 'Chapitre premier : Cadre');
    expect(blocks.some(block => block.text === 'Chapitre premier : Cadre')).toBe(true);
    expect(blocks.some(block => block.text === 'Premier paragraphe en cours de réception.')).toBe(true);
  });

  it('ajoute seulement la partie nouvelle du flux au checkpoint visible', () => {
    const checkpoint = 'Texte déjà sauvegardé.';
    const fullStream = 'Texte déjà sauvegardé.\n\nSuite nouvellement reçue.';
    const parts = [
      { id: 'chapter', title: 'Chapitre premier : Cadre', weight: 40, content: checkpoint, streamCheckpoint: checkpoint, completed: false, kind: 'body' as const },
    ];
    const blocks = documentBlocks(parts, fullStream, 'Chapitre premier : Cadre');
    expect(blocks.filter(block => block.text === 'Texte déjà sauvegardé.')).toHaveLength(1);
    expect(blocks.some(block => block.text === 'Suite nouvellement reçue.')).toBe(true);
  });
});
