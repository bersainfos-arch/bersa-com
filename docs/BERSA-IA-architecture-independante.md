# BERSA IA — Architecture d'indépendance progressive

## Décision de projet

BERSA IA doit rester dans l'application et le dépôt existants. Les utilisateurs ne doivent télécharger aucun modèle sur leur téléphone. Le chat ne doit pas dépendre de Gemini, ChatGPT ou d'un fournisseur externe de génération.

Cette indépendance est un objectif d'architecture à construire progressivement. Elle ne signifie pas que le code seul peut remplacer immédiatement un modèle linguistique : une génération généraliste de qualité nécessitera, à terme, un modèle propre à BERSA et des ressources de calcul hébergées.

## État constaté dans le dépôt

- Une recherche documentaire publique existe déjà dans `bersa-ai/src/public-web-research.ts`.
- Les connecteurs actuellement présents comprennent notamment Wikipédia, Crossref, OpenAlex, Open Library, Europe PMC, arXiv, GDELT et une recherche Web générale (selon la disponibilité des fournisseurs).
- La planification et le classement des requêtes/sources existent dans `bersa-ai/src/research/research-engine.ts`.
- Une mémoire locale, un historique de conversation et des fonctions d'analyse de données existent déjà.
- Le parcours du chat attend encore un moteur de génération : le serveur renvoie une erreur lorsque le moteur privé n'est pas configuré.
- Le moteur navigateur WebLLM impose un téléchargement de modèle sur l'appareil ; cette voie ne correspond pas à la décision du projet.

## Architecture cible

1. **Orchestrateur de requête** : détecter l'intention, le domaine, la langue et le besoin de fraîcheur.
2. **Recherche multi-sources** : interroger en parallèle des sources ouvertes et des moteurs accessibles légalement ; gérer délais, erreurs, limites et diversité.
3. **Récupération documentaire** : ouvrir les pages accessibles, extraire le texte utile et conserver les métadonnées et URL d'origine.
4. **Base de connaissances BERSA** : indexer les documents, dédupliquer, dater, attribuer une provenance et permettre la recherche dans les connaissances déjà collectées.
5. **Analyse et vérification** : comparer les sources, distinguer source primaire et secondaire, détecter les divergences et signaler les incertitudes.
6. **Production de réponse** : commencer par des réponses fondées sur les extraits réellement obtenus et des méthodes déterministes explicites ; ne jamais inventer une synthèse que les preuves ne permettent pas.
7. **Modèle propre BERSA** : préparer les jeux de données, évaluations et interfaces d'entraînement afin d'entraîner et d'héberger ultérieurement un modèle appartenant au projet.
8. **Interface** : afficher les sources réellement consultées et expliquer clairement lorsqu'aucune source exploitable n'a été obtenue.

## Contraintes non négociables

- Aucun téléchargement de modèle par l'utilisateur final.
- Aucun appel à Gemini, ChatGPT ou à un fournisseur d'IA pour générer les réponses.
- Ne pas utiliser Workers AI comme moteur conversationnel de substitution.
- Ne pas contourner les protections, connexions, paywalls ou conditions d'utilisation des sites.
- Ne pas présenter une simple recherche ou un assemblage de règles comme un modèle entraîné.
- Préserver les fonctionnalités existantes de BERSA et éviter les réécritures inutiles.
- Chaque changement doit être testé (tests, vérification TypeScript et build lorsque l'environnement le permet) avant d'être considéré comme validé.

## Ordre de réalisation

### Phase 1 — Rendre la recherche exploitable
- Faire de la recherche documentaire le parcours par défaut du chat.
- Ne pas interrompre la récupération au seul délai d'affichage : gérer séparément l'affichage progressif et la fin de la collecte.
- Conserver les sources et extraits structurés jusqu'à la réponse.
- Afficher les liens des sources effectivement obtenues, et non une liste théorique de fournisseurs.
- Ajouter des tests pour les pannes partielles, les délais et l'absence de résultats.

### Phase 2 — Base de connaissances
- Définir un format documentaire commun avec URL canonique, titre, fournisseur, date, extrait/contenu, date de collecte et statut de vérification.
- Dédupliquer et indexer les documents.
- Ajouter une recherche hybride par mots-clés et similarité, avec une première version lexicale qui ne requiert aucun modèle externe.

### Phase 3 — Réponses documentaires
- Construire un moteur de réponse fondé sur les preuves réellement collectées.
- Séparer faits, interprétations et points non établis.
- Inclure des références cliquables et ne jamais fabriquer de citations.
- Assurer une réponse de repli honnête si aucune donnée fiable n'est disponible.

### Phase 4 — Modèle BERSA
- Constituer des corpus autorisés et de qualité.
- Créer des jeux de tests en français et dans les langues prioritaires du projet.
- Évaluer compréhension, rédaction, fidélité aux sources et robustesse.
- Entraîner puis héberger un modèle propre lorsque les ressources de calcul le permettront.

## Critères d'acceptation de la première livraison

- Une question déclenche la recherche sans activation manuelle.
- Les erreurs d'une source n'empêchent pas les autres sources de répondre.
- Les sources affichées correspondent exactement aux résultats reçus.
- Une question avec résultats produit une réponse documentaire lisible et prudente.
- Une question sans résultats ne prétend pas avoir été vérifiée.
- Le chat ne demande pas de télécharger un modèle local.
- Les tests et la compilation passent avant toute annonce de livraison terminée.
