# Phase 2 — Disponibilité du moteur natif BERSA

Date : 15 décembre 2026  
Branche : `icon-512.png`  
Périmètre : lecture du code et de la configuration versionnée uniquement. Aucun contrôle de production et aucun déploiement.

## Conclusion

Le code du moteur natif existe, mais **aucun raccordement opérationnel n'est configuré dans le dépôt**. Le Chat ne peut donc pas encore générer une réponse avec BERSA-LM. Le comportement actuel attendu est un refus explicite avec HTTP 503, sans bascule silencieuse vers Workers AI ou un autre modèle tiers.

## Constats vérifiés

### 1. Passerelle Cloudflare

Dans `wrangler.jsonc`, les liaisons déclarées sont :
- `AI` : liaison Workers AI ;
- `ASSETS` : ressources statiques.

Aucune liaison `BERSA_NATIVE_COMPUTE` ni liaison R2 d'artefacts BERSA n'est déclarée. Aucune variable `BERSA_AI_BASE_URL` ou `BERSA_AI_MODEL` n'est déclarée dans les variables versionnées.

Le handler `src/server.ts` sélectionne :
1. `BERSA_NATIVE_COMPUTE` si le Service Binding existe ;
2. à défaut, le serveur privé `BERSA_AI_BASE_URL` + `BERSA_AI_MODEL` ;
3. sinon, répond HTTP 503 avec un message d'indisponibilité.

La liaison `AI` Workers AI n'est pas utilisée pour les réponses du Chat. Les tests du serveur vérifient ce comportement fail-closed.

### 2. Composants natifs déjà présents

Le dépôt contient :
- `bersa-ai/src/native-provider.ts` : adaptation du runtime BERSA-LM au contrat de génération ;
- `bersa-ai/src/native-engine-manager.ts` : chargement, cycle de vie et déchargement du modèle ;
- `bersa-ai/src/native-compute-service.ts` : composition d'un service natif depuis un magasin d'artefacts ;
- `bersa-ai/src/r2-native-compute-service.ts` : chargement depuis un bucket R2 fourni par l'hôte ;
- `bersa-ai/src/native-compute-handler.ts` : endpoints privés de santé et de génération ;
- `bersa-ai/src/service-binding-provider.ts` : transport privé Worker-vers-Worker.

Le service natif exige une mesure explicite de la mémoire disponible avant de charger le modèle. Le gestionnaire ne télécharge pas de modèle et ne choisit pas de poids automatiquement.

### 3. Dépendances non disponibles dans le dépôt

Aucun élément versionné ne permet de confirmer :
- un hôte de calcul BERSA prêt à exécuter le runtime ;
- un budget RAM mesuré sur cet hôte ;
- un bucket R2 d'artefacts relié au service natif ;
- un artefact de poids BERSA-LM entraîné et validé ;
- un tokenizer final correspondant aux poids ;
- un manifeste de version active ;
- une liaison privée entre la passerelle et le service d'inférence.

## Décision technique

Ne pas ajouter de faux Service Binding, de nom de service supposé, de bucket fictif ou de variables de production inventées. Cela risquerait de casser le déploiement existant sans rendre le modèle disponible.

La voie préférée reste un hôte de calcul contrôlé par BERSA, avec magasin d'artefacts privé, budget mémoire mesuré, modèle validé et liaison privée. Le Service Binding Cloudflare ne doit être ajouté que si la cible de calcul retenue est réellement un autre Worker compatible ; il ne fournit pas à lui seul un GPU ni une capacité d'exécution native.

## Prochaine séquence obligatoire

1. Choisir et rendre disponible l'hôte de calcul privé (matériel ou serveur contrôlé par BERSA).
2. Mesurer sa RAM disponible et sa capacité de calcul avec un benchmark reproductible.
3. Vérifier la compatibilité réelle du runtime natif avec cet environnement.
4. Publier un premier artefact d'essai et son tokenizer correspondant dans un stockage privé.
5. Lancer le service natif en réseau privé et valider son endpoint de santé.
6. Relier la passerelle du Chat au service privé, puis effectuer un test de bout en bout.
7. Ne considérer le Chat comme opérationnel qu'après réception d'une réponse effectivement générée par les poids BERSA-LM validés.

## Statut

- Code de passerelle : présent et testé en CI.
- Composants d'inférence natifs : présents, non déployés.
- Configuration de liaison privée : absente.
- Artefact entraîné : non confirmé.
- Chat BERSA-LM opérationnel : non démontré.
- Déploiement : non effectué.

## Addendum — durcissement du contrat natif, CI vérifiée

Le contrat du service natif a été resserré et validé :

- L'endpoint de santé retourne HTTP 503 si le moteur n'est pas sain ou si l'identifiant de version active n'est pas valide. Il ne signale plus une disponibilité HTTP 200 lorsque le modèle n'est pas prêt.
- Le type de contenu JSON est vérifié sans sensibilité à la casse et accepte les paramètres MIME tels que `charset=utf-8`.
- Les corps JSON `null`, les tableaux et les types de contenu non JSON sont rejetés proprement avant le chargement du moteur.
- Le plafond par défaut de corps de requête passe à 256 000 octets afin de prendre en charge plusieurs messages de contexte, tout en conservant une limite stricte.
- Le plafond de génération du handler est aligné sur celui du fournisseur Service Binding : 4 096 tokens demandés au maximum. Le runtime natif applique ensuite sa propre limite effective `maximumNewTokens`; cela ne garantit donc pas 4 096 tokens générés.
- L'annulation du lecteur en cas de dépassement de taille ne masque plus l'erreur 413 si l'opération d'annulation échoue.

Tests ajoutés pour l'état de santé, les identifiants de version, les types MIME, les corps invalides, les contextes de plusieurs messages et les paramètres de génération.

Commits : `873c3205c34dbe53aa9b5923f14c3ba20051ef8a`, `cc0f7e975e302d4587950330fde7bacf5a04a64a`, `f40aa79474ea98fb3cdeebd7e39162f6b9d8288b`, `494f5bc39dce2cf2f8a31f1f376b35f35a8fd02c`, `c7a3f30e20cbe0d999b4d44bb14f3daef156b1b6`, `19fa600b0d94ff55d2d38530107a0a2afac588c0`, `667ff20eca26ab76a1b5db2f5829a698e5055760`, `238c3f09af955479c358e28bc8358ce1cd58c98d`, `9f42b0cb002bca61767b7825b1eee589883724a5`, `fa27d7de57b710b6a3d70e9e4206bd866604abe0`, `978b556ea22cc9a4f69cd660690d128d7c0bb73a`.

**Validation complète :** commit `978b556ea22cc9a4f69cd660690d128d7c0bb73a`, CI run `49610921805` — TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement, build et contrôles finaux réussis.

Ce résultat valide le contrat logiciel et les tests. Il ne signifie pas que le serveur privé ou un modèle entraîné sont déjà disponibles.

## Addendum — Cloudflare Containers considered for the compute host

The current Cloudflare Containers platform offers a possible alternative to provisioning a separate Linux server: a compute Worker can manage a Container through a Durable Object, and the existing BERSA application Worker can call the compute Worker through a private Service Binding. Current published sizes reach 12 GiB RAM, 4 vCPU and 20 GB disk, but require Workers Paid. Container local disk is ephemeral, so model weights and checkpoints still need persistent storage such as R2.

The platform documentation currently lists CPU, RAM and disk instance resources; it does not list a GPU instance option. This is therefore a candidate for CPU inference after benchmarking, not a confirmed training platform for BERSA-LM. The 1 GiB peak-memory target remains unproven.

No Cloudflare Containers or Durable Object configuration was added to the existing application. The repository's current `wrangler.jsonc` has no container, Durable Object or native compute Service Binding declaration. No account plan, bucket, service name or resource allocation is assumed.

Official sources:
- https://developers.cloudflare.com/containers/
- https://developers.cloudflare.com/containers/platform/limits/
- https://developers.cloudflare.com/containers/api/durable-object-container/
- https://developers.cloudflare.com/containers/platform/pricing/

**Étape 4 reste bloquée** jusqu'à confirmation d'un environnement de calcul réel : Workers Paid avec Containers et budget accepté, ou serveur Linux BERSA dédié.

### Correctif complémentaire — budget mémoire R2

Le constructeur du service natif R2 vérifie désormais que `availableMemoryBytes` est un entier sûr strictement positif, comme le constructeur storage-neutral. Une valeur absente, nulle, négative, non entière ou non finie est refusée avant de créer le service. Les tests couvrent l'absence, zéro et NaN.

CI complète réussie sur le commit `1953bd6c36e8b1d270ce661b4f11800ea4aa4b4d`, run `49611353736` : TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement, build et contrôles finaux réussis.


## Décision après contrainte de coût — 15 décembre 2026

La solution Cloudflare Containers / Workers Paid est retirée des prérequis. L'architecture par défaut doit fonctionner sans abonnement obligatoire : hôte Linux BERSA déjà disponible, Node.js/Bun, stockage local persistant, service natif privé et passerelle applicative existante. R2 et tout hébergement payant sont facultatifs. Une implémentation `BersaArtifactStore` sur système de fichiers local, avec confinement des chemins, permissions strictes, écritures atomiques, empreintes et tests de reprise, reste à réaliser avant de déclarer l'hôte local prêt.

Les fonctionnalités locales doivent être offline-first. Les recherches Google, Wikipédia, sites officiels et réseaux sociaux sont des extensions facultatives, jamais des dépendances nécessaires au chat local. L'absence de matériel BERSA reste un blocage physique, non une raison d'ajouter un abonnement payant.


## Vérification de l'étape stockage local — 15 décembre 2026

L'adaptateur `bersa-ai/model/filesystem-artifact-store.ts` et ses tests sont présents. Les contrôles couvrent la persistance, le remplacement atomique par fichier temporaire, les chemins de traversée, les liens symboliques et l'indépendance des buffers lus. Le module n'est pas exporté depuis le barrel commun afin de garder les imports Node.js exclusivement côté hôte privé.

CI complète réussie sur `02a39ad5d522cdc7dbdcd0a582d4139e5d177d92`, run `49612952248` : TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement, build et contrôles finaux. Le stockage local est donc validé au niveau du code et de la CI. Le raccordement au gestionnaire natif et la vérification sur un véritable hôte restent à faire.


## Composition du service natif local — 15 décembre 2026

Le point d'entrée `bersa-ai/src/filesystem-native-compute-service.ts` utilise désormais le stockage disque local avec le gestionnaire de moteur et le handler natif existants. Il ne charge aucun modèle lors de sa construction ; il attend la première requête de santé ou de chat, puis exige une version active vérifiée et le budget mémoire explicite. Les tests vérifient le démarrage paresseux, le refus de readiness sans artefact actif et le rejet d'un budget mémoire nul.

CI complète réussie sur `95247f012f169239179644834da5f2ef220875b3`, run `49613276902`. L'intégration logicielle du stockage local au service natif est validée. Le démarrage sur un hôte Linux réel, la mesure de mémoire et l'existence d'un modèle entraîné restent non démontrés.


## Architecture correction — GitHub code, Supabase data, serverless execution

The local filesystem storage prototype is removed because it conflicts with the user's target architecture. GitHub contains source code, features, algorithms, tests and serverless handlers. Supabase Database/Storage is the persistent data layer for application records, documents, authorized corpus, checkpoints, tokenizer, manifests and model weight shards. No physical BERSA machine is required in the target design; the existing application serverless runtime is the execution environment. R2/Containers and paid compute are not required.

New code: `bersa-ai/model/supabase-artifact-store.ts` adapts Supabase Storage to `BersaArtifactStore`; `bersa-ai/src/supabase-native-compute-service.ts` composes it with the existing native engine service. Unit tests are added. The privileged Supabase client must be injected server-side and never expose a service-role key to browser code. RLS and storage bucket policies must be defined before real data writes. CI and runtime quotas still need verification; serverless does not imply unlimited compute, and no 110M model readiness is claimed.
