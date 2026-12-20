# BERSA-LM — procédure du premier entraînement réel

Branche de travail : `icon-512.png`  
Architecture cible : **GitHub = code et pilotage ; Supabase = données et résultats persistants.**

## 1. Répartition définitive

| Élément | Emplacement |
|---|---|
| Code, scripts, tests, workflows, paramètres versionnés et procédures | GitHub |
| Candidats de sources, registre des versions et pointeur actif | Supabase PostgreSQL |
| Textes techniquement validés, lots JSONL, manifestes, empreintes, checkpoints par époque, tokenizer, shards de poids et rapports | Supabase Storage, bucket privé dédié |
| Calcul pendant une tâche | Runner GitHub Actions temporaire ou hôte de calcul réellement disponible |
| Secrets de connexion | Secrets d'environnement GitHub ou secrets du serveur, jamais dans le code |

Le bucket privé déjà créé et vérifié est `bersa-lm-storage`. Le code l'utilise par défaut ; `BERSA_AI_STORAGE_BUCKET` reste un remplacement facultatif. Le serveur utilise `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` exclusivement côté serveur. Le bucket doit rester privé et distinct des buckets applicatifs `books` et `community`. Le chemin logique des artefacts est préfixé par `bersa-ai/`.

**Aucune donnée de corpus, aucun poids, checkpoint ou rapport d'entraînement ne doit être committé dans GitHub.** Les artefacts GitHub Actions ne sont que des sorties temporaires de diagnostic/découverte, jamais le stockage canonique du modèle.

## 2. Sources, provenance et admission technique

1. Les workflows de découverte recherchent des notices et les enregistrent dans Supabase. Une notice seule n'est jamais un texte d'entraînement.
2. Depuis le Laboratoire BERSA, ouvrir la source originale et récupérer le document ou son fichier intégral lorsque le fournisseur le permet.
3. Conserver le document dans la quarantaine privée via `POST /api/bersa-corpus-document-quarantine`. Le serveur conserve l'original, l'extrait, les métadonnées disponibles et les empreintes.
4. La validation technique vérifie l'intégrité du fichier original et du texte, les empreintes SHA-256, le chemin privé, la qualité minimale de l'extraction et les indicateurs OCR. Les pages CAPTCHA, vérification humaine, connexion et accès refusé sont exclues.
5. L'import ne réclame pas de registre juridique, de preuve de licence ou de revue humaine comme condition technique. Les métadonnées d'autorisation héritées restent facultatives et peuvent être conservées lorsqu'elles existent. L'opérateur demeure responsable de n'utiliser que des contenus dont l'utilisation par BERSA est légalement permise.
6. Les conversations privées, mémoires, fichiers personnels et travaux d'utilisateurs restent exclus sauf consentement explicite et traitement approprié.

## 3. Import persistant du corpus dans Supabase

Le point d'entrée serveur est `ingestBersaDossierJsonlToDedicatedStore(dossierId, chunks, options)`, dans `bersa-ai/model/dossier-jsonl-ingestion.server.ts`.

- `chunks` est un `AsyncIterable<string>` de fragments JSONL UTF-8.
- Chaque ligne doit référencer `quarantineDocumentId`, `candidateId`, `sourceUrl`, le texte exact et les métadonnées bibliographiques disponibles.
- La route `POST /api/bersa-corpus-import` relit le document privé, compare son dossier, son identifiant, son URL et son texte puis recalcule SHA-256.
- Les documents doivent être techniquement éligibles dans la quarantaine. Une décision ou preuve juridique n'est pas demandée par cette admission.
- Les lots, manifestes et empreintes sont écrits dans le bucket Supabase privé dédié.
- Le rapport d'import distingue les acceptations, rejets, doublons et lots.

Un fichier JSONL ne peut pas s'auto-déclarer fiable : la correspondance avec le document original de la quarantaine est vérifiée côté serveur. Le texte envoyé doit être strictement identique au texte conservé.

## 4. Préflight, entraînement et sauvegarde

Le workflow de préparation `.github/workflows/bersa-corpus-readiness.yml` lit le corpus réel sans démarrer l'entraînement. Il vérifie les manifestes, les lots, la provenance, les dossiers, les langues, les partitions train/validation/test, le tokenizer et le nombre d'exemples réellement générés.

Le workflow manuel `.github/workflows/bersa-supabase-micro-training.yml` utilise le profil BERSA-MICRO. Le pilote utilise les partitions train, validation et test au niveau des documents. Si validation ou test manque, il peut réaffecter un groupe complet d'URL source depuis train, seulement si chaque dossier conserve au moins une source d'entraînement ; chaque réaffectation est rapportée et le corpus durable n'est pas modifié. Un document et une même URL source restent dans une seule partition afin d'éviter les fuites entre entraînement et évaluation ; aucun texte n'est artificiellement découpé entre les trois. Les trois partitions doivent fournir des exemples réels. Tous les exemples de la partition train sont consommés à chaque époque : aucun plafond global ou par époque ne tronque le corpus. Le trainer lit les exemples un par un et conserve les checkpoints, le tokenizer, les poids et les rapports dans le stockage privé Supabase. Ce pilote vérifie le fonctionnement du pipeline, pas la qualité ni la représentativité scientifique du modèle. Le candidat n'est jamais activé automatiquement.

Aucun entraînement réel n'est déclaré tant qu'un workflow de formation n'a pas terminé avec succès et qu'une version candidate n'apparaît pas dans le registre Supabase. Le runner GitHub est temporaire ; les données et artefacts canoniques restent dans Supabase Storage.

## 5. Rôle de GitHub Actions et limites matérielles

GitHub Actions peut lire les scripts et paramètres versionnés, exécuter le code, puis envoyer les résultats directement dans Supabase Storage. Le runner est temporaire : son disque local disparaît après le job. C'est pourquoi le corpus et chaque checkpoint doivent être écrits dans Supabase au fil du traitement, pas à la fin seulement.

Le workflow de découverte Crossref reste limité aux métadonnées et utilise `.github/workflows/bersa-corpus-discovery.yml` avec `bersa:corpus:discover-crossref-supabase`. Le contrôle `bersa:supabase:preflight` vérifie en lecture seule le bucket privé et les RPC des migrations 0021 et 0022. Le workflow manuel `.github/workflows/bersa-supabase-micro-training.yml` utilise le profil BERSA-MICRO, un délai maximal de 60 minutes, l'environnement GitHub `bersa-training` et les secrets `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`. Le bucket `bersa-lm-storage` est sélectionné automatiquement. Il n'est jamais lancé automatiquement par un push. Il exige un corpus déjà préparé et un identifiant de version neuf ; aucune décision, preuve ou analyse de licence n'est demandée par le pipeline. Le script `bersa-ai/scripts/run-supabase-micro-training.ts` conserve le corpus et les sorties dans Supabase.

Un runner CPU ne devient pas un GPU. La mesure mémoire ne prouve ni le débit d'entraînement, ni la qualité du modèle, ni la faisabilité d'un grand profil. Le premier pilote doit commencer par BERSA-MICRO sur un corpus réel techniquement validé et un benchmark de durée.

## 6. Secrets et sécurité

Variables serveur attendues :
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — secret serveur uniquement
- `BERSA_AI_STORAGE_BUCKET` — remplacement facultatif du bucket par défaut `bersa-lm-storage`
- `BERSA_TRAINING_OPERATOR_USER_IDS` — UUID Supabase des opérateurs autorisés à importer (Cloudflare uniquement)

Ne jamais mettre la clé service-role dans `VITE_*`, dans un commit, un artefact téléchargeable ou les logs. Ne pas lancer le workflow d'entraînement depuis une contribution externe non fiable. Ne pas appliquer de migration ni modifier les politiques de stockage sans autorisation explicite.

## 7. État vérifié au 20 décembre 2026

- Entraînement synthétique BERSA-MICRO : réussi sur deux exemples artificiels ; ce n'est pas un entraînement scientifique réel.
- Adaptateurs Supabase Storage, import JSONL et entraînement streaming : présents dans le dépôt.
- Le chemin candidat Supabase enregistre les checkpoints, le tokenizer, les shards, le manifeste, le rapport et la version candidate dans le stockage dédié. Le pilote MICRO utilise un seuil technique réduit pour vérifier le cycle de bout en bout ; il ne valide pas la couverture complète. L'objectif complet est de produire **10 000 exemples de prédiction du prochain token au total**, avec **au moins 1 000 exemples d'entraînement dans chacun des dix dossiers**. Ce sont des exemples générés, pas 10 000 documents ni 10 000 lignes de métadonnées. Le contrôle du parcours d'entraînement porte sur la partition `train` uniquement ; validation et test restent réservés à l'évaluation.
- Le contrôle de corpus séparé, le workflow de vérification en lecture seule, le guide JSONL et le chemin candidat Supabase sont présents sur la branche `icon-512.png`. Le commit `af711e7be0a2e72f9ae769cb6f81409647572668` a passé TypeScript, les tests automatisés, les tests conversationnels, les tests des modèles, le build de production et le contrôle d'indépendance des moteurs BERSA dans GitHub Actions.
- Le pipeline `retrieveAndExtractBersaDocument` sait extraire du texte vers une quarantaine logique, mais exige un transport réseau DNS/IP de confiance injecté ; aucun transport concret de production n'est confirmé dans ce dépôt et ce pipeline ne confère jamais de droits d'entraînement.
- La migration 0024 ajoute le registre des documents extraits en quarantaine. Elle n'est pas appliquée dans le projet Supabase vérifié ; elle ne doit pas être confondue avec les migrations 0021 à 0023 utilisées par les registres existants.
- La base contient 28 documents en quarantaine : 18 ont les indicateurs techniques de base pour être soumis à la vérification finale, 8 ont un texte trop court et 2 ont une extraction OCR partielle.
- Aucun document n'est encore marqué admissible à l'entraînement ; la vérification technique finale depuis l'application reste à effectuer.
- Aucun entraînement réel ni aucune version de modèle BERSA-LM n'est confirmé.
- Le Worker Cloudflare répond, mais le moteur privé BERSA renvoie HTTP 503 et n'est pas raccordé ; la génération réelle est donc indisponible.

**Conclusion :** la destination durable des données et des résultats est Supabase ; GitHub conserve les instructions, les paramètres non secrets et le code d'exécution. Le lancement réel reste bloqué tant que bucket, migrations, corpus techniquement prêt et capacité du runner ne sont pas vérifiés.

### Précontrôle du corpus réel avant le pilote

Le workflow d'entraînement exécute maintenant `bersa:supabase:corpus-preflight` après le contrôle du bucket et des migrations, avant toute allocation de tokenizer ou de poids. Ce contrôle en lecture seule :
- ouvre le manifeste du `corpusId` fourni ;
- relit les lots et contrôle les empreintes, les dix dossiers, le français, les partitions train/validation/test, l'attribution et les URL ;
- vérifie à nouveau l'identité du document, son texte, son URL source et ses empreintes ;
- arrête le workflow à la première anomalie, sans écrire de checkpoint, modèle ou autre artefact.

Commande manuelle équivalente, avec les secrets serveur et `BERSA_TRAINING_CORPUS_ID` définis :

```sh
bun run bersa:supabase:corpus-preflight
```

Le rapport ne contient que des compteurs et des états agrégés. Un succès signifie que le corpus satisfait les seuils techniques du pilote MICRO ; il ne constitue pas une validation scientifique de la qualité ou de la représentativité du corpus.

### Vérifier le corpus séparément, sans lancer l'entraînement

Un workflow manuel indépendant est disponible dans GitHub Actions : **« BERSA — Vérifier le corpus réel (sans entraînement) »** (`.github/workflows/bersa-corpus-readiness.yml`). Il demande uniquement le `corpus_id`, vérifie le bucket et les migrations, puis audite le manifeste, les lots, les partitions, les langues, la provenance et les empreintes en lecture seule. Il ne crée ni poids, ni tokenizer, ni checkpoint et ne modifie aucune version du modèle.

Ordre recommandé :
1. Exécuter d'abord ce contrôle indépendant et corriger les anomalies du corpus.
2. Ne lancer « BERSA — Entraînement pilote MICRO » qu'après un résultat technique réussi.
3. Examiner les métriques de validation et de test du candidat ; son activation reste une décision distincte et n'est jamais automatique.

Ce contrôle technique ne démontre pas la qualité scientifique, la représentativité du corpus ni les performances du modèle. La provenance des sources est conservée ; les restrictions d'accès des sites et documents ne sont jamais contournées.

### Format exact du fichier JSONL à importer depuis le téléphone

Préparer un fichier UTF-8 avec l'extension `.jsonl`. **Une ligne = un document JSON**, sans tableau englobant. Le dossier est choisi dans l'interface d'import ; ne pas le déduire du texte ni le fournir comme autorité dans le fichier.

Exemple de structure (valeurs fictives de démonstration, à remplacer par les métadonnées réelles d'un document conservé en quarantaine) :

```json
{"id":"science-doc-0001","title":"Titre réel du document","text":"Texte intégral extrait et vérifié techniquement.","language":"fr","authorization":"unknown","includeInTraining":true,"sourceUrl":"https://example.org/document","candidateId":"REMPLACER_PAR_LES_64_CARACTERES_SHA256_DU_CANDIDAT","attribution":"Titre réel du document — https://example.org/document"}
```

Règles impératives :
- Remplacer toutes les valeurs de démonstration ; ne jamais importer `example.org` ou un faux identifiant candidat.
- `candidateId` doit être l'identifiant SHA-256 de la source candidate enregistrée dans Supabase pour le dossier choisi.
- `authorization` est une métadonnée facultative ; `unknown` est accepté et aucune décision de licence n'est demandée par le pipeline.
- `includeInTraining` doit être `true` pour un document proposé à l'entraînement.
- Le texte doit correspondre exactement au texte conservé en quarantaine ; le serveur vérifie les empreintes, l'original, l'URL et la qualité de l'extraction.
- Ne pas ajouter de conversations privées, de données personnelles sensibles ou de documents confidentiels sans consentement et traitement appropriés.

L'interface d'import actuelle accepte un fichier JSONL d'au plus 5 Mio par envoi. Importer séparément les dix dossiers, en réutilisant le même `corpusId` pour constituer une génération de corpus complète. Après chaque import, contrôler les nombres acceptés/rejetés ; puis lancer le workflow de vérification en lecture seule. L'import n'entraîne jamais le modèle.

## 8. Exécution depuis GitHub sur téléphone — ordre exact

Aucune commande locale ni installation sur le téléphone n'est nécessaire pour piloter les workflows. Le téléphone sert à préparer et importer les fichiers JSONL ; GitHub Actions fournit le calcul temporaire.

1. Dans le dépôt GitHub, ouvrir **Settings → Environments** et vérifier l'environnement `bersa-training`. Ajouter les deux secrets `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`. Le bucket privé existant `bersa-lm-storage` est sélectionné automatiquement ; aucun troisième secret n'est nécessaire. Ne jamais coller ces valeurs dans une issue, un commit ou un chat.
2. Dans Supabase, vérifier que les migrations 0021 et 0022 sont appliquées et que le bucket privé existe. La CI GitHub ne peut pas les appliquer à ta place.
3. Dans Cloudflare, configurer côté serveur `BERSA_TRAINING_OPERATOR_USER_IDS` avec l'UUID du compte Supabase autorisé à importer. Seul cet opérateur peut accéder au panneau d'import.
4. Dans l'application BERSA, ouvrir le Laboratoire technique : rechercher une source, l'ouvrir, l'enregistrer en quarantaine, puis lancer la vérification technique. Aucun formulaire de licence ou de preuve n'est requis.
5. Préparer puis importer les dix fichiers JSONL sous un même `corpusId`. Conserver les rapports d'import et corriger les rejets.
6. Dans GitHub → **Actions**, sélectionner **BERSA — Vérifier le corpus réel (sans entraînement)**, choisir **Run workflow**, saisir le `corpus_id` exact et lancer. Lire le résumé du job. En cas d'échec, ne pas lancer le pilote.
7. Seulement après réussite du précontrôle, sélectionner **BERSA — Entraînement pilote MICRO (Supabase)**. Fournir un `version_id` inédit, garder les valeurs de pilote prudentes et lancer manuellement.
8. Examiner le rapport, les ajustements de partition, le test tenu à l'écart, les journaux et les artefacts persistés dans Supabase. Le statut candidat n'est pas un statut actif ; aucune activation automatique n'est prévue. Le corpus durable, les documents sources et les fichiers de quarantaine sont conservés après l'enregistrement du candidat, jusqu'à l'évaluation indépendante et une décision explicite d'activation.

### Ce que le succès du pilote prouvera — et ne prouvera pas

Le pilote prouvera que le pipeline peut lire un corpus techniquement admis, entraîner un petit candidat sur le runner temporaire et sauvegarder les résultats dans Supabase. Il ne prouvera pas que BERSA-LM est déjà un modèle généraliste, qu'il rivalise avec les grands modèles, qu'il possède une connaissance complète du droit congolais ou qu'il peut être entraîné à grande échelle sans GPU. Pour cela, il faudra augmenter fortement le corpus, établir des évaluations indépendantes et disposer d'une capacité de calcul adaptée.

### Paramètres prudents du premier lancement MICRO

- **Époques :** 1 par défaut, maximum 3.
- **Nombre de documents et d'exemples :** aucun plafond applicatif ; tous les exemples du corpus admis sont parcourus à chaque époque.
- **Tokenizer :** 8 Mio par défaut, maximum 16 Mio.
- **Durée du job :** jusqu'à 360 minutes (limite du runner hébergé).
- **Profil :** `BERSA-MICRO`, sans activation automatique.

Le premier lancement doit mesurer le temps réel, la mémoire utilisée, la stabilité des checkpoints et les métriques sur validation/test. Si le corpus complet dépasse la durée du runner, le job échouera sans valider ni activer le candidat ; il faudra alors ajouter une reprise durable à l'intérieur des époques ou augmenter la capacité de calcul, sans réduire silencieusement le corpus.

Attention à la séparation des données : les documents provenant de la même URL canonique restent dans la même partition afin d'éviter une fuite entre entraînement, validation et test. Si validation ou test manque, le précontrôle peut réaffecter de manière déterministe un groupe complet de sources depuis train, seulement si chaque dossier conserve au moins une source d'entraînement. Chaque réaffectation est affichée dans le rapport ; le corpus durable n'est pas modifié et aucun document n'est découpé entre partitions.
