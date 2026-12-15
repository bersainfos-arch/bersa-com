# Étape 1 — Audit technique et stabilisation de BERSA IA

Date : 15 décembre 2026  
Branche source auditée : `icon-512.png`  
Périmètre : lecture statique du dépôt et de sa configuration versionnée. Aucun déploiement ni contrôle de production n'a été effectué.

## 1. Résumé exécutif

L'application existante contient déjà une base fonctionnelle conséquente : interface de chat, historique local, synchronisation optionnelle, mémoire documentaire, recherche publique multi-sources, flux de génération progressif, continuation après interruption, bibliothèque, centre de rédaction et modules de modèle BERSA-LM.

Cependant, la disponibilité réelle du chat dépend d'un moteur d'inférence privé qui n'est pas configuré dans le dépôt. Le navigateur contient encore un prototype WebLLM fondé sur Qwen, qui ne correspond pas à la cible BERSA-LM indépendante. Le moteur BERSA-LM, son pipeline d'entraînement et son runtime sont présents sous forme de composants logiciels, mais aucun poids entraîné et validé ni exécution réelle de BERSA-LM n'a été confirmé.

Le dépôt contient aussi plusieurs décisions d'architecture contradictoires : certains documents prescrivent GitHub + navigateur, d'autres prescrivent Supabase et un hôte local. La cible actuelle doit être clarifiée et les composants historiques conservés jusqu'à migration testée.

## 2. Cartographie de l'application existante

### Interface et expérience utilisateur
- Route principale du chat : `src/routes/bersa-ai.tsx`.
- Composants existants : `AppShell`, bibliothèque, laboratoire technique et centre de rédaction.
- Historique de chat stocké localement dans le navigateur, avec mécanismes de sauvegarde et de restauration.
- Saisie vocale, import documentaire, partage/copie, continuation et annulation de génération présents dans la route.
- Le centre de rédaction est séparé dans `BersaAIWritingPage`.

### Authentification et données utilisateur
- L'application utilise `useAuth` et le client Supabase existant.
- Les opérations de synchronisation du chat et de la mémoire récupèrent la session et son jeton d'accès.
- La mémoire locale est conservée sur l'appareil ; la synchronisation cloud reste une fonction existante.
- L'authentification Supabase ne doit pas être supprimée dans le cadre d'un audit du moteur IA : toute évolution doit préserver les comptes et sessions existants.

### Chat et génération
- La route prépare le contexte, récupère la mémoire locale et les sources documentaires, puis appelle `streamHostedBersaResponse`.
- Cette passerelle appelle l'API de chat hébergée et traite un flux SSE avec marqueur terminal `[DONE]`.
- `src/server.ts` accepte un Service Binding privé BERSA ou une URL de moteur privé configurée.
- En l'absence de ces deux configurations, le serveur renvoie volontairement HTTP 503 ; il n'y a pas de réponse IA opérationnelle garantie.
- Les contrôles de requête, limites de corps, annulation et continuation existent déjà dans le code.

### Recherche documentaire
- `bersa-ai/src/public-web-research.ts` orchestre plusieurs sources : recherche Web générale, Wikimedia, Crossref, OpenAlex, Open Library, Europe PMC, arXiv, GDELT et répertoires de revues/éditeurs.
- La recherche générale est appelée par `/api/bersa-ai/research`.
- `bersa-ai/src/research/research-engine.ts` construit des requêtes spécialisées et classe les sources.
- Le système génère un dossier de preuves avec provenance, dates, domaine, nature du contenu et alertes de divergences.
- Les résultats des réseaux sociaux sont des découvertes de contenus publics ; ils ne constituent pas automatiquement des preuves indépendantes.

### BERSA-LM
- Le dépôt contient des modules d'architecture, tokenizer, données, entraînement, checkpoints, quantification, manifeste, chargement et runtime.
- Le lecteur GitHub d'artefacts ajouté est en lecture seule et n'accepte aucun jeton dans le navigateur.
- Le runtime de chat privé et ses contrats existent, mais aucun modèle final entraîné et chargé n'a été confirmé.
- Le navigateur contient toujours un prototype WebLLM/Qwen. Ce prototype ne doit pas devenir le moteur final.

### Configuration et automatisation
- Le projet utilise Bun et les scripts de vérification TypeScript, Vitest, tests du cœur BERSA, tests modèle et build.
- `wrangler.jsonc` déclare actuellement la liaison Workers AI sous le nom `AI`, ainsi que les ressources statiques.
- Le handler de chat n'utilise pas Workers AI comme moteur de conversation ; le chemin de génération d'images utilise encore cette liaison.
- Le workflow CI exige un secret Supabase publishable pour le build et peut exécuter une migration mémoire lors d'un événement push si le secret de migration est présent. Cette conséquence doit être prise en compte avant toute écriture directe sur la branche principale de travail.

## 3. Écarts et risques prioritaires

### Bloquants pour un chat réellement opérationnel
1. Aucun runtime BERSA-LM prêt à être chargé dans le parcours utilisateur n'est démontré.
2. Aucun poids BERSA-LM entraîné et validé n'est confirmé.
3. La route du chat appelle le moteur hébergé ; le chargement du prototype local est un chemin distinct.
4. La configuration versionnée ne déclare pas de moteur natif connecté. Le comportement actuel peut donc être HTTP 503.

### Contradictions d'architecture
1. La documentation GitHub + navigateur indique que GitHub est la source de vérité et que l'inférence cible est dans le navigateur.
2. Le plan historique prescrit encore Supabase Storage pour les poids et checkpoints.
3. Des documents plus anciens prescrivent un hôte Linux et un stockage local, désormais contraires à la décision de ne pas imposer une machine dédiée.
4. La route utilise Supabase pour l'authentification et certaines synchronisations. Ces fonctions existantes doivent être distinguées de la dépendance au moteur IA.

### Qualité des réponses et de la recherche
1. `searchPublicWeb` construit un contexte documentaire enrichi, mais la route du chat reconstruit ensuite le contexte à partir des références visibles en ne transmettant que titre, URL et extrait. Les informations de provenance détaillée et les alertes de divergence générées par le module de recherche ne sont donc pas toutes réutilisées.
2. Le champ `contentFetched` est conservé dans les références, mais la route doit le transmettre explicitement au contexte du modèle pour empêcher toute confusion entre extrait de moteur, notice bibliographique et page effectivement consultée.
3. La fonction `cleanAssistantText` supprime des éléments Markdown (titres, listes, emphase et liens) pour la copie/partage. Ce comportement peut dégrader la mise en forme copiée ; il doit être testé et corrigé sans toucher au texte original affiché.
4. La recherche ne doit jamais être présentée comme la réponse. Les éléments trouvés doivent être synthétisés en français naturel, puis les références affichées séparément.

### Sécurité, confidentialité et continuité
1. Ne pas écrire de conversations, données d'identité ou corpus privés dans un dépôt public.
2. Ne jamais incorporer de jeton GitHub dans le navigateur.
3. Ne pas supprimer l'authentification ou la synchronisation existante avant une migration et des tests de non-régression.
4. Le stockage GitHub public en lecture seule n'autorise pas les écritures privées depuis le navigateur.
5. Ne pas lancer de migration de base de données ou de déploiement de production dans le cadre de l'audit.

## 4. Inventaire des capacités

| Fonction | Présence dans le code | Fonctionnement réel confirmé |
|---|---|---|
| Interface de chat | Oui | Oui, interface |
| Historique local | Oui | Oui, mécanismes locaux |
| Synchronisation de chat | Oui | Code présent ; service externe requis |
| Mémoire locale | Oui | Code présent |
| Recherche multi-sources | Oui | Connecteurs présents ; tests réseau réels à compléter |
| Synthèse documentaire | Instructions présentes | Qualité réelle non validée sans moteur |
| Références séparées | Oui | Code présent ; essai navigateur restant |
| Flux SSE et reprise | Oui | Contrats et tests présents ; essai moteur réel restant |
| Moteur BERSA-LM | Composants présents | Non opérationnel confirmé |
| Poids BERSA-LM validés | Non confirmé | Non |
| Prototype WebLLM/Qwen | Oui | Présent, non conforme à la cible finale |
| Centre de rédaction | Oui | Interface présente ; génération bout en bout à valider |
| Génération d'images | Oui | Dépend encore de Workers AI |
| Exécution navigateur BERSA-LM | Non démontrée | Non |
| Déploiement | Configuration présente | Aucun contrôle ou déploiement effectué dans cet audit |

## 5. Plan de stabilisation de l'étape 1

Ordre de correction recommandé :

1. Figer une seule décision d'architecture : application existante préservée, GitHub comme source de code et de versions, navigateur comme cible d'inférence, aucune machine dédiée imposée.
2. Mettre à jour les documents contradictoires sans effacer les historiques utiles.
3. Séparer clairement l'authentification existante de la dépendance au moteur IA ; préserver les comptes et les fonctions synchronisées.
4. Faire réutiliser au chat le dossier de preuves déjà construit par le moteur de recherche, y compris la nature réelle du contenu et les divergences possibles.
5. Corriger la préparation des réponses pour que les sources restent des matériaux documentaires et non la réponse affichée.
6. Préserver le Markdown lors de la copie et du partage ; ne pas supprimer les titres et listes de la réponse.
7. Identifier tous les appels au prototype Qwen et les isoler du parcours final sans supprimer prématurément le code avant remplacement testé.
8. Vérifier que les erreurs de moteur indisponible sont compréhensibles, sans divulguer de secrets ou diagnostics internes.
9. Exécuter les tests disponibles et documenter les résultats réels ; ne pas se contenter de rapports CI historiques.
10. Effectuer une recette navigateur et mobile avant de clôturer la stabilisation.

## 6. Critères de clôture

L'étape 1 ne sera considérée comme entièrement terminée que lorsque :
- la cartographie des composants et dépendances est exacte ;
- les contradictions documentaires prioritaires sont résolues ;
- les sources sont transmises au modèle avec leur provenance et leur niveau réel de consultation ;
- la copie/partage préserve la structure utile des réponses ;
- les fonctions existantes ne sont pas régressées ;
- les tests disponibles sont exécutés et leurs résultats consignés ;
- les limites non résolues sont explicitement documentées ;
- aucun déploiement de production n'a été effectué sans autorisation.

## 7. État de l'audit

**Audit statique : réalisé.**  
**Corrections de stabilisation : à réaliser avant clôture de l'étape 1.**  
**Tests exécutés pendant cet audit : aucun.**  
**Déploiement : aucun.**  
**État du moteur BERSA-LM : non opérationnel démontré.**

Ce rapport décrit l'état du code consulté et ne constitue pas une certification de fonctionnement en production.
