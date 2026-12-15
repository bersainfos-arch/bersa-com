# Validation — registre documentaire BERSA et stockage Supabase

Date : 15 décembre 2026  
Branche : `icon-512.png`  
Commit d'intégration testé : `841e00fbc1dfac73e49afebe85587f73b1fdf90d`  
Workflow CI : `49665643826`

## Résultats vérifiés

Le workflow CI du commit est terminé avec succès :

- vérification TypeScript ;
- tests automatisés ;
- tests du cœur conversationnel BERSA ;
- tests des composants BERSA-LM, entraînement et BERSA Image ;
- build de production ;
- contrôle d'indépendance des moteurs.

Le test d'intégration `dossier-source-registry-supabase.test.ts` exerce le parcours découverte → registre → adaptateur de stockage : écriture initiale, relecture, seconde synchronisation sans doublon, actualisation du registre et refus d'écriture dans les chemins de documents bruts.

Ces tests utilisent un compartiment simulé en mémoire. Ils ne prouvent pas qu'un compartiment Supabase réel est créé, configuré ou accessible.

## Ce qui existe dans le dépôt

- `src/integrations/supabase/client.server.ts` expose un client administratif Supabase uniquement côté serveur, à partir de `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`.
- `bersa-ai/model/supabase-artifact-store.ts` fournit un adaptateur de stockage qui reçoit un bucket en dépendance.
- `bersa-ai/src/supabase-native-compute-service.ts` compose un service de calcul natif avec un bucket fourni et le registre PostgreSQL serveur.

## Ce qui n'est pas encore démontré

- Aucun nom de compartiment dédié au corpus BERSA n'est configuré dans le code versionné.
- Aucun raccordement du registre documentaire au client administratif Supabase n'est construit dans le parcours serveur.
- Aucun test d'intégration sur le vrai projet Supabase n'a été exécuté.
- Aucune collecte réelle de notices n'a été persistée.
- Aucun texte intégral n'a été admis au corpus et aucun document n'est déclaré autorisé pour l'entraînement.

Les compartiments applicatifs existants `books` et `community` ne doivent pas être réutilisés pour les artefacts ou le corpus BERSA-LM.

## Garde-fous avant raccordement réel

1. Confirmer un compartiment privé exclusivement réservé aux artefacts BERSA AI.
2. Vérifier ses règles d'accès et sa politique de sauvegarde.
3. Construire un adaptateur serveur dédié qui utilise le client administratif uniquement côté serveur et qui refuse les compartiments applicatifs réservés.
4. Tester lecture/écriture/relecture sur ce compartiment avec un objet de test non sensible.
5. Connecter ensuite la synchronisation des candidats, en gardant `trainingEligible: false` par défaut.
6. Ne récupérer aucun texte intégral et ne lancer aucune admission sans vérification humaine des droits.

## Décision

La validation logicielle est terminée. Le raccordement réel au stockage documentaire est bloqué par l'absence d'un compartiment dédié confirmé. Aucun changement de production, création de compartiment, modification de politique ou migration n'est effectué par cette étape.

## Extension serveur — commit(s) de travail suivants

Les fichiers suivants ont maintenant été ajoutés sur la branche :

- `bersa-ai/model/supabase-artifact-store.server.ts` : point d'entrée serveur qui lit exclusivement `BERSA_AI_STORAGE_BUCKET`, utilise le client administratif existant et impose le préfixe `bersa-ai/`.
- `bersa-ai/model/supabase-artifact-store.server.test.ts` : tests du nom de compartiment, du préfixe, du refus des compartiments réservés et de l'échec fermé lorsque la variable manque.
- `bersa-ai/model/dossier-source-registry-supabase.server.ts` : composition serveur explicite de la synchronisation du registre. Elle résout le stockage avant toute découverte réseau.
- `bersa-ai/model/dossier-source-registry-supabase.server.test.ts` : vérifie que l'absence de configuration bloque la découverte.

La variable attendue est `BERSA_AI_STORAGE_BUCKET`. Elle doit désigner un compartiment privé dédié, par exemple `bersa-ai-private`; cet exemple est un nom de configuration possible, pas l'affirmation qu'un compartiment de ce nom existe.

## Limites qui demeurent

- L'adaptateur serveur est implémenté mais n'a pas encore été testé contre le projet Supabase réel.
- La configuration `BERSA_AI_STORAGE_BUCKET` n'est pas ajoutée automatiquement et aucun compartiment n'a été créé.
- La fonction de synchronisation est une entrée serveur protégée par conception, pas une route HTTP publique et pas une tâche planifiée.
- Aucune découverte n'a été lancée par ces commits ; aucune donnée n'a été écrite dans Supabase.
- Un seul écrivain à la fois par dossier reste requis tant que le registre JSON n'a pas de transaction/CAS. Pour un fonctionnement multi-instance, la table PostgreSQL transactionnelle existante reste la cible à privilégier après validation de sa migration et de ses politiques.

Les workflows CI des derniers commits doivent être vérifiés séparément avant de déclarer cette extension validée.
