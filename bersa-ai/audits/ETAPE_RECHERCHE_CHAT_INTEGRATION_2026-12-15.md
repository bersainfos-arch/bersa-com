# Audit — intégration de la recherche documentaire au chat BERSA

Date : 15 décembre 2026  
Branche contrôlée : `icon-512.png`  
Commit de référence : `c5d91ca06f9ea4db79203d51e7cf3a6e2fdb8210`

## 1. Résultat des contrôles précédents

Le commit de référence possède deux exécutions GitHub Actions terminées avec succès :
- CI — TypeScript, tests et build : run `49653755869`
- Surveillance BERSA AI en production : run `49653755809`

Ces résultats valident le commit de référence, pas les changements futurs.

## 2. Éléments déjà présents

- `/api/bersa-ai/research` existe dans `src/server.ts`.
- Le serveur construit plusieurs requêtes ciblées, interroge DuckDuckGo, Bing, Google Web, Google News et des résultats sociaux publics indexés.
- Les résultats sont classés, dédupliqués et les deux meilleures pages sont enrichies par une lecture partielle.
- `bersa-ai/src/public-web-research.ts` expose `searchPublicWeb` et `buildResearchEvidenceContext`. Le contexte distingue les extraits de moteur, notices bibliographiques et pages effectivement lues.
- Le prompt serveur du chat impose déjà la synthèse, la hiérarchie des preuves, la distinction entre faits et hypothèses, et interdit de présenter les sites comme réponse.

## 3. Défaut fonctionnel confirmé

Le transport du chat `bersa-ai/src/browser-engine.ts` appelle `/api/bersa-ai/chat` avec les messages de conversation uniquement.

La route `handleBersaAIChat` dans `src/server.ts` ne déclenche pas la recherche et ne reçoit aucun champ de contexte documentaire. La recherche `/api/bersa-ai/research` est une route distincte.

Conséquence : l'existence de la recherche ne garantit pas que les éléments trouvés soient intégrés à la réponse du chat. Le raccordement de bout en bout reste à réaliser.

## 4. Exigences de réalisation

1. Déclencher la recherche à partir du dernier message utilisateur pertinent, sans rechercher pour les salutations ou commandes purement conversationnelles.
2. Faire parvenir au moteur uniquement le contexte documentaire synthétisé, jamais une liste brute de sites présentée comme réponse.
3. Encadrer et borner strictement la taille du contexte avant l'envoi au moteur.
4. Conserver les sources et leurs métadonnées séparées du texte de réponse afin que l'interface puisse les afficher distinctement.
5. Marquer explicitement les notices bibliographiques et extraits partiels ; ne jamais prétendre qu'une page entière a été lue si elle ne l'a pas été.
6. Si la recherche échoue, poursuivre seulement selon la politique produit retenue et signaler l'absence de recherche ; ne pas inventer de sources.
7. Respecter l'annulation de requête, les limites de débit, les contrôles d'origine et la protection contre les injections présentes dans les pages.
8. Ajouter des tests de bout en bout : requête pertinente, salutation sans recherche, recherche vide, recherche partiellement en échec, contexte trop volumineux, annulation, et absence de sources inventées.
9. Ne pas prétendre que la recherche remplace le moteur d'inférence BERSA-LM : elle fournit des éléments documentaires, pas les poids du modèle.

## 5. État de cette étape

- Audit du raccordement : terminé.
- Modification du transport chat et de l'interface des sources : non effectuée dans ce commit.
- Tests d'intégration du flux recherche → contexte → inférence : non effectués.
- Inférence autonome BERSA-LM : toujours non disponible tant qu'un modèle entraîné, validé et un hôte de calcul compatible ne sont pas raccordés.

## 6. Critère de clôture

Cette étape ne pourra être déclarée terminée qu'après le raccordement du contexte de recherche au flux du chat, l'exposition distincte des sources dans l'interface, les tests couvrant les cas ci-dessus et une CI verte sur le nouveau commit.
