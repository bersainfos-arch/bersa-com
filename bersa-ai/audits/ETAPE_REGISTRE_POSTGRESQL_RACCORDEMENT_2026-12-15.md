# Étape — autorité PostgreSQL obligatoire pour l'inférence native

Date : 15 décembre 2026  
Branche : `icon-512.png`

## Modifications intégrées

- `createBersaNativeComputeService` refuse maintenant de démarrer sans `registryControlPlane`.
- Cette garde couvre le chemin de calcul générique, et pas seulement l'adaptateur R2.
- Le test unitaire vérifie explicitement le refus en l'absence du registre.
- `createBersaSupabaseNativeComputeService` injecte le registre serveur PostgreSQL lorsqu'aucun registre explicite n'est fourni.
- Le chargeur actif consulte le registre PostgreSQL fourni et ne retombe pas silencieusement sur le pointeur Storage.

## Limites non levées

1. La migration `0021_bersa_ai_transactional_model_registry.sql` est présente dans le dépôt, mais n'a pas été appliquée à Supabase.
2. Le Worker public ne construit pas le service natif. Il relaie les requêtes vers le binding privé `BERSA_NATIVE_COMPUTE` ou vers l'ancien endpoint privé configuré.
3. `wrangler.jsonc` ne déclare pas actuellement de binding `BERSA_NATIVE_COMPUTE`.
4. Aucun hôte privé de calcul n'est confirmé comme provisionné. Le stockage Supabase ne réalise pas l'inférence.
5. Aucun test de concurrence sur une vraie instance PostgreSQL n'a été exécuté.
6. La CI doit être relancée/confirmée pour les commits de cette étape : aucun run associé au dernier commit n'était visible au moment de cet audit.

## Décision de sécurité

Ne pas activer un faux fournisseur, ne pas faire passer Workers AI pour BERSA-LM, ne pas contourner le registre PostgreSQL et ne pas déployer un binding fictif. La route du chat doit rester explicitement indisponible tant que le moteur privé authentique n'est pas raccordé.

## Critères de clôture

- Migration 0021 relue puis appliquée avec autorisation explicite et sauvegarde préalable.
- Tests SQL sur vraie base : inscription, validation, promotion, rollback et deux promotions concurrentes avec révision attendue.
- Hôte privé de calcul réellement disponible, mémoire mesurée par le processus, artefacts entraînés et validés présents.
- Binding privé authentifié configuré sur le Worker public.
- Test de bout en bout : question réelle, génération BERSA-LM, SSE, interruption/reprise et absence de fuite de secrets.
