# Contrat du service de calcul natif BERSA

> **Statut de référence — 16 décembre 2026.** Ce document est aligné sur [ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md](./ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md). La cible est un service de calcul distant indépendant contrôlé par BERSA. Le téléphone reste une interface et ne télécharge/exécute pas les poids. Cloudflare Workers AI et les API d'inférence tierces sont exclus. Cloudflare peut héberger l'application existante, mais ne constitue pas le moteur BERSA-LM.

## 1. Rôle du service natif

Le service distant doit charger les poids BERSA-LM depuis un stockage privé contrôlé par BERSA, vérifier la version active, le manifeste, les empreintes SHA-256, l'architecture, le tokenizer et le rapport de validation, puis exécuter le runtime natif.

Le service doit rester inaccessible au public sans authentification. Le transport entre l'application BERSA et l'hôte doit passer par un réseau privé ou un tunnel contrôlé par BERSA. Si un endpoint HTTPS est utilisé, il doit exiger un jeton interne privé. Le jeton ne doit jamais être transmis au navigateur.

## 2. Composants logiciels déjà présents

- `bersa-ai/model/runtime.ts` : runtime natif borné, limites de mémoire, de contexte et de génération.
- `bersa-ai/model/active-model-loader.ts` : chargement d'une version active après vérification du manifeste, des empreintes, du tokenizer et du rapport de validation.
- `bersa-ai/src/native-provider.ts` : adaptation du runtime natif au contrat de fournisseur BERSA.
- `bersa-ai/src/native-engine-manager.ts` : chargement partagé, état de disponibilité et déchargement.
- `bersa-ai/src/native-compute-handler.ts` : endpoints internes de santé et de génération en flux SSE.
- `bersa-ai/src/native-compute-service.ts` et `r2-native-compute-service.ts` : compositions de service avec un magasin d'artefacts injecté.
- `bersa-ai/src/native-chat-sse.ts` : format SSE compatible avec le chat existant et annulation du calcul.
- `bersa-ai/src/local-provider.ts` : adaptateur HTTP distant compatible avec le protocole OpenAI, avec HTTPS obligatoire pour les hôtes distants et jeton privé.

Ces composants sont du code et des contrats testés. Ils ne prouvent pas qu'un hôte, un stockage configuré ou un modèle entraîné existe.

## 3. Transport distant et authentification

Le raccordement logiciel entre le fournisseur HTTP existant et le runtime natif est maintenant implémenté :

- Le handler natif expose `GET /v1/models` et `POST /v1/chat/completions` lorsqu'un `internalToken` est configuré.
- Ces routes exigent `Authorization: Bearer <jeton privé>` et refusent un jeton incorrect avant de charger le modèle.
- Le contrat prend en charge le streaming SSE et les réponses JSON non-streaming attendues par `createLocalBersaProvider`.
- Les factories `createBersaNativeComputeService` et `createBersaR2NativeComputeService` transmettent le jeton et l'identifiant de modèle au handler.
- Un test d'intégration relie le fournisseur HTTP existant au handler natif et vérifie la santé ainsi que le texte reçu.

Pour le futur raccordement, `BERSA_AI_BASE_URL` devra désigner la base HTTPS de cet hôte, `BERSA_AI_MODEL` devra correspondre exactement à `modelId`, et `BERSA_AI_INTERNAL_TOKEN` devra contenir le même secret privé que `internalToken` côté hôte. Ces valeurs restent des secrets/configurations serveur ; elles ne doivent pas être ajoutées au code source ni au navigateur.

Le marqueur `x-bersa-internal-protocol` reste un marqueur de version, pas un secret. Les routes historiques `/internal/bersa-ai/*` qui reposent sur ce marqueur seul doivent rester derrière une frontière réseau privée. Pour un accès distant HTTPS, utiliser les routes `/v1/*` avec le jeton interne privé.

Le Service Binding Cloudflare demeure un transport optionnel Worker-vers-Worker ; il n'est ni une obligation de l'architecture retenue, ni une capacité de calcul, et ne doit pas être confondu avec Workers AI.

## 4. Hôte BERSA contrôlé et stockage privé sur disque

Deux nouveaux modules permettent de préparer un hôte Node/Bun contrôlé par BERSA sans utiliser un binding Cloudflare :

- `model/filesystem-artifact-store.server.ts` : stockage privé sur disque, racine absolue, permissions de répertoire `0700` et de fichiers `0600`, refus des chemins relatifs/traversées/liens symboliques, publication atomique, refus d'écrasement des artefacts immuables et mises à jour limitées aux enregistrements de registre explicitement autorisés.
- `src/filesystem-native-compute-service.server.ts` : compose ce stockage avec le runtime natif et le handler HTTP privé existants. Le registre de versions PostgreSQL doit être fourni explicitement dans `model.registryControlPlane`. La mémoire libre est mesurée automatiquement au moment du chargement.

Exemple de composition côté processus privé BERSA :

```ts
import { resolveBersaPrivateHostModelProfile } from "./private-host-model-profile";
import { createBersaLMPrivateHostService } from "./bersa-lm-private-host.server";

const profile = resolveBersaPrivateHostModelProfile(process.env["BERSA_AI_MODEL"]);
const service = createBersaLMPrivateHostService({
  modelId: profile.config.name,
  model: {
    modelName: profile.config.name,
    config: profile.config,
    artifacts: {
      maximumArtifactBytes: 32 * 1024 * 1024,
      maximumTensorArtifactBytes: profile.maximumTensorArtifactBytes,
      maximumFloat32WeightBytes: profile.maximumTensorArtifactBytes,
    },
    runtime: {
      maximumWeightBytes: profile.maximumTensorArtifactBytes,
      maximumNewTokens: 128,
    },
  },
});

Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env["BERSA_NATIVE_COMPUTE_PORT"] || 8788),
  fetch: service.fetch,
});
```

Cet exemple est un contrat d'intégration, pas une configuration déployée. Sur l'hôte de calcul, `BERSA_MODEL_ARTIFACTS_DIR` désigne le répertoire privé, `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` le secret partagé, `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` le registre PostgreSQL, et `BERSA_AI_MODEL` l'alias exact. Côté serveur de l'application BERSA, `BERSA_AI_BASE_URL` désigne l'URL HTTPS de l'hôte et `BERSA_AI_INTERNAL_TOKEN` contient le même secret que `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN`. Aucun de ces secrets ne doit être exposé au navigateur. Le processus de calcul doit être lancé derrière un reverse proxy HTTPS privé ou un tunnel sécurisé et ne doit pas écouter publiquement sans authentification réseau.

Le service de calcul distant n'est pas le Worker Cloudflare. La composition disque mesure la mémoire libre de l'hôte et, si disponible, la limite restante du conteneur cgroup v1/v2 juste avant le chargement ; elle retient la valeur la plus basse. Cette mesure ponctuelle n'est pas une réservation et peut changer sous charge. Le stockage local doit résider sur un disque privé contrôlé par BERSA et être sauvegardé séparément. Le code ne crée ni serveur, ni capacité matérielle, ni base PostgreSQL.

## 5. Préconditions matérielles et mémoire

L'architecture BERSA-LM-110M représente environ 424,2 Mio de poids Float32. Le précontrôle mémoire prend désormais en compte le pic du chargement et le pic de l'inférence, dont le cache KV, la mémoire d'attention, les logits, le tokenizer et une réserve d'exécution.

Le budget fourni au chargeur doit provenir de mesures réelles de mémoire disponible pour le processus. Il ne faut pas confondre RAM installée et mémoire libre. Le précontrôle est une estimation de sécurité, pas une mesure de performance ni une garantie de débit.

Aucun hôte de calcul distant BERSA n'est actuellement confirmé comme disponible. Aucun entraînement 110M ne doit être lancé avant le pilote matériel, le benchmark CPU/RAM/disque/réseau et la validation du corpus.

## 6. État réel au 16 décembre 2026

**Présent et testé en CI :**
- runtime natif et tokenizer BPE ;
- pipeline logiciel de corpus, entraînement, checkpoints et évaluation ;
- validation des manifestes et empreintes ;
- gestionnaire de cycle de vie et streaming SSE ;
- annulation du flux propagée au runtime ;
- protection HTTPS et jeton privé pour les endpoints HTTP distants ;
- précontrôle mémoire du chargement et de l'inférence ;
- stockage privé sur disque avec écritures immuables/atomiques et contrôle des liens symboliques ;
- composition Node/Bun du service natif et mesure de RAM libre/cgroup v1/v2 juste avant le chargement.

**Absent ou non démontré :**
- hôte de calcul distant contrôlé par BERSA et mesures réelles ;
- répertoire privé d'artefacts effectivement configuré sur un hôte BERSA ;
- corpus de production admis et autorisé ;
- tokenizer final appris sur ce corpus ;
- poids issus d'un entraînement réel et rapport d'évaluation ;
- version active de production chargée dans le runtime ;
- génération de bout en bout par les poids BERSA-LM réels.

Le commit `a05f99e5b53102d6f96da4707dca9a9c1022f479` a passé le CI complet (run `49743457657`) : TypeScript, tests automatisés, tests conversationnels, tests des modèles et de l'entraînement, build et contrôle d'indépendance. Le CI valide le code et les tests synthétiques. Il ne constitue ni un entraînement, ni une preuve de disponibilité matérielle, ni une démonstration d'inférence réelle.

## 7. Étapes restantes obligatoires

1. Vérifier les migrations et le stockage dédié des artefacts sans modifier les données de production.
2. Obtenir un hôte distant contrôlé par BERSA et mesurer ses ressources réelles.
3. Configurer le répertoire privé sur le disque de cet hôte, transférer les artefacts d'une version réelle et vérifier les permissions, empreintes, capacité et sauvegardes.
4. Réaliser un pilote d'entraînement avec des données réellement autorisées ; mesurer débit, mémoire et qualité.
5. Entraîner et évaluer BERSA-LM, puis publier un manifeste et une version active vérifiés.
6. Déployer le handler sur un hôte BERSA réel, derrière HTTPS et un réseau privé/tunnel, avec un jeton interne fort.
7. Raccorder la passerelle du chat avec les paramètres serveur privés et effectuer les tests de bout en bout : authentification utilisateur, séparation des comptes, streaming, annulation, redémarrage, charge et absence d'appels IA tiers.
8. Développer BERSA Image séparément, après validation du moteur textuel.

Aucun hôte, bucket, secret, modèle, corpus ou déploiement fictif ne doit être ajouté pour faire passer un contrôle au vert.


## 8. Prévol d'entraînement adaptatif — mise à jour du 16 décembre 2026

Les modules suivants complètent le chemin d'entraînement privé :

- `model/private-host-capacity-measurement.server.ts` lit la mémoire libre de l'hôte, la limite restante cgroup lorsqu'elle existe, l'espace libre du volume `BERSA_MODEL_ARTIFACTS_DIR` et le nombre de processeurs disponibles. Il vérifie que le volume existe et qu'il est accessible, sans créer de dossier ni modifier son contenu.
- `trainBersaAdaptivelyOnMeasuredPrivateHost` mesure les ressources juste avant le prévol, sélectionne le plus grand profil candidat qui passe les contrôles mémoire/stockage, puis utilise le pipeline de corpus déjà protégé par l'admission et la revalidation des droits.
- Le budget mémoire d'entraînement comprend désormais l'estimation du modèle, la borne du tokenizer et la réserve d'exécution. La taille réelle du tokenizer sérialisé est vérifiée avant l'initialisation des poids ; les octets exacts du tokenizer sont renvoyés avec le résultat d'entraînement/reprise pour l'export du candidat.
- Les profils MICRO/NANO/SMALL/BASE/PLUS sont des architectures créées de zéro, non des modèles préentraînés. Le choix adaptatif ne prouve ni la qualité conversationnelle ni un débit utilisable. Les benchmarks réels restent obligatoires.

La CI complète du commit `ab304afa53ca1c8012dba766413d1c3a58322a37` est réussie (run `49765092098`) : TypeScript, tests automatisés, tests conversationnels, tests modèle/entraînement, build et contrôle d'indépendance. La surveillance associée est réussie (run `49765092269`).

Cette réussite valide les changements de code et les tests, pas une machine de calcul, un corpus réel, des poids entraînés ou une disponibilité de production. Les étapes externes de la section 7 restent indispensables.


## 9. Composition du service d'inférence sur hôte privé BERSA

Le point d'entrée serveur `bersa-ai/src/bersa-lm-private-host.server.ts` ajoute la composition dédiée à un hôte Node/Bun contrôlé par BERSA :

- stockage local via `BERSA_MODEL_ARTIFACTS_DIR` ;
- registre PostgreSQL autoritaire fourni par `getServerBersaModelRegistry()` ;
- lecture dynamique de la mémoire disponible sur l'hôte/cgroup avant chargement du modèle ;
- authentification du service par `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` (au moins 32 caractères) ;
- chargement exclusivement d'une version active, validée, avec manifeste, fragments et tokenizer intègres.

La fonction `createBersaLMPrivateHostService` construit le handler et ne démarre **pas** de serveur HTTP, n'ouvre aucun port et ne déploie rien. L'exploitant doit le monter sur un listener privé/loopback, configurer le reverse proxy privé et protéger les variables secrètes. Ne jamais exposer directement ce handler sur Internet.

Cette composition n'utilise ni Cloudflare Workers AI, ni API d'inférence externe. Elle ne rend pas le modèle disponible tant qu'une version BERSA réelle n'a pas été entraînée, évaluée, enregistrée et explicitement activée.


### Variables et prérequis PostgreSQL pour la composition privée

Le nouveau point d'entrée `createBersaLMPrivateHostService` utilise `getServerBersaModelRegistry()`, lequel dépend de `src/integrations/supabase/client.server.ts`. L'hôte privé doit donc recevoir, dans son environnement serveur uniquement :

- `SUPABASE_URL` ;
- `SUPABASE_SERVICE_ROLE_KEY` (clé privilégiée, jamais dans le navigateur, jamais dans les variables publiques `VITE_*`) ;
- `BERSA_MODEL_ARTIFACTS_DIR` ;
- `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` (au moins 32 caractères).

La migration `drizzle/migrations/0021_bersa_ai_transactional_model_registry.sql` doit être appliquée et vérifiée sur la base cible avant l'enregistrement/activation. Elle n'a pas été appliquée par les modifications de code présentées ici. Le contrôle CI de migration des mémoires reste indépendant et a été ignoré.

Sur la passerelle de l'application BERSA, la configuration existante de `src/server.ts` attend `BERSA_AI_BASE_URL`, `BERSA_AI_MODEL` et `BERSA_AI_INTERNAL_TOKEN`. Le secret doit être identique à `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` sur l'hôte privé. L'URL distante doit être HTTPS et accessible par un réseau/tunnel privé ; le handler du moteur ne doit pas être publié directement.

## 8. Lanceur exécutable du service privé

Un point d'entrée Bun est maintenant fourni dans `bersa-ai/scripts/start-private-host.ts` et exposé par :

```bash
bun run bersa:host:start
```

Le lanceur :
- valide la configuration privée existante (`BERSA_MODEL_ARTIFACTS_DIR`, URL Supabase HTTPS, clé service-role et jeton interne) ;
- utilise explicitement l'architecture `BERSA-LM-110M` ;
- écoute uniquement sur `127.0.0.1`, jamais directement sur une interface publique ;
- exige un reverse proxy ou tunnel privé pour fournir HTTPS et l'accès distant ;
- laisse le chargeur refuser l'inférence si aucune version validée n'est active.

Variables attendues sur l'hôte : `BERSA_MODEL_ARTIFACTS_DIR`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` (au moins 32 caractères), et facultativement `BERSA_AI_MODEL` (doit être `BERSA-LM-110M`) et `BERSA_NATIVE_COMPUTE_PORT` (8788 par défaut).

Avant le démarrage, exécuter `bun run bersa:host:preflight` sur le même hôte. Le lanceur n'entraîne pas, ne promeut pas et n'active pas un candidat ; il sert uniquement une version déjà activée et validée. Ne pas renseigner les secrets dans le dépôt Git ou dans des variables navigateur.
