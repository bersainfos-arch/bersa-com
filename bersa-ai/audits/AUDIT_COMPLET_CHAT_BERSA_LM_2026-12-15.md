# Audit complet — Chat BERSA et utilisation de BERSA-LM

Date : 15 décembre 2026  
Branche examinée : `icon-512.png`  
Dépôt : `bersainfos-arch/bersa-com`  
Périmètre : inspection statique des fichiers de la branche, configuration versionnée, recherche des références et résultats GitHub Actions consultables. Aucun accès aux secrets Cloudflare/Supabase, aucun test sur appareil, aucune mesure matérielle et aucun déploiement de production n'ont été effectués pendant cet audit.

## 1. Conclusion exécutive

**Le chat principal n'utilise pas encore BERSA-LM.** Le dépôt contient une grande partie du code préparatoire du modèle, du runtime, du stockage d'artefacts et du protocole de calcul privé. Cependant, aucun modèle BERSA-LM entraîné et validé, aucun tokenizer de production et aucune version active n'ont été identifiés. Le parcours d'envoi du chat n'appelle pas le chargeur navigateur BERSA-LM.

Le chat principal appelle actuellement `streamHostedBersaResponse`, qui envoie les messages à `/api/bersa-ai/chat`. Le serveur n'accepte que le Service Binding privé `BERSA_NATIVE_COMPUTE` ou une configuration d'inférence privée `BERSA_AI_BASE_URL` + `BERSA_AI_MODEL`. Si aucun de ces moteurs n'est configuré, il retourne HTTP 503. C'est un comportement fail-closed : aucun basculement textuel silencieux vers Workers AI, Gemini ou OpenAI n'est observé dans ce trajet.

**État de mise en service : NON OPÉRATIONNEL avec BERSA-LM.** Le code préparatoire est substantiel et plusieurs validations CI sont vertes, mais il manque le modèle réel, son environnement d'exécution et le raccordement final.

## 2. Éléments déjà construits

### 2.1 Application et orchestration du chat

- Page de chat existante, historique, édition, suppression/restauration, reprise de réponses interrompues et conservation du texte partiel.
- Parcours visiteurs invités et utilisateurs connectés ; historique local séparé selon l'identifiant de compte lorsqu'il existe.
- Préparation de contexte à partir de la mémoire documentaire locale, des documents importés et de l'analyse locale de données.
- Recherche documentaire publique déclenchée avant la génération ; les résultats sont intégrés comme matériaux de synthèse, tandis que les sources sont conservées et affichées séparément.
- Instructions de synthèse demandant de répondre directement, de confronter les sources, de ne pas recopier les résultats et de ne pas inventer de références.
- Contrat API, validation des requêtes, limites de taille, streaming SSE, annulation, marqueur terminal `[DONE]`, gestion des erreurs et continuation.
- Limitation locale des requêtes par adresse IP dans le Worker. Elle n'est pas distribuée entre toutes les instances et ne constitue pas une protection anti-abus complète à grande échelle.

### 2.2 Recherche documentaire

Le code comprend des connecteurs de recherche et de métadonnées vers Google, Bing, DuckDuckGo, Google News, Wikipédia/Wikimedia, Crossref, OpenAlex, Open Library, Europe PMC, arXiv, GDELT et des annuaires de sources/éditeurs. Il construit également des recherches ciblées dans des pages publiques indexées de plateformes sociales.

La récupération de pages publiques applique des limites et des contrôles de redirection, notamment contre les adresses réseau privées. Les notices bibliographiques, les extraits et les pages effectivement récupérées sont distingués. La recherche n'est pas le moteur de génération : elle fournit des éléments que le modèle doit ensuite synthétiser.

### 2.3 Code propre au modèle BERSA-LM

Les composants suivants sont présents dans le dépôt :

- Architecture Transformer BERSA-LM-110M et comptage des paramètres.
- Tokenizer BPE et sérialisation de son vocabulaire.
- Préparation de corpus, admission de données autorisées, séparation train/validation/test et préparation de séquences.
- Initialisation, calcul tensoriel, forward pass, génération token par token et entraînement différentiable.
- Optimisation, checkpoints, reprise d'entraînement, traitement par lots et mécanismes de streaming.
- Quantification INT8, export de candidats, manifeste de tenseurs fragmentés et empreintes SHA-256.
- Registre de versions, validation, promotion/rollback et pointeur de version active.
- Chargeur qui vérifie le manifeste, les empreintes, le tokenizer, l'architecture et le rapport de validation avant de construire le runtime.
- Runtime natif borné, limites de génération, gestion du cycle de vie, fournisseur natif et handler de calcul privé.
- Chargeur navigateur `createBersaBrowserEngine` qui sait construire un fournisseur BERSA à partir d'artefacts GitHub publics et d'une version active validée.

Ces éléments démontrent l'existence d'une base logicielle. Ils ne démontrent pas que le modèle a appris à parler, raisonner ou répondre.

## 3. Éléments absents ou non démontrés

### 3.1 Modèle et entraînement

- Aucun poids issus d'un entraînement réel BERSA-LM-110M confirmé dans la branche.
- Aucun tokenizer final appris sur un corpus de production et lié à un modèle confirmé.
- Aucun corpus de production suffisamment constitué, dédoublonné, documenté et autorisé pour l'entraînement confirmé.
- Aucun journal d'entraînement complet du modèle 110M confirmé.
- Aucun rapport d'évaluation indépendant avec résultats réels en français, langues ciblées, suivi d'instructions, qualité documentaire, sécurité et hallucinations.
- Aucun manifeste de production et aucun pointeur actif validé identifiés.

Le test d'intégration `candidate-export.integration.test.ts` utilise une architecture minuscule et un corpus synthétique de test. Il valide le raccordement logiciel entraînement → checkpoint/tokenizer → export INT8 → vérification des fragments ; il ne constitue pas un entraînement du modèle 110M.

### 3.2 Raccordement du chat

- Le chat principal appelle `streamHostedBersaResponse` et la route `/api/bersa-ai/chat`.
- Le chemin de génération de la page n'appelle pas `createBersaBrowserEngine` ni le fournisseur produit par ce chargeur.
- Le serveur ne construit pas lui-même `createBersaNativeComputeService` ou `createBersaSupabaseNativeComputeService` dans le parcours de chat.
- Le serveur attend une liaison `BERSA_NATIVE_COMPUTE` ou une adresse privée d'inférence.
- Le fichier `wrangler.jsonc` de la branche ne déclare pas `BERSA_NATIVE_COMPUTE`, ni `BERSA_AI_BASE_URL`, ni `BERSA_AI_MODEL`.
- Aucun test de bout en bout avec de vrais poids BERSA-LM n'a été identifié.

### 3.3 Stockage et infrastructure

- Le lecteur GitHub d'artefacts est en lecture seule. Il ne publie pas les poids et ne peut pas écrire dans le dépôt depuis le navigateur.
- Le dépôt est public : aucune conversation, donnée personnelle, document confidentiel, secret ou mémoire privée ne doit y être publié.
- L'adaptateur Supabase Storage et la composition Supabase/native sont présents comme composants. Ils reçoivent un client de bucket injecté côté serveur ; ils ne provisionnent pas le bucket et ne fournissent pas eux-mêmes la puissance de calcul.
- Le répertoire Supabase versionné contient uniquement `supabase/config.toml` ; aucun script de migration ou de création du bucket d'artefacts BERSA n'a été identifié dans ce répertoire.
- Le service Supabase/native n'est pas raccordé au handler du chat principal.
- L'adaptateur Supabase actuel expose essentiellement téléchargement et téléversement ; son téléversement utilise `upsert: true`. Le contrat d'immuabilité des versions doit donc être garanti et testé au niveau du stockage avant toute publication de production.
- Aucun bucket, politique d'accès effective, secret serveur, hôte de calcul ou liaison de production n'a été vérifié dans les comptes Cloudflare/Supabase. L'audit ne prétend pas avoir inspecté ces comptes.

## 4. Parcours techniques réellement observés

### Chat textuel principal

```text
Page src/routes/bersa-ai.tsx
  → préparation mémoire / documents / recherche publique
  → streamHostedBersaResponse(...)
  → POST /api/bersa-ai/chat
  → src/server.ts : handleBersaAIChat(...)
  → BERSA_NATIVE_COMPUTE ou BERSA_AI_BASE_URL + BERSA_AI_MODEL
  → SSE vers l'interface
```

En l'absence du moteur privé, la route renvoie 503. Elle ne construit pas automatiquement un runtime à partir des artefacts BERSA-LM.

### Chargeur BERSA-LM navigateur

```text
createBersaBrowserEngine(...)
  → lecteur GitHub public
  → pointeur actif / registre de versions
  → manifeste + empreintes + tokenizer + poids
  → runtime natif BERSA
  → createNativeBersaProvider(...)
```

Ce second parcours existe dans le code, mais il n'est pas appelé par le parcours d'envoi du chat. Les tests du chargeur vérifient notamment qu'il échoue correctement quand aucune version active n'existe ; ils ne prouvent pas le chargement d'un vrai modèle.

### Prototype WebLLM/Qwen

Le fichier historique `bersa-ai/src/browser-engine.ts` conserve WebLLM et des identifiants Qwen. Le laboratoire technique peut utiliser ce moteur local pour des essais. Il ne s'agit pas de BERSA-LM et il ne doit pas être présenté comme notre modèle final. Le chat principal utilise actuellement le transport hébergé, pas `streamLocalBersaResponse`.

### Recherche et création d'images

La recherche documentaire publique est distincte du moteur génératif. La route de création d'images utilise, elle, le binding Cloudflare Workers AI et le modèle Flux. Ce constat concerne la création d'images ; il ne signifie pas que le chat textuel utilise Workers AI.

## 5. Incohérences d'architecture à résoudre avant le prochain raccordement

Plusieurs documents décrivent des options différentes :

- `docs/ARCHITECTURE_GITHUB_BROWSER.md` désigne GitHub + navigateur utilisateur comme cible : le modèle est téléchargé dans le navigateur puis exécuté avec les ressources de l'appareil.
- `docs/NATIVE_COMPUTE_SERVICE.md` contient des historiques sur Supabase, R2 et un hôte privé, mais son avis de dépréciation indique que ces options ne sont plus la cible courante.
- Le programme général et certains audits plus anciens décrivent encore Supabase Storage ou un hôte Linux comme options d'exécution.

Il faut choisir une architecture d'exécution unique et mettre les documents à jour de manière cohérente. Le choix GitHub + navigateur implique nécessairement que les poids soient téléchargés/cachés sur l'appareil de l'utilisateur et que son CPU/GPU/RAM effectue l'inférence. Cela contredit la contrainte antérieure de ne pas télécharger de modèle sur le téléphone. À l'inverse, l'inférence à distance sans téléchargement sur le téléphone exige un environnement de calcul distant réellement disponible ; GitHub et Supabase Storage ne font que stocker le code et les artefacts, ils ne remplacent pas le calcul.

Il n'existe pas de solution « modèle génératif indépendant, sans modèle téléchargé, sans serveur ou appareil de calcul, sans API externe et sans ressources matérielles ». Une de ces ressources d'exécution doit être choisie. Le code seul ne peut pas produire les capacités d'un modèle entraîné.

## 6. Réalité des ressources du modèle

La configuration BERSA-LM-110M représente 111 204 864 paramètres :

- Poids Float32 : environ 424 MiB.
- Valeurs INT8 : environ 106 MiB, hors tokenizer et métadonnées.
- Cache KV configuré à la fenêtre maximale : environ 144 MiB.
- Le planificateur d'entraînement estime environ 2,35 GiB pour poids, gradients, états d'optimiseur et une réserve d'activations, avant les autres surcoûts.

Les budgets codés sont des précontrôles, pas des mesures physiques. Aucun benchmark réel du pic mémoire, du temps de chargement, du débit token/seconde, de la qualité ou de la stabilité sur le téléphone ou sur un hôte de calcul n'a été confirmé. L'exécution navigateur documentée implique le téléchargement des poids. Le modèle 110M n'est donc pas encore certifié compatible avec le téléphone Android ciblé ni avec une limite réelle de 1 Gio.

## 7. Validation CI et limites de preuve

Les résultats GitHub Actions consultables sont :

| Commit | CI TypeScript/tests/build | Surveillance BERSA AI |
|---|---|---|
| `3643f78e7a8712ba0ec85f4d4e0a4cff6abf8828` | Run `49638192247` : succès | Run `49638191991` : succès |
| `1925f27312bd6f8476ca3f2ca6b0efddbcc68231` | Run `49638916214` : succès | Run `49638916188` : succès |
| `bf00b6176b76f65a64af715ba35a9647f46a2105` | Run `49638936964` : succès | Run `49638937095` : succès |

Ces résultats valident les commandes automatisées configurées pour les commits concernés et le workflow de surveillance. Ils ne prouvent ni un entraînement du modèle 110M, ni la présence de poids, ni un chargement navigateur réel, ni une liaison de calcul en production, ni une réponse produite par BERSA-LM. Aucun déploiement de production n'a été réalisé dans le cadre de cet audit.

## 8. Tableau de décision

| Élément | État d'audit |
|---|---|
| Interface et historique du chat | Présents |
| Recherche documentaire multi-sources | Présente dans le code |
| Mémoire/documentation locale et contexte | Présents |
| Flux SSE, annulation et continuation | Implémentés ; CI antérieure réussie |
| Architecture BERSA-LM et tokenizer logiciel | Présents |
| Pipeline logiciel d'entraînement et checkpoints | Présents, pas d'entraînement 110M confirmé |
| Export INT8 et vérification des artefacts | Présents, test d'intégration sur modèle jouet |
| Registre de versions et chargeur natif | Présents |
| Chargeur navigateur BERSA-LM | Présent, pas raccordé au chat |
| Poids BERSA-LM entraînés | Absents / non confirmés |
| Tokenizer final de production | Absent / non confirmé |
| Corpus réel autorisé et rapport d'évaluation | Absents / non confirmés |
| Version active du modèle | Absente / non confirmée |
| Service de calcul BERSA opérationnel | Non configuré / non démontré |
| Chat principal générant par BERSA-LM | Non opérationnel |
| Essais Android avec vrai modèle | Non réalisés |
| Déploiement de production | Non réalisé |

## 9. Ordre de finalisation recommandé

1. **Décision d'exécution** : confirmer si l'on accepte le téléchargement/cache des poids sur l'appareil (GitHub + navigateur) ou si l'on choisit un moteur distant. Cette décision doit respecter les contraintes réelles de l'utilisateur ; ne pas implémenter simultanément des architectures contradictoires.
2. **Rendre le modèle entraînable et entraîné** : corpus autorisé, tokenizer final, benchmark de ressources, entraînement reproductible, checkpoints et évaluation indépendante. Un test jouet ne remplace pas cette étape.
3. **Publier un candidat immuable** : poids, tokenizer, manifeste, empreintes, rapport de validation et version candidate ; vérifier les règles d'écriture du stockage.
4. **Raccorder le fournisseur natif au chat principal** : le chemin d'envoi doit appeler le moteur BERSA-LM sélectionné, transmettre l'historique, la recherche et les documents, préserver le SSE, l'annulation et la continuation, et échouer clairement si le modèle n'est pas prêt.
5. **Éliminer l'ambiguïté des moteurs** : désactiver le prototype Qwen/WebLLM du parcours utilisateur final après migration vérifiée ; conserver les autres fonctionnalités de l'application. Aucune réponse du chat ne doit être générée par un fournisseur tiers.
6. **Tester de bout en bout** : chargement d'une version validée, santé, première réponse réelle, français, contexte documentaire, sources séparées, reprise, concurrence, erreurs, sécurité et essais sur Android/ordinateur.
7. **Déploiement contrôlé** : seulement après CI verte, essais réels et autorisation explicite.

## 10. Critère final d'acceptation

Le chat ne sera déclaré « entièrement alimenté par BERSA-LM » que lorsqu'un test traçable montrera qu'une question envoyée depuis l'interface existante est réellement traitée par les poids BERSA-LM entraînés et validés, que le texte généré revient par le flux SSE, que les sources web sont utilisées comme contexte et affichées séparément, qu'aucun moteur tiers ne sert de repli, et que le parcours fonctionne sur les appareils officiellement pris en charge.

**Conclusion finale :** le socle logiciel est largement préparé ; le modèle réel et son environnement d'exécution ne sont pas prêts ; le raccordement du chargeur BERSA-LM au chat principal reste à faire. Le blocage central n'est plus une simple correction d'interface ou de route : c'est l'absence d'un modèle entraîné/validé et d'une architecture de calcul compatible avec les contraintes retenues.
