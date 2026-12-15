# Audit de gouvernance du corpus et des droits — 15 décembre 2026

Branche contrôlée : `icon-512.png`.

## 1. Objet et limites

Cet audit porte sur les mécanismes logiciels de découverte, vérification des droits, extraction, revue humaine, admission et préparation du corpus BERSA-LM. Il ne constitue pas un avis juridique sur une publication déterminée et ne prouve pas qu'un corpus réel a été collecté ou autorisé.

Aucun téléchargement de corpus, aucune extraction massive, aucune admission de document et aucun entraînement n'ont été lancés pendant cet audit.

## 2. Composants effectivement présents

- `model/dossier-source-discovery.ts` : dix dossiers thématiques ; la découverte ne retourne que des candidats bibliographiques, marqués `candidate_only`, droits `not_assessed`, texte non récupéré et `trainingEligible: false`.
- `model/source-candidate-verification.ts` : récupération HTML bornée, lecture des métadonnées et des licences déclarées, limites de taille/délai/redirections et refus de plusieurs adresses privées. Le résultat demeure `trainingAuthorization: unknown` et `trainingEligible: false`.
- `model/dossier-document-extraction.ts` : extraction de formats textuels pris en charge, avec état d'extraction et avertissements.
- `model/source-review-store.ts` : conservation d'une fiche de revue en attente ; décision humaine explicite, avec preuve et confirmation des usages commercial et dérivé ; décision immuable dans le parcours prévu.
- `model/approved-review-admission.ts` : refuse les fiches en attente/rejetées et exige une approbation humaine, une langue explicite et les confirmations requises.
- `src/corpus-preparation.ts` : refuse l'inclusion non autorisée, les droits inconnus/restreints, l'absence d'attribution, les textes trop courts et les langues invalides ; dédoublonnage et séparation train/validation/test.
- `model/dossier-jsonl-ingestion.ts` : ingestion par lots, avec URL de source exigée par défaut, préparation, dédoublonnage persistant et manifeste de lots.

## 3. Résultats positifs

1. Une recherche Internet n'est pas considérée comme une licence.
2. La disponibilité publique d'une page n'accorde pas automatiquement un droit d'entraînement.
3. La vérification automatisée d'une licence ne rend jamais le document éligible à elle seule.
4. Le parcours de revue exige une décision humaine explicite avant admission.
5. Les textes personnels et conversations ne sont pas collectés automatiquement par ces modules.
6. La préparation conserve l'URL source, l'attribution, la langue, le dossier, l'autorisation déclarée et l'empreinte du texte ; les ensembles sont séparés.

## 4. Anomalies et points à corriger avant toute admission réelle

### 4.1 Perte de la preuve de revue lors de l'admission

La fiche de revue persistée contient notamment l'identifiant du réviseur, la date de décision, l'autorisation retenue, l'URL de preuve et sa description. En revanche, `approvedBersaReviewToCorpusInput` ne transmet vers `CorpusInputRecord` que l'autorisation, l'URL de la source et une attribution textuelle. Le type `PreparedCorpusRecord` ne conserve pas les champs structurés de la décision humaine.

**Risque :** la traçabilité juridique détaillée peut être perdue entre la file de revue et le corpus préparé. Il faut propager une structure `rightsReview` (identifiant de revue, réviseur, date, fondement, URL et description de la preuve, juridiction si applicable) jusqu'au manifeste/stockage des enregistrements préparés, puis tester le cycle complet.

### 4.2 Vérification de licence limitée

Le vérificateur lit des métadonnées HTML et des liens déclarés. Il ne peut pas prouver à lui seul que la licence s'applique au texte intégral, aux figures, aux annexes, aux contributions de tiers ou à la version consultée. Les conditions d'utilisation du site, exceptions locales, droits voisins et restrictions propres à l'éditeur nécessitent une vérification humaine documentée. La détection automatique doit rester un indice, jamais une conclusion juridique.

### 4.3 Sécurité réseau à renforcer

Le vérificateur bloque plusieurs formes d'adresses privées et revalide les redirections. Cette protection par nom d'hôte ne démontre toutefois pas une protection complète contre les résolutions DNS vers des adresses privées ou les scénarios de DNS rebinding. Avant d'activer une collecte à grande échelle, l'accès sortant doit passer par une politique réseau contrôlant l'adresse IP réellement résolue et chaque redirection.

### 4.4 Contrôle d'accès au stockage de revue

Le code de revue utilise l'interface générique `BersaArtifactStore`. Cet audit ne confirme ni un stockage de production privé, ni des politiques d'accès effectives, ni une séparation des rôles réviseur/administrateur. Aucun document source réel ne doit être persisté dans un stockage public ou accessible sans contrôle d'accès.

### 4.5 Corpus de production absent

La documentation du modèle indique explicitement qu'aucun corpus réel ni poids entraînés ne sont fournis. Les recherches de fichiers et manifestes de corpus dans la branche n'ont pas permis d'identifier un corpus de production versionné. Les tests utilisent des données synthétiques et ne constituent pas un corpus autorisé.

## 5. Décision

**Audit du code de gouvernance : terminé. Admission d'un corpus réel : non autorisée à ce stade.**

Avant de charger le premier document réel, il faut :
- propager et tester la preuve de revue structurée jusqu'au corpus préparé ;
- renforcer la défense SSRF au niveau réseau ;
- confirmer un stockage privé avec contrôle d'accès et séparation des rôles ;
- faire examiner individuellement les licences et conditions d'utilisation des sources retenues ;
- obtenir des documents dont les droits couvrent explicitement les usages prévus, notamment l'entraînement, les adaptations et l'exploitation commerciale éventuelle ;
- conserver un registre de provenance et une procédure de retrait/correction.

Aucun document n'est déclaré autorisé par cet audit. Aucun corpus réel, tokenizer final ou poids entraînés n'est créé. L'étape de génération reste également bloquée par l'absence de capacité de calcul conforme, telle que documentée dans la décision d'architecture.

## 6. Fichiers examinés

- `bersa-ai/model/dossier-source-discovery.ts`
- `bersa-ai/model/source-candidate-verification.ts`
- `bersa-ai/model/dossier-document-extraction.ts`
- `bersa-ai/model/source-review-store.ts`
- `bersa-ai/model/approved-review-admission.ts`
- `bersa-ai/src/corpus-preparation.ts`
- `bersa-ai/model/dossier-jsonl-ingestion.ts`
- `bersa-ai/model/artifact-store.ts`
- `bersa-ai/model/README.md`
