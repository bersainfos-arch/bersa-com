# Phase 0 — Audit du trajet Chat → API → moteur → réponse

Date de l'audit : 2026-12-15  
Branche examinée : `icon-512.png`  
Périmètre : lecture statique des fichiers du dépôt. Aucun déploiement, aucune modification de production et aucun test d'exécution effectués.

## 1. Parcours constaté

1. L'interface du Chat est définie dans `src/routes/bersa-ai.tsx`.
2. La fonction d'envoi construit l'historique et appelle `streamHostedBersaResponse(...)`.
3. L'adaptateur `bersa-ai/src/browser-engine.ts` envoie une requête POST vers `/api/bersa-ai/chat`.
4. La route est distribuée dans `src/server.ts` vers `handleBersaAIChat`.
5. Le contrôleur sélectionne en priorité le Service Binding `BERSA_NATIVE_COMPUTE`, sinon l'endpoint privé `BERSA_AI_BASE_URL` + `BERSA_AI_MODEL`.
6. Le serveur relaie les fragments sous forme SSE (`text/event-stream`).
7. Le navigateur lit les événements SSE, ajoute les fragments à la réponse et conserve les fragments déjà reçus en cas d'interruption.

## 2. Constatations et anomalies

### A. Le Chat ne peut pas répondre sans moteur privé configuré
Le contrôleur retourne HTTP 503 si ni le Service Binding privé ni la configuration HTTP privée ne sont présents. C'est un comportement fermé et honnête : il n'utilise pas silencieusement Workers AI ou un fournisseur tiers.

### B. Aucun raccordement natif n'est démontré dans la configuration suivie
Le fichier `wrangler.jsonc` examiné ne déclare pas de Service Binding `BERSA_NATIVE_COMPUTE`, ni de variables `BERSA_AI_BASE_URL` et `BERSA_AI_MODEL`. Cela ne prouve pas l'absence de secrets ou de configurations ajoutés hors du fichier, mais le dépôt seul ne démontre pas un moteur opérationnel.

### C. L'interface contient encore un moteur local WebLLM/Qwen de test
Le fichier `bersa-ai/src/browser-engine.ts` conserve un chargeur WebLLM et des identifiants Qwen. Le parcours d'envoi actuellement observé appelle cependant le moteur hébergé `streamHostedBersaResponse`. Le moteur Qwen n'est pas une implémentation de BERSA-LM et ne doit pas être présenté comme telle.

### D. Contrat SSE et reprise
Le client gère les fragments SSE, les erreurs, les flux vides et une nouvelle tentative limitée. Le serveur émet un événement d'erreur puis `[DONE]` lorsqu'une erreur survient après l'ouverture du flux. Ces chemins ont des tests unitaires présents, mais ils ne sont pas réputés réussis tant que les tests n'ont pas été exécutés.

### E. Authentification du point d'entrée Chat à vérifier/corriger
Contrairement au contrôleur d'images, `handleBersaAIChat` ne fait pas appel à `authenticateBersaWorkerRequest` dans son corps. La distribution de route dans `src/server.ts` appelle directement ce contrôleur. Il faut déterminer le contrat d'accès voulu et intégrer une authentification cohérente avec le client avant toute mise en service. Ne pas ajouter une exigence d'authentification sans adapter simultanément le client et ses tests.

### F. Limites du rate limiting
Le compteur est une Map en mémoire du Worker, donc locale à une instance/isolate et non un quota distribué durable. Il peut réduire des rafales, mais ne constitue pas à lui seul une protection de production robuste.

## 3. Fichiers clés examinés

- `src/routes/bersa-ai.tsx` — interface, historique, préparation de la demande et rendu de la réponse.
- `bersa-ai/src/browser-engine.ts` — adaptateur HTTP hébergé, parseur SSE et ancien moteur local WebLLM.
- `src/server.ts` — route API, choix du fournisseur, limites de requête, flux SSE et health check.
- `bersa-ai/src/service-binding-provider.ts` — transport privé Worker-to-Worker.
- `bersa-ai/src/local-provider.ts` — adaptateur vers un serveur privé compatible OpenAI.
- `src/server.test.ts` — tests existants du health check, du choix de fournisseur, du streaming et des refus sans moteur.
- `wrangler.jsonc` — configuration suivie, sans binding de calcul natif visible.

## 4. État de sortie de la phase 0

**Audit statique : terminé.** Le trajet complet est identifié et les blocages majeurs sont consignés.

**Non inclus dans cette validation :**
- tests exécutés ;
- authentification du Chat corrigée ;
- serveur privé raccordé ;
- poids BERSA-LM entraînés et chargés ;
- vérification Cloudflare ou déploiement.

## 5. Conditions d'entrée de la phase 1

1. Corriger et tester l'authentification du Chat sans casser le parcours utilisateur.
2. Vérifier la validation de méthode, origine, corps JSON, nombre/taille des messages et erreurs HTTP.
3. Tester le flux SSE complet, y compris erreur après en-tête 200, annulation et fermeture prématurée.
4. Garantir qu'une demande ne crée pas une fausse réponse lorsqu'aucun moteur privé n'est disponible.
5. Exécuter les tests ciblés et consigner les résultats réels.
