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
