# Architecture de BERSA AI

## 1. Principe de séparation

BERSA AI est un sous-système autonome du dépôt. La première phase ne doit importer aucun composant de l'Atelier de rédaction, modifier aucune route existante, ni remplacer les fournisseurs Gemini/Groq.

Le système actif reste inchangé. Le futur raccordement se fera au moyen d'un adaptateur dédié, après validation.

## 2. Architecture cible

Application BERSA (interface existante)
    -> couche d'intégration BERSA AI (à créer après validation)
        -> API serveur BERSA AI
            -> orchestrateur de tâches
                -> fournisseur de modèle auto-hébergé
                    -> serveur d'inférence privé (vLLM / Ollama)
                        -> modèle à poids ouverts

Services complémentaires à construire séparément :
- recherche documentaire et récupération de sources (RAG) ;
- bibliothèque de documents autorisés ;
- mémoire de session contrôlée ;
- suivi des tâches longues et reprise idempotente ;
- contrôle de longueur et validation de sortie ;
- journalisation sans secrets ni contenus sensibles inutiles.

## 3. Indépendance des clés

Le fournisseur initial utilise une URL serveur et un identifiant de modèle. Il n'utilise pas de clé Gemini, Groq ou OpenAI. Si le serveur privé exige ultérieurement une authentification interne, elle devra rester côté serveur et ne pas être confondue avec une clé API commerciale.

L'absence de clé API ne signifie pas absence de coûts : le modèle doit être exécuté sur une machine ou un hébergeur disposant des ressources CPU/GPU nécessaires.

## 4. Sécurité

- Ne jamais mettre les secrets dans le code source, les fichiers publics ou le navigateur.
- Restreindre l'accès au serveur d'inférence au serveur BERSA.
- Valider les entrées, tailles de documents et paramètres de génération.
- Respecter l'annulation client et les limites de temps.
- Isoler les données par utilisateur et par génération.
- Ne pas journaliser les clés, jetons, documents privés ou prompts complets.
- Prévoir des limites de concurrence et de consommation.

## 5. Étapes et critères de sortie

### Phase 1 — Fondation isolée
Contrats TypeScript et adaptateur HTTP compatibles avec un serveur local OpenAI-compatible. Aucun raccordement à l'application.

### Phase 2 — Modèle et infrastructure
Mesurer les ressources disponibles, choisir un modèle libre selon la qualité en français, la fenêtre de contexte et la capacité de rédaction longue. Déployer un serveur privé reproductible.

### Phase 3 — Moteur de rédaction
Construire orchestration, génération en flux, sauvegarde incrémentale, reprise au dernier segment, respect strict du plan approuvé, contrôle du nombre de mots et arrêt/reprise.

### Phase 4 — Recherche et connaissances
Ajouter une recherche sourcée et un RAG documenté. Séparer les résultats vérifiés des réponses générées.

### Phase 5 — Évaluation
Tests automatisés, tests de charge, tests de reprise après panne, tests d'isolation des utilisateurs, évaluation humaine de la qualité.

### Phase 6 — Intégration
Créer une passerelle de compatibilité avec les fonctionnalités existantes. Activer d'abord en environnement de test ou pour un groupe limité. Gemini/Groq restent disponibles comme moteurs existants tant qu'une décision explicite de migration n'est pas prise.

## 6. Limites de cette première livraison

La fondation ne contient pas encore de modèle, de serveur d'inférence, de corpus documentaire ni d'interface utilisateur. Elle ne peut donc pas encore générer de texte. Elle prépare une base propre, sans perturber le produit en production.
