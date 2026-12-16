# BERSA-LM — procédure du premier entraînement réel

Branche de travail : `icon-512.png`  
Architecture cible : **GitHub = code et pilotage ; Supabase = données et résultats persistants.**

## 1. Répartition définitive

| Élément | Emplacement |
|---|---|
| Code, scripts, tests, workflows, paramètres versionnés et procédures | GitHub |
| Candidats de sources, décisions de droits, registre des versions et pointeur actif | Supabase PostgreSQL |
| Textes approuvés, lots JSONL, manifestes, empreintes, checkpoints par époque, tokenizer, shards de poids et rapports | Supabase Storage, bucket privé dédié |
| Calcul pendant une tâche | Runner GitHub Actions temporaire ou hôte de calcul réellement disponible |
| Secrets de connexion | Secrets d'environnement GitHub ou secrets du serveur, jamais dans le code |

Le bucket est sélectionné par `BERSA_AI_STORAGE_BUCKET`. Le serveur utilise `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` exclusivement côté serveur. Le bucket doit être privé, dédié à BERSA AI et distinct des buckets applicatifs `books` et `community`. Le chemin logique BERSA est préfixé par `bersa-ai/`.

**Aucune donnée de corpus, aucun poids, checkpoint ou rapport d'entraînement ne doit être committé dans GitHub.** Les artefacts GitHub Actions ne sont que des sorties temporaires de diagnostic/découverte, jamais le stockage canonique du modèle.

## 2. Sources et autorisation

1. Le workflow `.github/workflows/bersa-corpus-discovery.yml` interroge Crossref pour des métadonnées seulement et les enregistre directement dans le registre PostgreSQL Supabase via `bersa_sync_source_candidates`. Il ne publie plus de fichier JSONL dans les artefacts GitHub. Les notices restent des candidates en attente.
1 bis. Le workflow `.github/workflows/bersa-multi-provider-discovery.yml` lance une recherche web bornée dans les dix dossiers (jusqu’à 100 notices par dossier) à travers les moteurs et catalogues publics déjà intégrés à BERSA : Wikimedia, DuckDuckGo, Bing, Google/Google News, Crossref, OpenAlex, Open Library, Europe PMC, arXiv et GDELT, selon les résultats disponibles. Il synchronise uniquement les métadonnées dans Supabase via `bersa:corpus:discover-all-supabase`. Les résultats restent `rights_pending`, aucun texte intégral n’est téléchargé et zéro source n’est admise à l’entraînement par cette étape.
2. Depuis le Laboratoire technique BERSA, l’opérateur ouvre « Examen humain des droits des sources », charge les notices du dossier et examine chaque texte intégral ainsi que la preuve de licence ou d’autorisation : reproduction, extraction, adaptation, entraînement, attribution, usage commercial et juridiction. La route protégée `GET/POST /api/bersa-corpus-review` lit les notices et inscrit les décisions dans le registre ; le serveur utilise l’UUID de la session comme identifiant du réviseur. Une approbation exige une preuve documentée et la confirmation des usages commerciaux et dérivés. Ne jamais approuver sur la seule base d’un indice de licence Crossref.
3. Les candidats et les décisions sont enregistrés dans le registre Supabase. Les migrations `0021_bersa_ai_transactional_model_registry.sql`, `0022_bersa_ai_transactional_source_registry.sql` et `0023_bersa_ai_source_rights_review_ledger.sql` doivent être vérifiées dans le projet Supabase réel, dans cet ordre. La présence des fichiers SQL dans GitHub ne prouve pas leur application.
4. Un fichier JSONL ne s'autorise jamais lui-même. Seules les sources avec preuve actuelle et décision humaine approuvée sont préparées pour l'entraînement. Les droits sont revérifiés avant les époques et avant le test tenu à l'écart.
5. Les conversations privées, mémoires, fichiers personnels et travaux d'utilisateurs sont exclus sans consentement explicite et preuve conservée.

## 3. Import persistant du corpus dans Supabase

Consulter aussi le guide opérateur détaillé : [GUIDE_OPERATEUR_SOURCES_ET_IMPORT.md](./GUIDE_OPERATEUR_SOURCES_ET_IMPORT.md). Il précise le schéma JSONL exact, la vérification des sources, le calcul du candidat et les contrôles avant import.


Le point d'entrée serveur existant est `ingestBersaDossierJsonlToDedicatedStore(dossierId, chunks, options)`, dans `bersa-ai/model/dossier-jsonl-ingestion.server.ts`.

- `chunks` est un `AsyncIterable<string>` de fragments JSONL UTF-8.
- `options.storage` contient un `prefix` et un `corpusId` neuf et stable.
- Les options fixent les tailles de lots, les limites de lignes/records et l'exigence de provenance.
- Le stockage et le registre des droits sont imposés côté serveur : le caller ne peut pas injecter un stockage ni une preuve de droits.
- Les lots, manifestes et empreintes sont écrits dans le bucket Supabase dédié.

Contrôler le rapport d'import : nombres acceptés, rejetés, doublons, lots et empreintes. Le nombre de lignes lues n'est pas le nombre de textes admis.

### Import depuis le téléphone (route protégée)

Les routes `GET` et `POST /api/bersa-corpus-review` permettent à un opérateur autorisé de consulter les candidats et d’enregistrer une décision humaine ; les routes `GET` et `POST /api/bersa-corpus-import` permettent ensuite de vérifier son accès et d’envoyer un lot JSONL depuis l’interface du téléphone. `GET` vérifie la session Supabase et la présence de l'UUID dans la liste des opérateurs ; `POST` effectue l'import. Elles :

- vérifie le jeton de session Supabase auprès de Supabase Auth ;
- n'autorise que les identifiants listés dans `BERSA_TRAINING_OPERATOR_USER_IDS` (UUID utilisateurs séparés par des virgules) ;
- limite chaque requête à 5 Mio, 1 000 lignes non vides et 4,5 millions de caractères JSONL ;
- accepte uniquement les dix dossiers connus et un identifiant de corpus sûr ;
- relit les décisions de droits humaines dans PostgreSQL pour chaque source avant d'enregistrer les textes dans le bucket privé ;
- limite l'opérateur à trois imports par minute dans une instance Worker (limite locale à l'instance, pas un quota global distribué) ;
- ne démarre jamais l'entraînement.

Configurer `BERSA_TRAINING_OPERATOR_USER_IDS` comme variable serveur Cloudflare (UUID des comptes opérateurs, pas des noms ni adresses e-mail). Ne jamais exposer cette variable ou la clé service-role dans le navigateur. Les documents rejetés ne sont pas admis au corpus ; vérifier le rapport avant de lancer un entraînement. Pour construire le corpus pilote BERSA-MICRO, importez séparément les fichiers JSONL des dix dossiers en conservant exactement le même `corpusId` : le manifeste regroupe les lots par dossier sous cette génération de corpus. Un nouvel identifiant doit être créé pour une nouvelle génération complète du corpus. En cas d’interruption, réutilisez le même `corpusId` et le même contenu pour reprendre le dernier lot du dossier concerné ; ne remplacez jamais un lot déjà validé par un contenu différent. Chaque fichier reste soumis à la limite de 5 Mio par import.

Exemple de requête depuis un client authentifié (le jeton est celui de la session Supabase de l'opérateur) :

```http
POST /api/bersa-corpus-import
Authorization: Bearer <access_token_supabase>
Content-Type: application/json

{
  "dossierId": "science",
  "corpusId": "bersa-science-pilot-001",
  "jsonl": "{\\\"id\\\":...}\\n"
}
```

Le corps JSON doit être encodé normalement par le client ; l'exemple abrégé ci-dessus illustre seulement les champs attendus.

## 4. Premier entraînement et sauvegarde complète dans Supabase

Le point d'entrée serveur ajouté est `trainAndRegisterBersaCandidateOnDedicatedStore(options)`, dans `bersa-ai/model/stored-corpus-training.server.ts`.

Il enchaîne :
1. admission complète du corpus stocké et revalidation des droits actuels ;
2. préparation du tokenizer et des partitions train/validation/test ;
3. mesure mémoire réelle après tokenizer, avant allocation des poids ;
4. entraînement et checkpoints d'époque dans Supabase Storage ;
5. évaluation validation puis test tenu à l'écart ;
6. sérialisation du checkpoint final et export du tokenizer et des shards de poids ;
7. écriture du rapport agrégé et enregistrement du candidat dans le registre Supabase.

Paramètres obligatoires supplémentaires du chemin candidat :
- `maximumTokenizerArtifactBytes` : borne positive prudente ;
- `measureAvailableMemoryBytes` : fonction serveur qui mesure réellement la mémoire disponible du processus avant allocation des poids ;
- `training.checkpointPrefix` : préfixe neuf ;
- `candidate.versionId` et `candidate.artifactPrefix` : identifiants neufs et immuables.

La fonction renvoie `activationRequired: true`. Elle **n'active jamais automatiquement** le candidat. Une évaluation indépendante et une décision de promotion restent nécessaires.

## 5. Rôle de GitHub Actions et limites matérielles

GitHub Actions peut lire les scripts et paramètres versionnés, exécuter le code, puis envoyer les résultats directement dans Supabase Storage. Le runner est temporaire : son disque local disparaît après le job. C'est pourquoi le corpus et chaque checkpoint doivent être écrits dans Supabase au fil du traitement, pas à la fin seulement.

Le workflow de découverte Crossref reste limité aux métadonnées et utilise `.github/workflows/bersa-corpus-discovery.yml` avec `bersa:corpus:discover-crossref-supabase`. Le contrôle `bersa:supabase:preflight` vérifie en lecture seule le bucket privé et les RPC correspondant aux migrations 0021, 0022 et 0023 avant toute découverte ou tout entraînement. Un workflow distinct de lancement manuel existe maintenant : `.github/workflows/bersa-supabase-micro-training.yml`. Il utilise le profil BERSA-MICRO, un délai maximal de 60 minutes, un environnement GitHub `bersa-training` et les secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` et `BERSA_AI_STORAGE_BUCKET`. Il n'est jamais lancé automatiquement par un push. Il exige un identifiant de corpus déjà importé dans Supabase, un identifiant de version neuf et une confirmation humaine des droits. Le script `bersa-ai/scripts/run-supabase-micro-training.ts` impose le stockage Supabase pour le corpus et les sorties.

Un runner CPU ne devient pas un GPU. La mesure mémoire ne prouve ni le débit d'entraînement, ni la qualité du modèle, ni la faisabilité d'un grand profil. Le premier pilote doit commencer par BERSA-MICRO sur un corpus réel approuvé et un benchmark de durée.

## 6. Secrets et sécurité

Variables serveur attendues :
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — secret serveur uniquement
- `BERSA_AI_STORAGE_BUCKET` — nom du bucket privé dédié\n- `BERSA_TRAINING_OPERATOR_USER_IDS` — UUID Supabase des opérateurs autorisés à importer (Cloudflare uniquement)

Ne jamais mettre la clé service-role dans `VITE_*`, dans un commit, un artefact téléchargeable ou les logs. Ne pas lancer le workflow d'entraînement depuis une contribution externe non fiable. Ne pas appliquer de migration ni modifier les politiques de stockage sans autorisation explicite.

## 7. État vérifié au 16 décembre 2026

- Entraînement synthétique BERSA-MICRO : réussi sur deux exemples artificiels ; ce n'est pas un entraînement scientifique réel.
- Adaptateurs Supabase Storage, import JSONL et entraînement streaming : présents dans le dépôt.
- Le chemin candidat Supabase enregistre les checkpoints, le tokenizer, les shards, le manifeste, le rapport et la version candidate dans le stockage dédié. Le pilote MICRO utilise un seuil technique réduit pour vérifier le cycle de bout en bout ; il ne valide pas la couverture complète. L'objectif complet est de produire **10 000 exemples de prédiction du prochain token au total**, avec **au moins 1 000 exemples d'entraînement dans chacun des dix dossiers**. Ce sont des exemples générés, pas 10 000 documents ni 10 000 lignes de métadonnées. Le contrôle du parcours d'entraînement porte sur la partition `train` uniquement ; validation et test restent réservés à l'évaluation.
- Le contrôle de corpus séparé, le workflow de vérification en lecture seule, le guide JSONL et le chemin candidat Supabase sont présents sur la branche `icon-512.png`. Le commit `af711e7be0a2e72f9ae769cb6f81409647572668` a passé TypeScript, les tests automatisés, les tests conversationnels, les tests des modèles, le build de production et le contrôle d'indépendance des moteurs BERSA dans GitHub Actions.
- Le pipeline `retrieveAndExtractBersaDocument` sait extraire du texte vers une quarantaine logique, mais exige un transport réseau DNS/IP de confiance injecté ; aucun transport concret de production n'est confirmé dans ce dépôt et ce pipeline ne confère jamais de droits d'entraînement.
- La migration 0024 ajoute le registre des documents extraits en quarantaine. Elle n'est pas appliquée dans le projet Supabase vérifié ; elle ne doit pas être confondue avec les migrations 0021 à 0023 utilisées par les registres existants.
- Aucun corpus scientifique réel n'est confirmé comme approuvé et admis.
- Aucune exécution réelle du premier entraînement n'est confirmée.
- La configuration effective du bucket, l'application des migrations et les secrets du projet Supabase ne sont pas vérifiés depuis GitHub.

**Conclusion :** la destination durable des données et des résultats est Supabase ; GitHub conserve les instructions, les paramètres non secrets et le code d'exécution. Le lancement réel reste bloqué tant que bucket, migrations, corpus approuvé et capacité du runner ne sont pas vérifiés.

### Précontrôle du corpus réel avant le pilote

Le workflow d'entraînement exécute maintenant `bersa:supabase:corpus-preflight` après le contrôle du bucket et des migrations, avant toute allocation de tokenizer ou de poids. Ce contrôle en lecture seule :
- ouvre le manifeste du `corpusId` fourni ;
- relit les lots et contrôle les empreintes, les dix dossiers, le français, les partitions train/validation/test, l'attribution et les URL ;
- vérifie à nouveau chaque décision de droits contre le registre PostgreSQL courant ;
- arrête le workflow à la première anomalie, sans écrire de checkpoint, modèle ou autre artefact.

Commande manuelle équivalente, avec les secrets serveur et `BERSA_TRAINING_CORPUS_ID` définis :

```sh
bun run bersa:supabase:corpus-preflight
```

Le rapport ne contient que des compteurs et des états agrégés. Un succès signifie que le corpus satisfait les seuils techniques du pilote MICRO ; il ne constitue pas une validation scientifique de la qualité ou de la représentativité du corpus.

### Vérifier le corpus séparément, sans lancer l'entraînement

Un workflow manuel indépendant est disponible dans GitHub Actions : **« BERSA — Vérifier le corpus réel (sans entraînement) »** (`.github/workflows/bersa-corpus-readiness.yml`). Il demande uniquement le `corpus_id`, vérifie le bucket et les migrations, puis audite le manifeste, les lots, les partitions, les langues et le registre des droits en lecture seule. Il ne crée ni poids, ni tokenizer, ni checkpoint et ne modifie aucune version du modèle.

Ordre recommandé :
1. Exécuter d'abord ce contrôle indépendant et corriger les anomalies du corpus.
2. Ne lancer « BERSA — Entraînement pilote MICRO » qu'après un résultat réussi et une validation humaine des droits.
3. Examiner les métriques de validation et de test du candidat ; son activation reste une décision distincte et n'est jamais automatique.

Ce contrôle technique ne remplace ni l'expertise scientifique, ni une revue juridique des licences, ni l'évaluation indépendante du modèle.

### Format exact du fichier JSONL à importer depuis le téléphone

Préparer un fichier UTF-8 avec l'extension `.jsonl`. **Une ligne = un document JSON**, sans tableau englobant. Le dossier est choisi dans l'interface d'import ; ne pas le déduire du texte ni le fournir comme autorité dans le fichier.

Exemple de structure (valeurs fictives de démonstration, à remplacer par les métadonnées réelles d'une source déjà examinée) :

```json
{"id":"science-doc-0001","title":"Titre réel du document","text":"Texte intégral dont l'utilisation pour l'entraînement a été vérifiée et autorisée.","language":"fr","authorization":"cc-by","includeInTraining":true,"sourceUrl":"https://example.org/document","candidateId":"REMPLACER_PAR_LES_64_CARACTERES_SHA256_DU_CANDIDAT","attribution":"Auteur, titre, éditeur, année et référence de licence"}
```

Règles impératives :
- Remplacer toutes les valeurs de démonstration ; ne jamais importer `example.org` ou un faux identifiant candidat.
- `candidateId` doit être l'identifiant SHA-256 de la source candidate enregistrée dans Supabase pour le dossier choisi. Le serveur consulte lui-même le registre PostgreSQL : le JSONL ne peut pas accorder de droits.
- `authorization` doit correspondre exactement à la décision actuelle du registre. Une licence annoncée par une page web ou une URL seule ne suffit pas.
- `includeInTraining` doit être `true` pour un document proposé à l'entraînement ; l'approbation reste soumise à la décision actuelle du registre.
- Le texte doit être complet, correctement attribué, non corrompu et dans la limite configurée. Respecter les conditions de redistribution et d'usage commercial et dérivé.
- Ne pas ajouter de conversations privées, de données personnelles sensibles, de documents confidentiels ou de textes sans autorisation.

L'interface d'import actuelle accepte un fichier JSONL d'au plus 5 Mio par envoi. Importer séparément les dix dossiers, en réutilisant le même `corpusId` pour constituer une génération de corpus complète. Après chaque import, contrôler les nombres acceptés/rejetés ; puis lancer le workflow de vérification en lecture seule. L'import n'entraîne jamais le modèle.

## 8. Exécution depuis GitHub sur téléphone — ordre exact

Aucune commande locale ni installation sur le téléphone n'est nécessaire pour piloter les workflows. Le téléphone sert à préparer et importer les fichiers JSONL ; GitHub Actions fournit le calcul temporaire.

1. Dans le dépôt GitHub, ouvrir **Settings → Environments** et vérifier l'environnement `bersa-training`. Ajouter les trois secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` et `BERSA_AI_STORAGE_BUCKET`. Le nom du bucket doit correspondre à un bucket Supabase déjà créé, privé et dédié. Ne jamais coller ces valeurs dans une issue, un commit ou un chat.
2. Dans Supabase, vérifier que les migrations 0021, 0022 et 0023 sont réellement appliquées et que le bucket privé existe. La CI GitHub ne peut pas les appliquer à ta place.
3. Dans Cloudflare, configurer côté serveur `BERSA_TRAINING_OPERATOR_USER_IDS` avec l'UUID du compte Supabase autorisé à importer. Seul cet opérateur peut accéder au panneau d'import.
4. Dans l'application BERSA, ouvrir le Laboratoire technique, faire examiner les candidats et enregistrer les décisions humaines avec les preuves requises. Une liste de résultats web ne constitue pas une autorisation.
5. Préparer puis importer les dix fichiers JSONL sous un même `corpusId`. Conserver les rapports d'import et corriger les rejets.
6. Dans GitHub → **Actions**, sélectionner **BERSA — Vérifier le corpus réel (sans entraînement)**, choisir **Run workflow**, saisir le `corpus_id` exact et lancer. Lire le résumé du job. En cas d'échec, ne pas lancer le pilote.
7. Seulement après réussite du précontrôle, sélectionner **BERSA — Entraînement pilote MICRO (Supabase)**. Fournir un `version_id` inédit, confirmer les droits après examen effectif, garder les valeurs de pilote prudentes et lancer manuellement.
8. Examiner le rapport, le test tenu à l'écart, les journaux et les artefacts persistés dans Supabase. Le statut candidat n'est pas un statut actif ; aucune activation automatique n'est prévue.

### Ce que le succès du pilote prouvera — et ne prouvera pas

Le pilote prouvera que le pipeline peut lire un corpus approuvé, entraîner un petit candidat sur le runner temporaire et sauvegarder les résultats dans Supabase. Il ne prouvera pas que BERSA-LM est déjà un modèle généraliste, qu'il rivalise avec les grands modèles, qu'il possède une connaissance complète du droit congolais ou qu'il peut être entraîné à grande échelle sans GPU. Pour cela, il faudra augmenter fortement le corpus, établir des évaluations indépendantes et disposer d'une capacité de calcul adaptée.

### Valeurs prudentes du premier lancement MICRO

Le formulaire GitHub propose les valeurs initiales suivantes, qui sont aussi les plafonds du pilote :

- **Époques :** 1 par défaut, maximum 3.
- **Exemples d'entraînement par époque :** 128 par défaut, maximum 512.
- **Tokenizer :** 8 Mio par défaut, maximum 16 Mio.
- **Durée du job :** 60 minutes au maximum.
- **Profil :** `BERSA-MICRO`, sans activation automatique.

Garder les valeurs par défaut au premier essai. Le pilote doit d'abord mesurer le temps réel, la mémoire utilisée, la stabilité des checkpoints et les métriques sur validation/test. Ne pas augmenter les plafonds pour tenter de compenser un corpus trop petit.

Attention à la séparation des données : les documents provenant de la même URL canonique sont affectés à la même partition afin d'éviter une fuite entre entraînement, validation et test. Le précontrôle exige au moins un exemple dans chacune des trois partitions au total. Il est donc possible qu'un corpus contenant seulement un document par dossier soit refusé si la répartition déterministe ne remplit pas les trois partitions. Ajouter des documents issus de sources distinctes et autorisées, puis relancer le contrôle ; ne jamais déplacer manuellement un document entre partitions pour forcer le succès.
