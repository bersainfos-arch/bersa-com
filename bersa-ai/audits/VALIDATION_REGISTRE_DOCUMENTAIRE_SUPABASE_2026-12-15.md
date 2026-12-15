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

## Registre PostgreSQL transactionnel des sources — ajout en cours de validation

Une deuxième voie de registre, plus adaptée à la synchronisation multi-instance, a été ajoutée au dépôt :

- `drizzle/migrations/0022_bersa_ai_transactional_source_registry.sql` crée une table dédiée aux métadonnées bibliographiques, avec clé primaire par dossier/identifiant et unicité dossier/URL canonique.
- La migration impose dix dossiers autorisés, URL HTTP(S), taille des champs, états de revue contrôlés et `training_eligible = false`.
- Les RPC `bersa_sync_source_candidates` et `bersa_list_source_candidates` constituent l'interface transactionnelle. Elles sont réservées à `service_role`; les accès directs à la table sont révoqués et RLS est activé.
- `postgres-source-candidate-registry.ts` calcule les identifiants SHA-256, normalise les URL, valide les candidats avant appel RPC et refuse toute réponse qui annoncerait une éligibilité à l'entraînement.
- `postgres-source-candidate-registry.server.ts` utilise le client administratif exclusivement côté serveur.
- `sync-dossier-sources-postgres.server.ts` orchestre explicitement la découverte des dossiers en séquence et la persistance PostgreSQL. Il ne s'agit ni d'une route publique ni d'une tâche automatique.
- Les tests `postgres-source-candidate-registry.test.ts` couvrent normalisation, déduplication locale, refus de données non vérifiées, erreurs RPC, lecture et garde-fous.

### Limite opérationnelle

La migration 0022 est enregistrée dans le journal Drizzle mais **n'a pas été appliquée** au projet Supabase. Tant qu'elle ne l'est pas, le nouvel adaptateur échouera volontairement avec l'erreur PostgreSQL correspondante. Aucune découverte n'a été lancée et aucune donnée n'a été écrite.

Ce registre PostgreSQL est destiné à remplacer le JSON Storage comme source d'autorité pour les candidats. Le stockage Supabase dédié reste réservé aux artefacts binaires et aux futurs checkpoints, pas à l'état transactionnel du registre.

## Tests d'orchestration PostgreSQL — ajout du 15 décembre 2026

Le nouveau test `sync-dossier-sources-postgres.server.test.ts` vérifie le chemin explicite découverte → registre PostgreSQL :
- séquentialité stricte des dossiers (découverte puis persistance avant le dossier suivant) ;
- maintien du nombre de candidats découverts lorsqu'une écriture PostgreSQL échoue ;
- poursuite des dossiers suivants après une erreur isolée ;
- refus des identifiants inconnus/dupliqués et d'un signal déjà annulé ;
- arrêt avant toute recherche lorsque le client privé ne peut pas être initialisé.

Une correction associée conserve désormais les compteurs de découverte et les avertissements même si la persistance échoue. Cela évite de présenter une erreur d'écriture comme une absence de sources découvertes.

## Registre humain des droits et liaison à la préparation du corpus — 15 décembre 2026

Les éléments suivants ont été ajoutés au dépôt :

- Migration `0023_bersa_ai_source_rights_review_ledger.sql` : table d'événements de revue des droits, liée au candidat documentaire ; décisions `approved`, `rejected` et `revoked` ; preuves URL, description, référence du vérificateur, date serveur, confirmation des usages et lien vers la décision remplacée.
- Les écritures et lectures passent par deux RPC `SECURITY DEFINER` réservées à `service_role` ; accès directs révoqués et RLS activé.
- `source-rights-review-registry.ts` valide les réponses du registre et ne fournit une preuve d'admission que si la dernière décision est approuvée.
- `source-rights-review-registry.server.ts` compose le client administratif exclusivement côté serveur.
- `reviewed-corpus-preparation.ts` relie le candidat à son URL canonique et à son identifiant SHA-256, récupère la preuve approuvée depuis le registre et vérifie que la licence correspond avant la préparation.
- `reviewed-corpus-preparation.server.ts` fournit le point d'entrée serveur ; les tests couvrent la source falsifiée, l'autorisation divergente, la révocation/absence de décision et l'absence d'inclusion explicite.

### Limites et sécurité opérationnelle

- La migration 0023 est enregistrée dans le journal Drizzle mais n'a pas été appliquée au projet Supabase.
- Aucun opérateur humain n'a encore enregistré de décision réelle ; les tests utilisent des données fictives.
- Le champ `reviewerId` reste une référence d'opérateur fournie par le workflow serveur ; une future interface d'administration devra lier cette référence à une session authentifiée et journalisée.
- Une décision `approved` n'autorise que la source et les usages vérifiés. Elle ne rend pas automatiquement le candidat admissible à l'entraînement : le texte intégral, son attribution, son intégrité, son consentement éventuel et les seuils du corpus restent à vérifier.
- Aucune collecte, récupération de texte intégral, écriture réelle Supabase ou exécution d'entraînement n'a été lancée.
- Les tests CI des commits récents doivent encore terminer avec succès avant toute déclaration de validation complète.
