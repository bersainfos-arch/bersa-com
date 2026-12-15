# Étape 1 — Audit général de l'application BERSA IA

Date : 15 décembre 2026  
Branche examinée : `icon-512.png`  
Périmètre : inspection statique des fichiers versionnés. Aucun déploiement, aucune modification de production et aucun test d'exécution du navigateur n'ont été effectués.

## 1. Conclusion exécutive

L'application BERSA existante est une base à préserver. Elle contient déjà une interface de chat, un historique, des fonctions de bibliothèque et d'import documentaire, un centre de rédaction, des composants de laboratoire technique, des fonctions de recherche documentaire, ainsi que plusieurs briques préparatoires au modèle BERSA-LM.

Toutefois, l'inspection du dépôt ne permet pas de conclure que le chat fonctionne avec BERSA-LM : la route serveur sélectionne un fournisseur privé (Service Binding ou endpoint HTTP privé) et retourne une indisponibilité 503 lorsque ce moteur n'est pas configuré. Aucun poids BERSA-LM entraîné et validé n'a été confirmé dans cet audit.

**Décision :** conserver l'application et stabiliser ses fondations ; ne pas annoncer le chat BERSA-LM comme opérationnel avant un test de bout en bout avec des poids réels.

## 2. Inventaire vérifié

### 2.1 Interface et fonctions déjà présentes

- Route d'application `/bersa-ai` et interface de chat.
- Historique local des conversations, restauration et continuation des réponses interrompues.
- Import de documents et bibliothèque/connaissances locales.
- Synchronisation facultative de l'historique et de souvenirs pour les utilisateurs connectés.
- Composants de rédaction, bibliothèque et laboratoire technique.
- Affichage des références documentaires dans le chat.
- Outils locaux de calcul, conversion, analyse de données et mémoire documentaire.

### 2.2 Parcours technique du chat

Le parcours observé est :

1. L'utilisateur saisit une demande dans `src/routes/bersa-ai.tsx`.
2. L'interface construit le contexte, ajoute éventuellement les résultats de recherche et l'historique.
3. `streamHostedBersaResponse` envoie la requête vers `/api/bersa-ai/chat`.
4. `src/server.ts` valide la requête et choisit un fournisseur privé.
5. Le serveur relaie les fragments via SSE.
6. Le navigateur affiche les fragments et conserve le texte reçu en cas d'interruption.

Le contrat SSE et les mécanismes de reprise sont déjà présents dans le code. Leur présence ne vaut pas preuve d'un test d'exécution actuel.

### 2.3 Recherche documentaire

Le module `bersa-ai/src/public-web-research.ts` contient des connecteurs de recherche et de métadonnées, notamment :

- DuckDuckGo, Bing, Google et Google News ;
- Wikipédia/Wikimedia ;
- Crossref, OpenAlex, Europe PMC et arXiv ;
- Open Library et GDELT ;
- annuaires d'éditeurs et de sources scientifiques.

Le code contient aussi des requêtes ciblées vers des domaines institutionnels, scientifiques, juridiques et africains, ainsi que des recherches de contenus publics indexés sur des plateformes sociales.

Une fonction de récupération de pages publiques et des contrôles de redirection/URL sont présents. Il faut cependant tester les fournisseurs en conditions réelles, vérifier leurs limites d'accès et s'assurer que le statut « page consultée » n'est attribué que lorsque le contenu de la page a effectivement été récupéré. Les résultats de recherche et notices bibliographiques ne doivent pas être confondus avec un texte intégral.

### 2.4 Artefacts et stockage

- `bersa-ai/src/github-artifact-store.ts` lit les artefacts d'un dépôt GitHub public.
- Ce lecteur est volontairement en lecture seule ; il refuse les écritures depuis le navigateur.
- Les empreintes SHA-256 et le chargeur de manifestes constituent une base de vérification d'intégrité.
- Les conversations sont enregistrées localement dans le navigateur ; certaines fonctions de synchronisation utilisent Supabase.
- Le dépôt examiné est public : aucune conversation privée, aucun secret, aucun corpus confidentiel et aucune donnée personnelle ne doivent y être déposés.

Il reste à définir un mécanisme d'écriture GitHub sécurisé, limité et autorisé, sans exposer de jeton dans le navigateur. Les gros poids et checkpoints ne doivent pas être considérés comme adaptés à un dépôt Git ordinaire sans étude des limites GitHub et du mode de distribution.

## 3. Blocages et risques identifiés

### Bloquant A — Le moteur de chat n'est pas raccordé de façon démontrée

Le serveur attend `BERSA_NATIVE_COMPUTE` ou la configuration privée `BERSA_AI_BASE_URL` et `BERSA_AI_MODEL`. La configuration versionnée `wrangler.jsonc` ne déclare pas le binding natif. Le code prévoit un retour 503 lorsque le moteur privé est absent.

### Bloquant B — BERSA-LM n'est pas encore démontré comme modèle entraîné

La présence de code d'architecture, tokenizer, entraînement, runtime et chargement ne prouve pas que des poids issus d'un entraînement réel existent. Il faut confirmer corpus autorisé, tokenizer final, checkpoints, poids, rapport d'évaluation et chargement réussi.

### Risque C — Ancien adaptateur de modèle tiers dans le navigateur

`bersa-ai/src/browser-engine.ts` contient encore un adaptateur WebLLM avec identifiants Qwen. Le parcours principal observé utilise le moteur hébergé ; l'ancien adaptateur ne doit pas être confondu avec BERSA-LM. Il devra être isolé ou retiré du chemin utilisateur après vérification des références et des tests.

### Risque D — Authentification du point d'entrée Chat

L'audit du contrôleur indique que `handleBersaAIChat` ne vérifie pas lui-même l'authentification via le même mécanisme que la route de génération d'images. Il faut définir le contrat produit (invité ou compte connecté) et sécuriser l'accès sans casser le parcours invité existant. Ne pas imposer une connexion obligatoire sans adapter l'interface et les tests.

### Risque E — Limitation de débit locale

La limitation actuelle repose sur une Map en mémoire du Worker. Elle n'est pas distribuée et ne doit pas être présentée comme une protection durable multi-instances.

### Risque F — Dépendances historiques à clarifier

- `wrangler.jsonc` déclare encore le binding Workers AI, utilisé par le chemin de génération d'images. Cela ne signifie pas que le chat utilise Workers AI.
- L'interface utilise Supabase pour certains éléments de compte/synchronisation. L'objectif d'indépendance du moteur IA doit être distingué de la suppression éventuelle des fonctions de compte déjà existantes.
- Le `package.json` versionné contient des scripts `vite` pour le développement et la compilation. Ce constat doit être rapproché de la configuration Lovable/TanStack/Cloudflare avant toute modification ; ne pas remplacer l'outil de build à l'aveugle.

## 4. Alignement avec les décisions d'architecture de l'utilisateur

La cible retenue pour les prochaines étapes est :

- préserver l'application Lovable existante ;
- faire de GitHub la source de vérité du code et le système de versionnement des ressources compatibles ;
- privilégier l'exécution dans le navigateur sur l'appareil de l'utilisateur (WebGPU, puis WASM/JavaScript lorsque possible) ;
- ne pas imposer de serveur physique, machine de stockage, R2, Cloudflare Containers, GPU payant ou abonnement obligatoire ;
- ne pas exposer de jeton GitHub dans le navigateur ;
- ne pas placer de données privées dans le dépôt public ;
- ne pas utiliser Gemini, OpenAI, Qwen, Workers AI ou Supabase comme moteur d'inférence BERSA-LM ;
- garder les intégrations de compte et de synchronisation existantes distinctes du moteur d'inférence tant qu'une migration sûre n'est pas spécifiée.

**Limite technique à respecter :** GitHub peut versionner le code et des artefacts compatibles avec ses limites, mais ne fournit pas à lui seul une capacité d'inférence permanente, un GPU, ni un espace illimité. L'exécution locale dépend des capacités réelles du téléphone ou de l'ordinateur.

## 5. Écarts documentaires à corriger ultérieurement

Des documents plus anciens du dépôt décrivent encore un hôte Linux dédié, un stockage local de serveur, R2 ou Supabase Storage comme emplacement des poids/checkpoints. Ces prescriptions contredisent la cible GitHub + navigateur confirmée par l'utilisateur. Elles devront être harmonisées dans une étape dédiée, après inventaire de toutes les références, sans modifier les fonctionnalités au hasard.

## 6. Ordre de correction proposé après cet audit

1. Établir une carte complète des dépendances et des fonctions existantes.
2. Corriger les incohérences de documentation sur stockage et calcul.
3. Vérifier et sécuriser le contrat d'accès au chat, y compris le mode invité.
4. Vérifier les fournisseurs de recherche, la récupération réelle des pages et les statuts de preuve.
5. Finaliser le chargeur d'artefacts GitHub et les limites de distribution.
6. Isoler le prototype WebLLM/Qwen du parcours BERSA-LM.
7. Exécuter les tests ciblés, TypeScript, lint et build dans un environnement de projet disponible.
8. Passer à l'étape suivante uniquement après preuve des critères d'acceptation.

## 7. Critères de clôture de l'étape 1

- [x] Dépôt et branche de travail identifiés.
- [x] Parcours principal du chat repéré.
- [x] Principales fonctions de l'interface inventoriées.
- [x] Modules de recherche et d'artefacts identifiés.
- [x] Blocage du moteur et absence de preuve de poids entraînés documentés.
- [x] Écarts entre l'architecture historique et la cible utilisateur consignés.
- [ ] Tests d'exécution de l'application réalisés.
- [ ] Parcours chat vérifié de bout en bout avec BERSA-LM.
- [ ] Authentification et mode invité validés en conditions réelles.

**Statut de l'étape 1 : audit statique terminé ; validation fonctionnelle non terminée.** L'étape ne peut être déclarée entièrement opérationnelle tant que les vérifications d'exécution listées ci-dessus ne sont pas possibles. Aucun déploiement ni contrôle de production n'a été effectué.


## 8. Vérification complémentaire des adaptateurs de stockage et de calcul

Une recherche complémentaire des symboles et fichiers a permis de préciser les composants encore présents :

| Composant | Présence vérifiée | Décision pour la cible |
|---|---|---|
| Lecteur GitHub public | bersa-ai/src/github-artifact-store.ts | À conserver et renforcer ; lecture seule, sans jeton client |
| Stockage R2 | bersa-ai/model/cloudflare-r2-store.ts et bersa-ai/src/r2-native-compute-service.ts | Historique/non retenu comme prérequis |
| Fournisseur natif avec chargement R2 | bersa-ai/src/native-provider.ts | Examiner les appels avant de le remplacer par le chargeur GitHub navigateur |
| Adaptateur Supabase Storage | bersa-ai/model/supabase-artifact-store.ts | Historique/non retenu pour les poids et checkpoints |
| Service natif Supabase | bersa-ai/src/supabase-native-compute-service.ts | Historique/non retenu comme chemin d'inférence |
| Stockage filesystem serveur | fichiers précédemment décrits dans des documents historiques | Les chemins recherchés ne sont pas présents à ces emplacements dans la branche examinée |
| WebLLM/Qwen | bersa-ai/src/browser-engine.ts | Prototype historique, ne pas utiliser comme BERSA-LM |

Le barrel bersa-ai/src/provider.ts exporte le lecteur GitHub et des contrats natifs/Service Binding/R2. L'adaptateur Supabase repéré n'est pas exporté par ce barrel, mais son service dédié et ses tests existent. Les composants R2 sont encore référencés par le fournisseur natif et ne peuvent donc pas être supprimés sans refactorisation et tests adaptés.

**Conséquence :** la prochaine modification de code devra isoler le chemin navigateur GitHub + BERSA-LM sans casser les contrats existants utilisés par d'autres modules. La suppression des adaptateurs historiques ne doit intervenir qu'après analyse des imports, des points d'entrée et des tests. Aucune suppression de code n'a été faite dans cette étape.

## 9. Validation d'exécution — limite actuelle

L'accès au dépôt par l'API GitHub permet de lire et modifier les fichiers, mais ne fournit pas un environnement de build local dans cette session. Aucun résultat de test, TypeScript, lint ou build n'a été généré dans cette intervention. Les badges/mentions CI trouvés dans des documents historiques ne prouvent pas la réussite de la révision documentaire actuelle.

Pour ne pas transformer une hypothèse en résultat, l'audit reste qualifié de **statique**. Les validations d'exécution restent ouvertes.


## 10. Cartographie détaillée des dépendances du parcours IA

### 10.1 Scripts disponibles dans le dépôt

Le package.json courant définit explicitement les scripts suivants : dev (vite dev), build (vite build), lint (eslint .), typecheck (tsc --noEmit), test (vitest run), test:bersa-model et test:bersa-core. Ces scripts indiquent les commandes prévues ; ils ne prouvent pas qu'elles ont été exécutées avec succès sur le dernier commit. Le présent audit ne modifie pas les scripts de build, afin de préserver la compatibilité Lovable/TanStack/Cloudflare.

### 10.2 Parcours conversation principal

src/routes/bersa-ai.tsx importe et utilise streamHostedBersaResponse. Cette fonction est définie dans bersa-ai/src/browser-engine.ts et effectue une requête HTTP vers /api/bersa-ai/chat. src/server.ts valide la requête, puis utilise un Service Binding BERSA_NATIVE_COMPUTE ou les variables d'environnement BERSA_AI_BASE_URL et BERSA_AI_MODEL. Si aucun moteur privé n'est configuré, le serveur retourne 503. Ce comportement est cohérent avec l'absence de moteur raccordé, mais ne répond pas encore à l'architecture finale navigateur + GitHub.

### 10.3 Parcours local WebLLM historique

Le même fichier browser-engine.ts contient deux parcours distincts :
- le transport hébergé streamHostedBersaResponse, utilisé par le chat principal et le workflow de rédaction ;
- le moteur local loadLocalBersaEngine / streamLocalBersaResponse, qui charge WebLLM via un CDN et propose deux profils Qwen.

Le sélecteur de modèles et l'activation locale sont encore référencés dans src/routes/bersa-ai.tsx. Le laboratoire technique src/components/BersaAITechnicalLab.tsx utilise aussi le moteur local pour son test d'inférence. Les tests bersa-ai/src/browser-engine.test.ts valident actuellement les identifiants Qwen et le transport hébergé.

Conséquence : retirer les identifiants Qwen sans remplacer les interfaces, les états UI et les tests casserait le parcours local et potentiellement le build. La migration doit conserver les contrats UI, remplacer l'implémentation locale par un chargeur BERSA-LM, puis mettre à jour les tests et le laboratoire.

### 10.4 Runtime natif et stockage

Le runtime BERSA-LM est préparé par les modules tokenizer, runtime, manifeste, registre de versions, chargeur et gestionnaire de cycle de vie. Cependant :
- native-provider.ts importe encore directement l'adaptateur R2 et expose loadNativeBersaProviderFromR2 ;
- native-engine-manager.ts expose le chargement générique par BersaArtifactStore et le chargement R2 ;
- provider.ts exporte le fournisseur natif, le lecteur GitHub et le service R2 ;
- le service natif générique accepte un magasin injecté ;
- un adaptateur Supabase et un service Supabase dédiés existent dans le dépôt, sans être le chemin d'inférence du chat principal observé.

Le lecteur GitHub ne fournit que get() et refuse put(). Il n'est donc pas encore directement suffisant pour le registre/chargeur complet si ceux-ci ont besoin d'écritures, ni pour les artefacts dépassant la limite par objet configurée (32 MiB par défaut, 64 MiB maximum dans ce lecteur). Le modèle envisagé nécessite une stratégie de découpage des poids en shards, de manifeste, d'intégrité et de récupération adaptée aux limites réelles de GitHub.

### 10.5 Authentification et protection du point d'entrée

Le handler de chat contrôle la méthode, l'origine, le type de contenu, la taille, la forme des messages et une limite de débit locale. Il ne fait pas appel à authenticateBersaWorkerRequest dans le code du handler de chat inspecté. L'accès invité semble donc compatible avec l'architecture actuelle, mais l'endpoint n'a pas de vérification de session explicite à ce niveau. La limite de débit repose sur une Map mémoire du Worker et ne constitue pas une limitation globale distribuée. Avant toute modification, il faudra définir clairement les protections anti-abus compatibles avec le mode invité et éviter de bloquer les utilisateurs légitimes.

### 10.6 Contradictions à corriger dans le code lors d'une étape ultérieure

- Les descriptions de native-compute-service.ts parlent encore de disque local ou d'un magasin privé générique comme options de calcul ; ne pas les utiliser comme architecture cible.
- Les exports et imports R2 restent présents dans les couches natives.
- Le stockage Supabase des poids/checkpoints demeure un prototype dans le dépôt.
- Les deux parcours hébergé et WebLLM local sont encore visibles dans l'interface ; le chemin utilisateur final doit être unifié autour du runtime BERSA-LM navigateur.
- Le package déclare Vite dans les scripts et dépendances : aucune modification du système de build n'est justifiée par cet audit.

## 11. Matrice des tests existants et preuves manquantes

| Domaine | Tests ou mécanismes repérés | Preuve manquante |
|---|---|---|
| Transport SSE | Tests de reprise, flux tronqué, événements malformés | Exécution actuelle de la suite |
| Modèle local | Tests de profils Qwen | Tests du chargeur BERSA-LM navigateur |
| Runtime natif | Tests de tokenizer, runtime, chargeur et gestionnaire repérés | Chargement avec un checkpoint réellement entraîné |
| Stockage GitHub | Tests du lecteur GitHub | Chargement réel d'un modèle complet shardé depuis le dépôt |
| Recherche | Tests des parseurs et connecteurs repérés | Vérification en conditions réelles de chaque fournisseur et des pages complètes |
| Interface | Laboratoire de compatibilité WebGPU/IndexedDB | Essai réel sur Android, Chrome et Edge |
| Sécurité chat | Validation d'entrée, origine et limite de débit locale | Modèle de protection invité/compte validé et protection anti-abus distribuée |

Aucun test n'a été lancé depuis cette session d'accès au dépôt. Les scripts existent, mais un accès GitHub en lecture/écriture ne remplace pas l'environnement d'exécution nécessaire à Vitest, TypeScript, ESLint ou Vite.

## 12. Décision de sortie de l'étape 1

L'étape 1 est terminée pour son périmètre d'audit statique et de cartographie. Les points qui nécessitent un appareil ou un environnement de build sont transférés comme critères d'acceptation explicites dans les étapes de réalisation et de recette ; ils ne sont pas faussement déclarés réussis.

La prochaine étape de construction devra commencer par la correction de l'architecture de stockage/chargement : concevoir un chargeur d'artefacts GitHub en lecture seule, compatible avec le découpage en shards, puis une initialisation du runtime BERSA-LM dans le navigateur. Cette étape devra préserver les contrats d'interface et les tests existants jusqu'à leur remplacement validé.


## 13. Étape 2 — premier raccordement GitHub → runtime navigateur (15 décembre 2026)

### 13.1 Code ajouté

- `bersa-ai/src/browser-bersa-engine.ts` : fabrique navigateur paresseuse, qui n'effectue aucune requête avant `load()`. Elle construit le lecteur GitHub public, configure les limites de chargement, exige un budget mémoire explicite et charge uniquement la version BERSA-LM active et validée au moyen du chargeur de versions existant.
- `bersa-ai/src/browser-bersa-engine.test.ts` : tests de garde pour l'initialisation hors navigateur, le budget mémoire, les limites incohérentes, l'absence de téléchargement avant activation et l'absence de version active.
- `bersa-ai/src/provider.ts` : export du nouveau point d'entrée navigateur.
- `bersa-ai/src/native-provider.ts` : l'adaptateur R2 est maintenant importé dynamiquement uniquement lors de l'appel explicite du chemin R2 ; le chemin navigateur ne charge plus ce module R2 par import d'exécution statique.

### 13.2 Contrôles statiques effectués

Les fichiers ajoutés et modifiés ont été relus depuis la branche. Le nouveau chargeur utilise le contrat de stockage GitHub en lecture seule et conserve les contrôles du chargeur existant : pointeur actif, validation du modèle, empreinte SHA-256 du manifeste et du tokenizer, structure des tenseurs, intégrité des fragments et pré-vérification mémoire. Le moteur refuse de démarrer si aucun pointeur de modèle actif n'existe.

La recherche du dépôt n'a trouvé aucun artefact publié correspondant à un pointeur `BERSA-ACTIVE-MODEL`, à un registre `BERSA-MODEL-VERSION` ou à un manifeste réel `BERSA-INT8-ARTIFACT`. Les seuls résultats sont les définitions de code et leurs tests. Il n'existe donc pas encore de modèle BERSA-LM entraîné, validé et chargeable depuis cette branche.

### 13.3 Limites non résolues — ne pas déclarer l'étape 2 terminée

- Le point d'entrée navigateur est créé mais n'est pas encore raccordé au chat utilisateur ; le chat principal demeure sur son transport hébergé tant que le modèle n'est pas disponible.
- Le runtime actuel (`model/generation.ts` et `model/model.ts`) effectue le calcul par le moteur JavaScript/CPU. Aucun backend d'inférence WebGPU BERSA-LM n'a été trouvé dans le parcours inspecté. La faisabilité et les performances sur téléphones Android doivent être mesurées avant de promettre une génération utilisable.
- Le budget mémoire passé au chargeur est explicitement fourni par l'appelant ; le navigateur ne donne pas ici une mesure fiable de mémoire libre. Il ne faut pas présenter ce budget comme une mesure physique de RAM disponible.
- Les tests ajoutés n'ont pas été exécutés dans cette session. Aucun résultat de Vitest, TypeScript, ESLint ou build n'est revendiqué.

### 13.4 Critères restant pour clôturer l'étape 2

1. Définir et tester un format de publication des shards sur GitHub, sans fichier individuel dépassant les limites du lecteur et de GitHub.
2. Générer réellement un checkpoint BERSA-LM, son tokenizer et ses empreintes depuis un entraînement effectif.
3. Publier le registre de version candidate, produire une évaluation indépendante, puis activer une version seulement si les critères de validation sont remplis.
4. Mesurer l'inférence sur Android et ordinateur ; optimiser ou développer un backend WebGPU si les performances CPU ne conviennent pas.
5. Raccorder le chat à ce fournisseur uniquement après chargement et génération de bout en bout réussis.
6. Exécuter `bun run test:bersa-core`, `bun run test:bersa-model`, `bun run typecheck`, `bun run lint` et `bun run build` dans un environnement du dépôt.

**État exact :** premier incrément de code de l'étape 2 ajouté ; étape 2 toujours en cours. Aucun modèle entraîné ni chat BERSA-LM opérationnel n'est annoncé.


## 14. Étape 2 — contrat de publication GitHub précisé (15 décembre 2026)

Un document de publication versionnée a été ajouté : `bersa-ai/docs/GITHUB_MODEL_ARTIFACT_PUBLICATION.md`. Il fixe l'arborescence des poids, du tokenizer, des versions et du pointeur actif ; l'ordre de publication ; le format INT8 manifeste v2 ; la politique d'immutabilité ; les limites de taille ; la confidentialité ; et l'interdiction de promouvoir un checkpoint aléatoire ou non évalué.

La cible retenue est de 4 MiB par shard. Le writer autorise jusqu'à 16 MiB ; le lecteur GitHub accepte 32 MiB par défaut et au maximum 64 MiB par objet. Cette marge réduit les risques de gros fichiers et permet de vérifier chaque shard indépendamment.

Deux tests ont été ajoutés à `bersa-ai/src/github-artifact-store.test.ts` : limite de taille pendant la lecture du flux même sans en-tête Content-Length, et distinction entre 404 (fichier absent) et erreur HTTP 503 (échec de lecture). Les tests n'ont pas été exécutés dans cette session.

L'étape 2 reste en cours : aucun vrai checkpoint entraîné, tokenizer publié, manifeste de production, enregistrement de version ou pointeur actif validé n'a été trouvé. Le lecteur GitHub ne peut pas publier lui-même ; une publication future nécessitera un environnement d'écriture autorisé, sans jeton dans le navigateur.


## 15. Étape 3 — export contrôlé des artefacts candidats (15 décembre 2026)

Le module `bersa-ai/model/candidate-export.ts` et ses tests ont été ajoutés. L'exporteur reçoit un checkpoint et le tokenizer correspondants, valide le checkpoint contre la configuration d'architecture, valide le format du tokenizer et l'égalité de taille du vocabulaire, refuse un préfixe déjà utilisé, écrit le tokenizer et les shards INT8, publie le manifeste en dernier, puis vérifie tous les shards.

Le module est exporté depuis `bersa-ai/model/index.ts`. Trois tests de prévalidation couvrent les préfixes dangereux, l'absence de checkpoint et l'absence de tokenizer. Ces tests ont été écrits et les fichiers relus depuis GitHub ; ils n'ont pas été exécutés dans cette session.

L'exporteur ne crée volontairement ni rapport de validation, ni pointeur actif. La promotion demeure séparée et exige une évaluation tenue à l'écart. Cela évite qu'un simple export, ou des poids aléatoires, puissent rendre le modèle actif.

**Blocage restant :** aucun checkpoint réellement entraîné n'est disponible dans la branche. La génération de l'artefact réel et la mesure de qualité ne peuvent donc pas encore être effectuées. L'entraînement complet du modèle 110M nécessite une machine de calcul adaptée ; ni le Worker Cloudflare ni un téléphone Android ne sont déclarés comme environnement d'entraînement viable.


## 16. Étape 3 — chaîne d'intégration pilote entraînement/export (15 décembre 2026)

Le test `model/candidate-export.integration.test.ts` a été ajouté. Il assemble le corpus de test autorisé synthétique, l'entraînement d'une architecture minuscule, l'évaluation sur le split test, la sérialisation du checkpoint et du tokenizer, l'export INT8 versionné et la vérification de chaque shard. Les données sont des fixtures artificielles, uniquement pour vérifier le câblage logiciel.

Ce test n'a pas été exécuté. Il ne prouve ni la qualité du modèle, ni les performances, ni la capacité d'entraîner BERSA-LM-110M. Aucun checkpoint de production n'a été généré. Le prochain jalon reste l'exécution des tests dans un environnement Bun/Vitest puis un essai de calcul réellement disponible, avec corpus autorisé et mesures mémoire/temps.
