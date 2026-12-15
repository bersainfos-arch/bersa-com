> **DÉCISION ARCHITECTURALE EN VIGUEUR — GitHub + navigateur (15 décembre 2026).**  
> Ce README conserve ci-dessous des notes historiques sur les prototypes WebLLM/Qwen. Elles ne décrivent PAS le fonctionnement cible ni un chat actuellement opérationnel. La cible est le modèle indépendant BERSA-LM, exécuté prioritairement dans le navigateur (WebGPU, puis WASM/JavaScript si les ressources le permettent), avec GitHub comme source de vérité des ressources versionnées. Aucun modèle Qwen/WebLLM, Gemini, OpenAI, Workers AI, serveur physique, stockage local serveur, R2 ou Supabase Storage ne doit être requis pour l'inférence finale. Les données privées ne vont jamais dans le dépôt public. Le chat BERSA-LM reste non opérationnel tant que les poids entraînés et le runtime navigateur n'ont pas passé les tests de bout en bout. Voir [l'architecture de référence](./docs/ARCHITECTURE_GITHUB_BROWSER.md).

# BERSA AI — moteur indépendant

BERSA AI est un sous-système séparé du moteur de rédaction principal de BERSA.

## Fonctionnement actuel

Le chat autonome utilise **WebLLM** pour exécuter un modèle à poids ouverts directement dans le navigateur, avec WebGPU.

- Modèle de départ : `Qwen2.5-1.5B-Instruct-q4f16_1-MLC`.
- Aucun appel à Gemini, Groq, OpenAI ou à la route `/api/writer` pour les conversations BERSA AI.
- Aucune clé API commerciale.
- Le modèle est téléchargé lors de la première activation, puis mis en cache par le navigateur.
- Les messages et la génération sont traités localement sur l'appareil.
- Le chargement initial requiert une connexion Internet ; l'inférence locale ultérieure peut fonctionner hors ligne tant que les fichiers du modèle restent disponibles dans le cache.

## Compatibilité et limites

WebGPU, HTTPS, un navigateur compatible, de la mémoire graphique et suffisamment d'espace de stockage sont nécessaires. La présence de WebGPU ne garantit pas que l'appareil dispose de ressources suffisantes : le chargement doit être validé sur chaque catégorie d'appareil.

Le modèle 1.5B est un compromis de départ pour les appareils modestes. Il peut répondre à de nombreuses demandes courantes, mais sa qualité et sa capacité de raisonnement sont limitées par rapport à de grands modèles. Il ne peut pas garantir de répondre correctement à toutes les demandes, ne connaît pas nécessairement les événements récents et ne réalise pas de recherche Internet en direct.

## Structure

- `src/browser-engine.ts` : adaptateur navigateur WebLLM, vérification WebGPU, chargement et génération en flux.
- `src/types.ts`, `src/provider.ts` : contrats indépendants.
- `src/local-provider.ts` : ancien adaptateur de serveur auto-hébergé ; non utilisé par le chat local.
- `src/writing/` : briques préparatoires pour les plans, types de documents, rédaction par section, contrôle de qualité, comptage et reprise.
- `docs/ARCHITECTURE.md` : architecture et étapes de validation.

## Rédaction

Les outils de rédaction préparés dans `src/writing/` doivent être raccordés progressivement au modèle local : document par type, plan approuvé immuable, rédaction rubrique par rubrique, contrôle du volume, sauvegarde et reprise. Cette intégration ne doit pas modifier l'Atelier ni les moteurs IA déjà utilisés par les autres fonctionnalités de BERSA.

## Sécurité et confidentialité

- Ne pas ajouter de clé API commerciale.
- Ne pas envoyer les conversations au serveur de rédaction principal.
- Ne pas exposer ni journaliser les documents privés.
- Conserver les historiques dans l'espace local du navigateur, séparés par compte lorsque l'authentification est disponible.
- Informer l'utilisateur lorsqu'un appareil ou navigateur ne peut pas exécuter le modèle.

## État de validation

Le branchement du chat local et l'interface de chargement sont ajoutés dans une branche de développement. Le fonctionnement réel doit encore être vérifié par les tests TypeScript/build et par des essais sur Chrome/Edge, notamment sur Android. Ne pas déclarer le moteur opérationnel sur tous les appareils avant ces essais.

Étapes suivantes :
1. Vérifier le chargement WebLLM et les réponses réelles sur les appareils compatibles.
2. Améliorer la sélection du modèle en fonction des capacités matérielles.
3. Raccorder les outils de rédaction existants à l'inférence locale.
4. Ajouter une recherche documentaire sourcée distincte, sans prétendre que le modèle local consulte le Web.
5. Tester la stabilité, l'annulation, la reprise, la qualité en français et la confidentialité.

## Modèles locaux et fichiers

Deux profils de modèle WebLLM sont proposés dans l'interface :

- `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` : profil léger, mémoire graphique estimée autour de 945 Mo ; réponses plus simples.
- `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` : profil équilibré, mémoire graphique estimée autour de 1,6 Go ; modèle par défaut.

Ces valeurs sont des estimations de mémoire publiées par le catalogue WebLLM, pas des tailles exactes de téléchargement ni une garantie de compatibilité. La sélection est conservée dans le navigateur. Pour changer de modèle après activation, il faut recharger la page avant de charger le nouveau profil.

La bibliothèque locale peut extraire du texte depuis PDF, DOCX, XLSX, TXT, Markdown, CSV, JSON, XML, HTML et images. Les classeurs XLSX sont lus sur l’appareil avec SheetJS : jusqu’à 30 feuilles, 10 000 lignes et 200 colonnes par feuille. Les noms de feuilles, tableaux, statistiques descriptives et aperçus sont conservés dans le dossier local. Le premier chargement du module Excel nécessite Internet ; les valeurs de formules sont celles enregistrées dans le classeur (valeurs calculées en cache). Les anciens fichiers XLS ne sont pas encore pris en charge. Tesseract effectue une OCR française/anglaise sur les images et sur les PDF scannés (huit premières pages au maximum). L'OCR extrait les caractères visibles ; elle ne constitue pas une compréhension visuelle générale des images. Le premier chargement des langues nécessite Internet.

La recherche publique est désormais un pipeline multi-sources : Google, Bing, DuckDuckGo, Google News, Wikipédia/Wikimedia, Crossref, OpenAlex, Open Library, Europe PMC, arXiv, GDELT et des annuaires d'éditeurs/revues. La découverte des publications publiques sur Reddit, YouTube, X/Twitter, Facebook, LinkedIn, Instagram et TikTok passe par les pages indexées ; aucun accès privé ou contournement de connexion n'est permis. Les résultats sont classés selon leur pertinence, leur autorité, leur fraîcheur lorsque la date est disponible et la diversité des domaines. Les extraits de moteurs, notices bibliographiques et pages effectivement récupérées sont distingués. Le code d'affichage des titres, domaines, extraits et liens des sources sous les réponses a été ajouté ; la CI et les essais réels dans les navigateurs restent à valider.

Références techniques : catalogue officiel des modèles WebLLM : https://webllm.mlc.ai/models/.
## Analyse de données locale

Les fichiers CSV, JSON et XLSX importés peuvent être résumés sans API : nombre de lignes, colonnes, valeurs numériques, valeurs manquantes/non numériques, somme, minimum, maximum et moyenne. Les statistiques sont ajoutées au contexte du modèle lorsque le nom ou le contenu du fichier correspond à la question. Il s'agit d'un résumé descriptif ; les conclusions statistiques, les causalités et les prévisions ne sont pas déduites automatiquement.

## Direction retenue : BERSA-LM natif

Le prototype WebLLM décrit plus haut reste dans le dépôt pour préserver le travail existant, mais il ne constitue pas la cible finale du projet indépendant. La cible est le modèle propre **BERSA-LM**, défini et entraîné à partir du code, des corpus autorisés et des poids produits par BERSA. Aucun modèle tiers ne doit être téléchargé sur le téléphone comme condition de fonctionnement du futur Chat natif.

Les composants natifs préparés dans `model/` comprennent l'architecture Transformer, le tokenizer BPE, l'entraînement, les checkpoints, l'évaluation, le registre des versions, le chargement des artefacts et le runtime d'inférence. Le modèle de référence `BERSA-LM-110M` est une architecture définie dans le code ; sa définition ne signifie pas que ses poids ont déjà été entraînés.

### Couche de raccordement ajoutée

- `src/native-provider.ts` adapte le runtime BERSA au contrat de conversation existant.
- `src/native-engine-manager.ts` gère le chargement unique, l'état prêt/indisponible, les nouvelles tentatives et la libération du runtime.
- `src/native-chat-sse.ts` transforme les fragments du fournisseur natif en événements SSE compatibles avec le format de réponse du Chat actuel.
- Les tests associés couvrent le cycle de vie, l'adaptateur natif et le format SSE.

Cette couche est une préparation d'intégration : **elle n'est pas encore appelée par `src/server.ts`**. Le Chat de production n'est donc pas encore alimenté par BERSA-LM.

### Conditions avant activation sur Cloudflare

Le modèle 110M en float32 représente environ 424 Mio de poids seuls, avant les buffers de chargement, les activations et la mémoire du Worker. Cloudflare Workers ne doit pas être supposé capable de charger ou d'exécuter ce modèle complet. R2 peut stocker les artefacts BERSA, mais le stockage ne fournit pas la mémoire de calcul nécessaire.

L'activation attend donc :
1. un corpus réel, autorisé et vérifié, avec tokenizer entraîné ;
2. des poids réellement entraînés et un checkpoint récupérable ;
3. une évaluation indépendante réussie avant promotion d'une version active ;
4. un hôte de calcul compatible avec la mémoire et les limites d'exécution du modèle ;
5. le raccordement du gestionnaire au serveur seulement après validation de cet environnement.

Aucun test automatisé ni build n'est déclaré réussi tant qu'il n'a pas été exécuté. Aucun modèle entraîné ou déploiement de production n'est revendiqué à ce stade.


## Architecture cible GitHub + navigateur

La décision actuelle est GitHub comme centre de stockage/versionnement du code et des ressources techniques BERSA, avec exécution prioritaire de BERSA-LM dans le navigateur (WebGPU, puis WebAssembly/JavaScript si possible). Aucun serveur physique ou stockage sur disque local n'est un prérequis. Les adaptateurs historiques WebLLM/Qwen, serveur privé, R2 et stockage Supabase ne constituent pas la cible finale. Les conversations et données privées ne doivent jamais être publiées dans un dépôt public ; les écritures dans un dépôt privé nécessitent une autorisation sécurisée, sans jeton dans le navigateur. Voir [Architecture GitHub + navigateur](./docs/ARCHITECTURE_GITHUB_BROWSER.md) et le [programme de finalisation](./PLAN_FINALISATION_BERSA_IA.md).


Le dépôt GitHub BERSA actuellement utilisé est public. Ne jamais y enregistrer des conversations privées ou des documents confidentiels. Le lecteur `github-artifact-store.ts` est en lecture seule ; les écritures dans un dépôt privé nécessitent une autorisation sécurisée qui ne doit jamais être exposée dans le navigateur.
