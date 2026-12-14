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
- `src/local-provider.ts` : adaptateur serveur pour un modèle auto-hébergé compatible OpenAI.
- `docs/ARCHITECTURE.md` : architecture, sécurité et étapes de réalisation.

## Configuration future

Le fournisseur local reçoit son adresse et le nom du modèle par configuration serveur :

- `BERSA_AI_BASE_URL` : URL privée du serveur d'inférence.
- `BERSA_AI_MODEL` : identifiant du modèle déployé.

Aucune clé Gemini, Groq ou autre clé commerciale n'est requise par cet adaptateur. Ne jamais exposer l'adresse privée du serveur ni une éventuelle authentification interne au navigateur.

## État

Phase 1 — fondation isolée : contrats et adaptateur local initial créés.

Phases suivantes :
1. Choix et validation du modèle libre adapté aux ressources disponibles.
2. Mise en place du serveur d'inférence et tests de charge.
3. Ajout des capacités de rédaction longue, reprise, contrôle du plan et compteur de mots.
4. Évaluation de qualité en français et sur les corpus juridiques/scientifiques africains.
5. Tests de sécurité, confidentialité, stabilité et coûts.
6. Intégration contrôlée dans BERSA, sans retirer Gemini/Groq avant décision explicite.

Tant que ces phases ne sont pas validées, ce dossier reste inactif et indépendant.
