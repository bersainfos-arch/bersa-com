# BERSA AI — moteur indépendant

Ce dossier contient le futur moteur d'intelligence artificielle autonome de BERSA. Il est volontairement isolé du moteur actuellement utilisé par l'application.

## Règle de coexistence

- Gemini et Groq continuent de fonctionner comme avant.
- Aucun fichier de l'application existante n'est remplacé par ce dossier.
- Aucun écran, route, bouton ou flux de rédaction existant n'est modifié.
- BERSA AI ne devient pas le moteur actif tant que les tests et la validation ne sont pas terminés.
- Les futures connexions se feront par un adaptateur explicite, après validation.

## Objectif technique

Construire un moteur capable d'utiliser un modèle à poids ouverts hébergé sur une infrastructure contrôlée par BERSA, via un serveur d'inférence compatible avec l'API OpenAI (par exemple vLLM ou Ollama configuré en mode compatible).

Le moteur applicatif n'aura pas besoin d'une clé API commerciale. Il communiquera avec le serveur d'inférence privé de BERSA. L'hébergement du modèle et sa puissance de calcul restent toutefois nécessaires.

## Structure

- `src/types.ts` : contrats communs des messages, requêtes et fournisseurs.
- `src/provider.ts` : interface minimale d'un fournisseur de modèle.
- `src/local-provider.ts` : adaptateur serveur historique, non utilisé par le chat local.
- `src/browser-engine.ts` : adaptateur WebLLM exécuté dans le navigateur, avec vérification WebGPU, chargement du modèle et réponses en flux.
- `docs/ARCHITECTURE.md` : architecture, sécurité et étapes de réalisation.

## Configuration future

Le fournisseur local reçoit son adresse et le nom du modèle par configuration serveur :

- `BERSA_AI_BASE_URL` : URL privée du serveur d'inférence.
- `BERSA_AI_MODEL` : identifiant du modèle déployé.

Aucune clé Gemini, Groq ou autre clé commerciale n'est requise par cet adaptateur. Ne jamais exposer l'adresse privée du serveur ni une éventuelle authentification interne au navigateur.

## État

Phase 1 — adaptateur de modèle local et branchement du chat réalisés dans la branche de développement. Le chargement réel du modèle et la génération doivent encore être vérifiés dans un navigateur compatible WebGPU et sur des appareils mobiles réels.

Étapes de validation restantes :
1. Vérifier le chargement du modèle sur Chrome/Edge avec WebGPU et mesurer les limites sur Android.
2. Tester les réponses en français, la mémoire de conversation, l'annulation et la reprise après rechargement.
3. Raccorder progressivement les briques de rédaction longue, plan approuvé, compteur de mots et sauvegarde, sans modifier l'Atelier existant.
4. Ajouter une recherche documentaire sourcée distincte : le modèle local seul ne dispose pas d'un accès Internet en direct.
5. Tester la confidentialité, les performances et les erreurs de chargement avant publication.

Tant que ces phases ne sont pas validées, ce dossier reste inactif et indépendant.


## Capacités rédactionnelles préparées

Le sous-dossier `src/writing` contient désormais des briques indépendantes :
- profils documentaires distincts (mémoire, thèse, article, rapport, dissertation, protocole, livre et études) ;
- validation du plan approuvé et détermination de la prochaine rubrique non rédigée ;
- comptage déterministe des mots et mesure de l'écart à l'objectif ;
- grille de contrôle qualité (structure, cohérence, références, longueur et répétitions) ;
- consignes de rédaction longue par rubrique, avec interdiction d'inventer des références ;
- points de sauvegarde et réassemblage du document selon l'ordre du plan.

Le composant de présentation du tableau de bord se trouve dans `src/components/BersaAIDashboardPanel.tsx`. Il n'appelle aucun fournisseur IA et n'ouvre aucune fonction de rédaction. Il indique clairement que BERSA AI est en construction et non connecté à l'Atelier.

Des tests unitaires couvrent le comptage des mots, la validation du plan, le contrôle qualité, la reprise et le verrouillage des consignes de rédaction. Le dossier est inclus dans le périmètre TypeScript du projet.\n\nCes briques sont préparatoires : elles ne sont pas encore utilisées par Gemini, Groq ou les fonctionnalités existantes. Le moteur indépendant devra être évalué et testé avant toute intégration.
