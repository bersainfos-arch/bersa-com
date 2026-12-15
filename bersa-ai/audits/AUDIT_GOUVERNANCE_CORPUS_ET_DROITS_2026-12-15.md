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

### 4.1 Traçabilité de la preuve de revue

**Correction ajoutée :** la structure `rightsReview` est désormais propagée depuis l'approbation humaine vers les enregistrements préparés. Des tests vérifient la conservation des éléments structurés de la décision. La correction a été couverte par la CI réussie du commit `343837b` après correction du test de type union.

### 4.2 Vérification de licence limitée

Le vérificateur lit des métadonnées HTML et des liens déclarés. Il ne peut pas prouver à lui seul que la licence s'applique au texte intégral, aux figures, aux annexes, aux contributions de tiers ou à la version consultée. Les conditions d'utilisation du site, exceptions locales, droits voisins et restrictions propres à l'éditeur nécessitent une vérification humaine documentée. La détection automatique doit rester un indice, jamais une conclusion juridique.

### 4.3 Sécurité réseau à renforcer

Le vérificateur rejette les littéraux IP IPv4/IPv6, y compris plusieurs formes IPv4 alternatives, les domaines locaux/réservés et revalide chaque redirection. Il ne peut pas contrôler lui-même l'adresse IP résolue au moment de la connexion. **Correction de sûreté :** il n'utilise plus le `fetch` global par défaut ; sans transport sortant explicitement injecté, il refuse la récupération. Aucun transport d'egress contrôlé avec validation DNS/IP à la connexion n'est actuellement configuré ou démontré. La collecte reste donc fermée.

### 4.4 Contrôle d'accès au stockage de revue

**Migration préparée :** `drizzle/migrations/0020_bersa_ai_private_artifacts.sql` crée un bucket distinct `bersa-ai-private-artifacts`, non public, et une politique RLS restrictive qui interdit l'accès aux rôles navigateur `anon` et `authenticated`, y compris si une politique permissive générale est ajoutée ultérieurement. Le journal Drizzle est enregistré.

**Limite :** la migration n'a pas été appliquée au projet Supabase. Aucun bucket réel, compte de service serveur, contrôle d'accès en production ni séparation des rôles réviseur/administrateur n'a été vérifié. L'adaptateur Supabase reste une interface injectée, pas une preuve de provisionnement.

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


## 7. Mise à jour technique — 15 décembre 2026

- La CI du commit `a22220d` a validé les tests du modèle et le build après correction de l'expression IPv4 et des données de test.
- La protection SSRF a ensuite été renforcée pour échouer en mode fermé lorsqu'aucun transport réseau contrôlé n'est fourni.
- L'adaptateur Supabase d'artefacts utilise désormais `upsert: false` : une clé existante ne peut pas être remplacée silencieusement. Un test dédié vérifie le refus d'écrasement ; les versions doivent employer des préfixes immuables distincts.
- La CI du commit `bba51ab` a terminé avec succès : TypeScript, tests automatisés, tests conversationnels, tests du modèle/entraînement, build de production et verrouillage Workers AI.
- La surveillance BERSA AI du même commit a également terminé avec succès. Il s'agit de vérifications automatisées, pas d'une validation de stockage Supabase réel ni d'un déploiement.
- La migration de stockage privé est toujours uniquement dans le dépôt ; l'étape d'application a été ignorée dans la CI car elle exige une autorisation explicite.
- Aucun accès réseau réel contrôlé, stockage privé en production, corpus réel, poids entraînés ou entraînement n'a été activé.
