> **AVIS IMPORTANT — ARCHITECTURE REMPLACÉE (16 décembre 2026).** Ce document décrit une ancienne cible GitHub + navigateur, désormais abandonnée. La décision confirmée est un **calcul distant indépendant contrôlé par BERSA** : le téléphone reste une interface et ne télécharge/exécute pas le modèle ; Cloudflare Workers AI et les fournisseurs IA tiers ne sont pas le moteur. Ne pas suivre les anciennes étapes WebGPU/WASM comme architecture de production. La référence actuelle est [ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md](./ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md). Le contenu ci-dessous est conservé uniquement comme historique et inventaire des composants. Aucune infrastructure, aucun entraînement ni aucun déploiement n'est déclaré disponible.

---

# Architecture cible — BERSA IA autonome, GitHub et navigateur

**Branche de travail :** `icon-512.png`  
**Décision de référence :** architecture corrigée conformément à la demande du 15 décembre 2026.  
**Priorité :** rendre le chat existant réellement utile, puis le connecter au véritable BERSA-LM, sans reconstruction de l'application.

## 1. Décisions non négociables

1. Préserver l'application BERSA, son interface, ses fonctionnalités Lovable, ses routes et son historique.
2. GitHub est le centre de référence du code et le dépôt cible des données techniques versionnées de BERSA : configurations, corpus autorisés, tokenizer, manifests, poids, checkpoints, évaluations et documentation.
3. Aucune machine ou serveur physique dédié ne doit être exigé pour stocker les données ou pour rendre le chat accessible.
4. Le calcul d'inférence prioritaire doit être exécuté dans le navigateur de l'utilisateur : WebGPU lorsqu'il est réellement disponible, sinon WebAssembly/JavaScript si les ressources le permettent.
5. Le calcul utilise nécessairement le processeur, la mémoire vive et éventuellement le GPU de l'appareil de l'utilisateur. « Sans serveur BERSA » ne signifie pas « sans matériel de calcul ».
6. GitHub Actions peut servir à des tâches ponctuelles de validation, de préparation et de calcul compatibles avec ses quotas ; il ne constitue pas un moteur de conversation permanent ni une capacité GPU illimitée.
7. Aucun modèle externe (Gemini, OpenAI, Qwen, Workers AI, etc.) ne doit être le moteur final de BERSA-LM. Le prototype historique WebLLM/Qwen doit rester désactivé du parcours final, puis être retiré après migration et tests.
8. Aucune clé privée, aucun jeton GitHub et aucun secret ne doivent être incorporés au code livré au navigateur.
9. Les conversations et données personnelles ne doivent jamais être publiées dans un dépôt public. Les données personnelles qui doivent être conservées dans GitHub exigent un dépôt privé et une authentification sécurisée.
10. Aucun déploiement de production sans autorisation explicite.

## 2. Architecture fonctionnelle

```text
APPLICATION BERSA EXISTANTE
  ├── Interface Chat / historique / bibliothèque / rédaction
  ├── Orchestrateur de conversation
  │    ├── recherche documentaire multi-sources
  │    ├── mémoire et documents de l'utilisateur
  │    ├── analyse et vérification des sources
  │    └── contexte envoyé au moteur
  └── Adaptateur d'inférence BERSA
       ├── GitHub : manifeste, tokenizer, poids, versions
       ├── cache local contrôlé : artefacts téléchargés
       └── BERSA-LM dans le navigateur
            ├── WebGPU si disponible
            └── WebAssembly / JavaScript en repli
```

GitHub est la source de vérité et le dépôt de versions. Le cache navigateur n'est qu'une copie de travail des artefacts publics ou autorisés ; il n'est pas le dépôt maître.

## 3. Organisation GitHub proposée

- `bersa-ai/model/config/` : architecture, hyperparamètres et versions de tokenizer.
- `bersa-ai/model/manifests/` : manifeste actif et historique des versions.
- `bersa-ai/model/weights/` : fragments de poids versionnés.
- `bersa-ai/model/checkpoints/` : checkpoints de reprise et états d'entraînement.
- `bersa-ai/corpus/catalog/` : catalogue, provenance, licences et empreintes des documents.
- `bersa-ai/corpus/approved/` : uniquement les textes dont les droits de réutilisation pour l'entraînement ont été explicitement vérifiés.
- `bersa-ai/evaluations/` : jeux d'évaluation autorisés, résultats, rapports et seuils.
- `bersa-ai/docs/` : architecture, décisions, procédures et audits.

Les corpus privés, conversations, données d'identité et documents confidentiels ne vont jamais dans un dépôt public. Pour les données privées, le dépôt GitHub doit être privé et les accès limités.

### Limites GitHub à respecter

Git n'est pas une base de données ni un stockage illimité. Les limites de taille de fichier, de dépôt, de débit, de Git LFS et de stockage doivent être contrôlées avant toute importation massive. Les fichiers de poids devront être découpés en fragments vérifiables et le dépôt devra rester exploitable. GitHub peut refuser ou ralentir les volumes excessifs. Aucun corpus de 1 Gio ou davantage ne doit être importé sans audit des quotas et de la visibilité du dépôt.

### Authentification des écritures

Une application web ne peut pas écrire dans un dépôt privé sans identité et autorisation. Les secrets GitHub ne doivent jamais être envoyés au navigateur. La solution de production devra utiliser une autorisation GitHub explicite et un mécanisme serveur déjà disponible ou un flux GitHub Actions à permissions minimales. Si ce mécanisme n'est pas disponible, l'application peut lire les artefacts publics, mais elle ne doit pas prétendre pouvoir écrire dans un dépôt privé. Aucun jeton personnel ne sera ajouté en dur.

## 4. Calcul navigateur et compatibilité

- Détecter le contexte HTTPS, la présence de WebGPU, la disponibilité d'un adaptateur et la création effective d'un périphérique.
- Exécuter le moteur dans un Web Worker afin de garder l'interface réactive.
- Charger les poids uniquement à la demande, mesurer les tailles avant allocation et libérer les ressources à l'arrêt.
- Prévoir WebAssembly/JavaScript comme repli si WebGPU n'est pas disponible.
- Tester Chrome, Edge et les navigateurs Android ciblés ; les capacités varient selon appareil, système, pilote et navigateur.
- Ne jamais promettre que le modèle 110M fonctionne sous 1 Gio avant mesure réelle du pic mémoire, y compris poids, cache KV, activations, buffers, tokenizer et moteur.
- Si l'appareil ne peut pas exécuter BERSA-LM, afficher un diagnostic honnête ; ne pas basculer silencieusement vers un modèle tiers.

## 5. Recherche documentaire approfondie

### Connecteurs déjà présents dans le code

Le module `bersa-ai/src/public-web-research.ts` interroge déjà, directement ou via la route Worker :

- moteurs Web : Google, Bing et DuckDuckGo ;
- actualités : Google News et GDELT ;
- encyclopédie : Wikipédia/Wikimedia ;
- publications et métadonnées : Crossref, OpenAlex, Europe PMC et arXiv ;
- livres et catalogues : Open Library ;
- annuaires d'éditeurs et de revues : OpenAlex Publishers, OpenAlex Sources et Crossref Members.

Le moteur de recherche prépare aussi des requêtes ciblées pour les domaines institutionnels, scientifiques, juridiques et statistiques. Il construit des requêtes de découverte de publications publiques sur Reddit, YouTube, X/Twitter, Facebook, LinkedIn, Instagram et TikTok. Ces réseaux sont interrogés à travers leurs pages publiques indexées ; aucun accès privé, contournement de connexion ou collecte de messages privés n'est autorisé.

La récupération de pages publiques comporte déjà des contrôles de redirection et de protection contre les adresses réseau privées. Les extraits et les notices sont explicitement distingués d'une lecture intégrale.

### Première brique de stockage GitHub ajoutée

Le module `bersa-ai/src/github-artifact-store.ts` fournit maintenant un lecteur public en lecture seule vers `raw.githubusercontent.com`, avec validation des chemins, limite de taille et refus explicite des écritures sans authentification. Les empreintes SHA-256 restent contrôlées par le chargeur de manifestes existant. Le dépôt BERSA est actuellement public ; les ressources privées ne doivent donc pas être placées dans ce dépôt.

### Améliorations encore nécessaires

Le code de la section « Sources consultées » a été ajouté sous les réponses : titre, favicon, domaine, moteur, date connue, extrait et lien HTTP(S). Les sources sont conservées dans l'historique du chat et un test de persistance a été ajouté. La CI et les essais réels sur mobile/navigateur restent à confirmer.

1. Tester l'affichage et la navigation vers les liens dans Chrome, Edge et Android ; vérifier la restauration des sources après rechargement.
2. Ne montrer aucune section vide lorsque la recherche n'a retourné aucune source.
3. Distinguer « résultat trouvé », « page ouverte et extrait récupéré », « notice bibliographique » et « texte intégral consulté ».
4. Élargir les requêtes selon le domaine, la langue, le pays, la juridiction, la période et le type de document.
5. Ajouter ou renforcer les sources institutionnelles RDC/Afrique, les journaux officiels, juridictions, universités, dépôts nationaux, revues africaines et éditeurs, en validant chaque endpoint et ses conditions d'utilisation.
6. Pour les réseaux sociaux, présenter les publications comme témoignages ou déclarations à corroborer, jamais comme preuve indépendante automatique.
7. Ajouter une corroboration multi-domaines, détection de contradictions et séparation faits / interprétations / incertitudes.
8. Enregistrer les références et métadonnées de manière versionnée dans GitHub uniquement lorsque les règles de confidentialité et les droits le permettent.
9. Conserver la recherche indépendante du moteur : si un fournisseur de recherche est indisponible, les autres continuent et le chat reste utilisable.

Google et Wikipédia sont des sources de découverte ou de contexte, pas des garanties d'exactitude. Chrome et Edge sont des navigateurs, pas des bases documentaires. Les contenus sous abonnement, protégés ou privés ne sont pas réputés accessibles.

## 6. État du dépôt au moment de l'audit

### Déjà présents dans le code

- Application BERSA et page de chat existantes.
- Historique de conversation et mécanismes de continuation SSE.
- Architecture Transformer BERSA-LM-110M, tokenizer BPE, pipeline de données, entraînement, checkpoints, quantification, registre et runtime natif.
- Chargeur de modèle qui vérifie manifeste, empreintes, architecture et rapport d'évaluation.
- Fournisseur natif qui sait adapter un runtime BERSA déjà chargé au contrat de chat.
- Gestionnaire de cycle de vie du moteur natif et contrat de service de calcul.
- Recherche Web multi-sources, classement des sources, extraits, dates disponibles, liens, contrôle des divergences et garde-fous SSRF.
- La page de chat appelle déjà la recherche et ajoute les références trouvées au contexte de génération.
- Tests de parseurs Google/DuckDuckGo, recherche de plateformes publiques et de récupération de pages existent.

### Présents mais non conformes à la cible finale

- `bersa-ai/src/browser-engine.ts` contient encore un adaptateur WebLLM et des identifiants Qwen. Il s'agit d'un prototype historique, pas de BERSA-LM.
- Le chemin de chat hébergé appelle encore un fournisseur privé ; la route renvoie 503 lorsque le moteur privé n'est pas configuré.
- Un adaptateur de stockage sur disque local est exporté dans le sous-système natif. Il ne doit pas devenir la solution de stockage cible ; il devra être retiré du chemin public du produit après vérification de ses références.
- Des composants R2 et Supabase existent dans le dépôt historique, mais ne doivent pas être rendus obligatoires pour la cible GitHub + navigateur.

### Non démontrés à ce jour

- Poids BERSA-LM issus d'un entraînement réel et validés.
- Tokenizer final entraîné/approuvé sur le corpus définitif.
- Corpus de production complet avec droits d'entraînement vérifiés.
- Entraînement complet depuis zéro, rapport d'évaluation et benchmark mémoire réel.
- Exécution de BERSA-LM dans le navigateur sur les appareils visés.
- Écriture privée GitHub depuis l'application avec une authentification de production sécurisée.
- Affichage final des sources et liens dans chaque réponse du chat.
- Test bout en bout d'une question utilisateur jusqu'à une réponse réellement générée par BERSA-LM.

## 7. Étapes restantes — ordre d'exécution

| Étape | Travail | Critère de fin |
|---|---|---|
| A | Corriger les documents et supprimer les contradictions d'architecture | GitHub + navigateur devient la décision unique |
| B | Inventorier et retirer du parcours public les adaptateurs disque/R2/Supabase non retenus | Aucun stockage serveur local requis par le parcours cible |
| C | Implémenter le dépôt d'artefacts GitHub en lecture vérifiée, avec SHA-256, manifeste versionné et cache navigateur | Le chargeur peut lire les artefacts autorisés sans secret client |
| D | Définir et sécuriser le mécanisme d'écriture GitHub privé | Aucune clé dans le navigateur ; tests d'accès minimaux |
| E | Raccorder le runtime natif au navigateur via Web Worker, WebGPU et repli WASM/JS | Test d'inférence réel avec poids BERSA valides |
| F | Faire apparaître les sources réellement retournées dans le chat | Liens, titres et extraits consultables ; aucune source inventée |
| G | Renforcer la recherche multi-requêtes, les sources RDC/Afrique, éditeurs et réseaux publics | Tests de pertinence, diversité et provenance |
| H | Vérifier le corpus et les droits ; produire le tokenizer final | Jeu de données reproductible et légalement admissible |
| I | Mesurer mémoire et performance sur appareils réels | Pic mesuré et critères d'appareil définis |
| J | Entraîner BERSA-LM depuis zéro, sauvegarder et reprendre les checkpoints dans GitHub | Poids issus d'un vrai entraînement |
| K | Évaluer, publier et activer la version validée | Rapport d'évaluation et manifeste actif |
| L | Tester le chat complet, sécurité, mobile, reprise et qualité | Acceptation de bout en bout sans fournisseur tiers |

## 8. Règle d'avancement

Une étape n'est marquée terminée qu'après modification du code ou des documents concernés, tests adaptés, CI vérifiée lorsque disponible et preuve du résultat. Les commits et tests de code ne prouvent pas qu'un modèle a été entraîné. Aucun déploiement n'est effectué sans autorisation explicite.


## Principe éditorial obligatoire des réponses du chat

Les moteurs de recherche, sites web, plateformes, encyclopédies, éditeurs et publications ne sont que des sources documentaires. Ils ne constituent jamais en eux-mêmes la réponse à l'utilisateur. BERSA doit extraire et comprendre les informations utiles, confronter les sources, puis rédiger une réponse autonome, structurée, approfondie et en français naturel et soigné. La réponse commence par traiter directement la question ; elle explique les faits et raisonnements au lieu de recopier les titres, liens ou extraits. Les références et liens détaillés restent dans la section documentaire distincte sous la réponse. Le moteur doit distinguer notice, extrait et texte intégral réellement consulté, et ne jamais inventer des faits ou des références.

## Addendum — clarification impérative des contraintes de calcul (15 décembre 2026)

Cette clarification prévaut sur toute phrase antérieure du présent document qui ferait du téléchargement ou de l'exécution d'un modèle sur le téléphone de l'utilisateur une solution retenue.

- Le téléchargement de poids sur le téléphone, WebGPU et WASM comme moteur de conversation ne sont pas des solutions retenues pour le produit BERSA actuel.
- Aucun fournisseur de modèle externe (Gemini, OpenAI, Claude, Qwen hébergé, Workers AI ou autre) ne peut être présenté comme le moteur autonome BERSA-LM.
- Aucun serveur physique, GPU ou budget de calcul dédié n'est actuellement disponible ou autorisé comme prérequis implicite.
- Les connecteurs de recherche peuvent collecter, vérifier, classer et transmettre des informations provenant de sources publiques. Ils ne constituent pas, à eux seuls, un modèle génératif et ne peuvent pas être présentés comme une inférence BERSA-LM.
- Tant qu'un environnement d'inférence compatible et autorisé n'existe pas, le chat ne doit pas prétendre exécuter BERSA-LM, inventer des poids ou répondre comme si un modèle entraîné était chargé. Le statut doit rester indisponible pour l'inférence autonome, avec un diagnostic honnête.
- Le développement peut continuer sur les composants indépendants du calcul : recherche multi-sources, extraction et corroboration des informations, gestion des références, préparation/licences du corpus, tokenizer, entraînement reproductible, manifeste, intégrité des artefacts, évaluations et tests.
- La mise en service d'une véritable génération autonome exige une décision ultérieure sur une capacité de calcul réellement disponible. Aucun déploiement, achat, abonnement, migration ou activation de service ne doit être supposé.

**Conséquence :** l'architecture GitHub + navigateur demeure valable pour le code, les métadonnées et les artefacts autorisés, mais le sous-système d'inférence dans le navigateur n'est pas une solution produit approuvée. Le code browser-bersa-engine.ts et les anciens adaptateurs WebLLM/Qwen doivent rester hors du parcours actif tant qu'une décision explicite contraire n'est pas prise. Cette clarification ne prétend pas rendre le chat autonome en l'absence de moteur de calcul.
