# Dossiers d'entraînement BERSA-LM

Cette arborescence organise la constitution du corpus de BERSA-LM par domaines. Chaque dossier accueille des données documentées et explicitement autorisées.

## Organisation

- `01-general/` — **Langue générale et raisonnement** : Dialogue, compréhension, rédaction, explication et raisonnement transversal.
- `02-education/` — **Éducation et pédagogie** : Didactique, apprentissage, programmes, formation et alphabétisation.
- `03-sciences/` — **Sciences fondamentales** : Physique, chimie, biologie, sciences de la Terre et méthode scientifique.
- `04-mathematiques/` — **Mathématiques et statistiques** : Arithmétique, algèbre, géométrie, probabilités et statistiques.
- `05-droit-gouvernance/` — **Droit et gouvernance** : Droit congolais, OHADA, droit comparé, institutions et administration publique.
- `06-histoire-cultures/` — **Histoire et cultures** : Histoire africaine, patrimoine, langues, sociétés et cultures.
- `07-technologies-numerique/` — **Technologies et numérique** : Informatique, programmation, ingénierie, données et intelligence artificielle.
- `08-economie-developpement/` — **Économie et développement** : Économie, entrepreneuriat, finances publiques, agriculture et développement.
- `09-sante/` — **Santé et sciences de la vie** : Sciences biomédicales et connaissances sanitaires générales validées.
- `10-environnement/` — **Environnement et agriculture** : Biodiversité, climat, ressources naturelles et systèmes agricoles.

## Format attendu des futurs corpus

Chaque enregistrement devra contenir au minimum : identifiant stable, titre, texte intégral, langue (code ISO court), statut d'autorisation, provenance, attribution et accord explicite d'inclusion. Le format cible est JSONL, un document par ligne.

## Règles non négociables

- N'importer que des contenus du domaine public, sous licence compatible (CC0, CC BY, CC BY-SA) ou expressément autorisés par leur titulaire.
- Rejeter les contenus dont les droits sont inconnus ou restreints.
- Ne jamais intégrer des données personnelles sensibles, secrets, dossiers confidentiels ou documents privés sans autorisation valable.
- Conserver la source et l'attribution pour chaque document.
- Dédupliquer globalement entre dossiers afin d'éviter qu'un même texte se retrouve dans l'entraînement et l'évaluation.
- Constituer les ensembles train, validation et test avant l'entraînement; ne jamais apprendre le tokenizer sur validation/test.
- Les dossiers sont des sources spécialisées d'un **modèle linguistique partagé**, et non dix modèles indépendants.

## Commande d'orchestration

L'API `trainBersaFromDossiers` dans `bersa-ai/model/training-dossiers.ts` regroupe les données validées et entraîne un seul modèle commun. Le registre des dossiers est défini dans `BERSA_TRAINING_DOSSIERS`.

## État actuel

L'architecture des dossiers et l'orchestration logicielle sont préparées. Aucun corpus réel n'est fourni dans ce dépôt et aucun entraînement du modèle 111M n'a été lancé. Il faut d'abord constituer et vérifier les corpus, puis exécuter les essais sur un modèle de petite taille avant d'engager le calcul du modèle cible.

## Import JSONL

Le module sans dépendance de système de fichiers `bersa-ai/model/dossier-jsonl.ts` expose :

- `importBersaDossierJsonl(dossierId, contenu)` pour importer un dossier ;
- `importBersaDossierJsonlBatch({ science: contenu, education: contenu })` pour importer plusieurs dossiers et contrôler l'unicité globale des identifiants.

Exemple d'une ligne JSONL (une seule ligne par document) :

```json
{"id":"science-0001","title":"Titre du document","text":"Texte autorisé de longueur suffisante...","language":"fr","authorization":"cc-by","sourceUrl":"https://exemple.org/document","attribution":"Auteur, titre, licence CC BY","includeInTraining":true}
```

Valeurs possibles pour `authorization` : `public-domain`, `cc0`, `cc-by`, `cc-by-sa`, `user-authorized`, `unknown`, `restricted`. Pour `user-authorized`, ajouter `"userConsent":true`. Les valeurs `unknown` et `restricted`, ou l'absence de consentement, seront refusées par la préparation du corpus en aval. L'importateur ne certifie pas lui-même une licence : la vérification des droits reste une étape humaine obligatoire.

Les limites d'importation peuvent être ajustées via `maxLineCharacters` et `maxRecords`. Le parseur ne lit aucun fichier local et ne déclenche aucun entraînement ; il prépare les données à transmettre au pipeline existant.

## Objectif de volume d'entraînement

La cible demandée pour la première couverture complète est de **10 000 exemples générés de prédiction du prochain token au total**, répartis entre les dix dossiers, soit **au moins 1 000 exemples par dossier**. Il s'agit du nombre d'exemples d'entraînement générés à partir des textes, et non du nombre de documents, de sources candidates ou de lignes de métadonnées.

Le contrôle correspondant est `assertBersaGeneratedAsyncExampleCoverage` dans `bersa-ai/model/training-example-coverage.ts`, appelé par le parcours d'entraînement Supabase avant l'allocation des poids. Il compte exclusivement les exemples de la partition **train** et bloque la préparation si le total ou le minimum d'un dossier n'est pas atteint. Les partitions validation et test restent strictement réservées à l'évaluation et ne peuvent pas compenser un manque d'exemples d'entraînement.

Les documents sources nécessaires pour produire ces exemples sont un volume distinct : ils doivent être collectés, dédupliqués, validés et autorisés individuellement. Il n'existe donc aucune exigence de 10 001 documents par dossier ni de 100 010 documents au total.

**Important :** le dépôt ne contient pas encore les 10 000 exemples réels validés. Aucun texte fictif, doublon, ligne vide ou fichier de remplissage ne sera généré pour atteindre artificiellement l'objectif. Les documents sources doivent être collectés ou fournis avec leurs droits et attributions vérifiables.
