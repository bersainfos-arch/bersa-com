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

## 3. Limites des transports actuels

Deux voies techniques existent dans le dépôt, mais aucune n'est confirmée opérationnelle en production :

1. **Adaptateur HTTP privé** : il attend un serveur distant compatible avec `/v1/models` et `/v1/chat/completions`, sur HTTPS avec jeton Bearer. Le handler natif BERSA actuel expose plutôt `/internal/bersa-ai/health` et `/internal/bersa-ai/chat`. Un adaptateur sécurisé entre ces deux contrats reste à finaliser avant de pouvoir les raccorder directement.
2. **Service Binding Cloudflare** : un prototype de transport privé Worker-vers-Worker est présent. Il n'est ni une obligation de l'architecture retenue, ni une capacité de calcul. Il ne doit pas être confondu avec Workers AI. Il ne sera utilisé que si la topologie réelle retenue par BERSA le justifie.

Le marqueur `x-bersa-internal-protocol` est un marqueur de version, pas un secret d'authentification. Le handler natif qui s'appuie sur ce marqueur doit rester derrière une frontière réseau privée ; il ne doit pas être exposé directement sur Internet.

## 4. Préconditions matérielles et mémoire

L'architecture BERSA-LM-110M représente environ 424,2 Mio de poids Float32. Le précontrôle mémoire prend désormais en compte le pic du chargement et le pic de l'inférence, dont le cache KV, la mémoire d'attention, les logits, le tokenizer et une réserve d'exécution.

Le budget fourni au chargeur doit provenir de mesures réelles de mémoire disponible pour le processus. Il ne faut pas confondre RAM installée et mémoire libre. Le précontrôle est une estimation de sécurité, pas une mesure de performance ni une garantie de débit.

Aucun hôte de calcul distant BERSA n'est actuellement confirmé comme disponible. Aucun entraînement 110M ne doit être lancé avant le pilote matériel, le benchmark CPU/RAM/disque/réseau et la validation du corpus.

## 5. État réel au 16 décembre 2026

**Présent et testé en CI :**
- runtime natif et tokenizer BPE ;
- pipeline logiciel de corpus, entraînement, checkpoints et évaluation ;
- validation des manifestes et empreintes ;
- gestionnaire de cycle de vie et streaming SSE ;
- annulation du flux propagée au runtime ;
- protection HTTPS et jeton privé pour les endpoints HTTP distants ;
- précontrôle mémoire du chargement et de l'inférence.

**Absent ou non démontré :**
- hôte de calcul distant contrôlé par BERSA et mesures réelles ;
- stockage privé d'artefacts configuré sur cet hôte ;
- corpus de production admis et autorisé ;
- tokenizer final appris sur ce corpus ;
- poids issus d'un entraînement réel et rapport d'évaluation ;
- version active de production chargée dans le runtime ;
- adaptateur sécurisé entre le handler natif et la passerelle du chat ;
- génération de bout en bout par les poids BERSA-LM réels.

Le CI valide le code et les tests synthétiques. Il ne constitue ni un entraînement, ni une preuve de disponibilité matérielle, ni une démonstration d'inférence réelle.

## 6. Étapes restantes obligatoires

1. Vérifier les migrations et le stockage dédié des artefacts sans modifier les données de production.
2. Obtenir un hôte distant contrôlé par BERSA et mesurer ses ressources réelles.
3. Finaliser un magasin d'artefacts privé adapté à cet hôte, avec confinement des chemins, écritures atomiques, permissions et tests de reprise.
4. Réaliser un pilote d'entraînement avec des données réellement autorisées ; mesurer débit, mémoire et qualité.
5. Entraîner et évaluer BERSA-LM, puis publier un manifeste et une version active vérifiés.
6. Finaliser l'adaptateur de transport sécurisé entre l'application et le handler natif.
7. Effectuer les tests de bout en bout : authentification, séparation des comptes, streaming, annulation, redémarrage, charge et absence d'appels IA tiers.
8. Développer BERSA Image séparément, après validation du moteur textuel.

Aucun hôte, bucket, secret, modèle, corpus ou déploiement fictif ne doit être ajouté pour faire passer un contrôle au vert.
