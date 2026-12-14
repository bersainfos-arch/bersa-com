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

La recherche publique facultative interroge Wikipédia en français et Crossref. Elle ne remplace pas un moteur de recherche généraliste et ne garantit pas l'exhaustivité des résultats. Les réponses doivent distinguer les extraits trouvés des connaissances du modèle.

Références techniques : catalogue officiel des modèles WebLLM : https://webllm.mlc.ai/models/.
## Analyse de données locale

Les fichiers CSV, JSON et XLSX importés peuvent être résumés sans API : nombre de lignes, colonnes, valeurs numériques, valeurs manquantes/non numériques, somme, minimum, maximum et moyenne. Les statistiques sont ajoutées au contexte du modèle lorsque le nom ou le contenu du fichier correspond à la question. Il s'agit d'un résumé descriptif ; les conclusions statistiques, les causalités et les prévisions ne sont pas déduites automatiquement.