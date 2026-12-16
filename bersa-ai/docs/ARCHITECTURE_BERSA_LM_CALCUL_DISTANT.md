# Architecture de référence — BERSA-LM à calcul distant indépendant

**Décision confirmée le 16 décembre 2026**  
**Branche :** `icon-512.png`  
**Statut :** architecture retenue ; infrastructure réelle non encore disponible ou vérifiée.

## 1. Décision ferme

BERSA-LM doit s'exécuter sur une infrastructure de calcul distante contrôlée par BERSA. Le téléphone sert d'interface utilisateur et ne télécharge ni n'exécute les poids du modèle.

- Aucun recours à ChatGPT, Claude, Gemini, Qwen hébergé, Workers AI ou à une API de génération tierce.
- Aucun entraînement ni aucune inférence du modèle dans Cloudflare Workers.
- Cloudflare peut continuer à héberger l'application existante, mais ne constitue pas le moteur IA. Le raccordement à l'inférence distante doit rester indépendant et sécurisé.
- GitHub conserve le code, les tests et les décisions techniques ; il n'est pas un serveur d'inférence permanent.
- Les données de conversation et les données privées restent dans les espaces de stockage applicatifs autorisés ; elles ne sont jamais poussées dans un dépôt public.
- L'application BERSA, son interface, ses comptes, son historique, ses fonctionnalités Lovable et ses données existantes doivent être préservés.

## 2. Schéma cible

```text
Téléphone / navigateur
        |
        v
Application BERSA existante
        |
        | requête authentifiée, contexte limité, annulation
        v
Passerelle sécurisée BERSA
        |
        | réseau privé ou tunnel contrôlé par BERSA
        v
Service d'inférence BERSA-LM
        |
        +-- runtime natif BERSA
        +-- tokenizer versionné
        +-- poids validés et manifestes SHA-256
        +-- mémoire et cache de génération
        +-- journal technique sans contenu privé inutile

Entraînement : pipeline séparé, reproductible et contrôlé
Corpus autorisé -> tokenizer -> entraînement -> évaluation
              -> manifeste de version -> publication des poids
```

La passerelle ne doit jamais transmettre de secret privilégié au navigateur. Le service d'inférence ne doit pas être exposé directement au public sans authentification, limitation de débit, limites de taille et protections contre l'épuisement des ressources.

## 3. Contraintes matérielles et financières

Aucun budget, GPU ou serveur dédié n'est actuellement confirmé. Le choix de l'architecture ne crée pas ces ressources. Un hôte distant BERSA réel reste nécessaire pour faire tourner le modèle ; un ordinateur contrôlé par BERSA peut être évalué comme hôte CPU de départ, mais ses capacités, sa disponibilité réseau et sa mémoire doivent être mesurées avant toute activation.

Le préflight existant `bersa-ai/model/compute-host-preflight.ts` doit être alimenté par des mesures réelles : mémoire disponible pour le processus, espace disque, cœurs CPU, taille des artefacts et mémoire de réserve. Il ne faut pas inventer de valeurs ni confondre RAM installée et RAM réellement disponible.

Le modèle BERSA-LM 110M a une empreinte de poids FP32 d'environ 424 MiB ; la mémoire d'entraînement est nettement supérieure. Une machine qui peut charger le modèle n'est pas nécessairement capable de l'entraîner. Le CPU seul peut permettre un pilote lent, mais le débit et la durée doivent être mesurés avant de promettre un entraînement complet en une journée.

## 4. État vérifié au début de cette décision

Présents dans le dépôt :
- architecture Transformer BERSA-LM, tokenizer BPE et runtime natif ;
- pipeline de préparation, droits, stockage par lots, empreintes SHA-256, admission, checkpoints et évaluation ;
- préflight des ressources de calcul ;
- service natif et contrats de transport privé ;
- recherche documentaire multi-sources.

Non démontrés :
- hôte distant BERSA disponible et mesuré ;
- corpus réel admis en quantité suffisante ;
- poids BERSA-LM issus d'un entraînement réel ;
- version active chargée dans un service d'inférence ;
- connexion sécurisée en production ;
- réponse de bout en bout effectivement générée par ces poids.

Les tests synthétiques valident les logiciels, pas l'existence d'un corpus, d'un modèle entraîné ou d'un serveur.

## 5. Ordre de finalisation obligatoire

1. **Stabiliser le pipeline du corpus** : une seule orchestration de synchronisation, contrôle des droits, dédoublonnage, provenance, intégrité et progression par dossier/langue.
2. **Valider les migrations et le stockage** : examiner les migrations, vérifier les politiques d'accès et confirmer le stockage dédié sans toucher aux données de production sans autorisation.
3. **Préparer l'hôte distant** : diagnostic en lecture seule, mesures réelles, test de réseau privé, test CPU/mémoire/disque et rapport de capacité.
4. **Réaliser un pilote minimal** : tokenizer réduit et petit lot de données réellement autorisées ; entraînement interrompable et mesure du débit. Ne pas lancer 110M avant le résultat du pilote.
5. **Entraîner et évaluer** : checkpoints, reprise, validation/test séparés, rapport de qualité, sécurité et empreinte des poids.
6. **Raccorder le chat existant** : authentification de bout en bout, isolation stricte des comptes, streaming, annulation, limites, erreurs et compatibilité Android.
7. **Valider la production** : tests de charge, redémarrage, indisponibilité réseau, contrôle des journaux et vérification qu'aucun fournisseur tiers n'est appelé.
8. **BERSA Image** : seulement après stabilisation du chat BERSA-LM ; développer un pipeline indépendant distinct, sans prétendre qu'un modèle image existe déjà.

Chaque étape doit être terminée et testée avant de commencer la suivante. Les migrations, collectes massives, entraînements, achats, abonnements et déploiements nécessitent les autorisations et ressources correspondantes.

## 6. Critères d'acceptation du premier moteur

BERSA-LM ne sera déclaré opérationnel que si les éléments suivants sont tous démontrés :
- manifeste actif et poids produits par un entraînement BERSA traçable ;
- SHA-256 et compatibilité architecture/tokenizer vérifiés avant chargement ;
- service distant BERSA sain sur un hôte mesuré ;
- authentification serveur dérivée de la session réelle, sans confiance dans un identifiant fourni par le client ;
- aucune fuite de conversation entre comptes ;
- streaming, annulation, limites de génération et reprise testés ;
- une question de test reçoit une réponse générée par les poids BERSA-LM, sans appel à une IA tierce ;
- tests automatisés et build de production réussis.

**Règle de vérité :** un commit, un test unitaire, un build ou un endpoint de santé ne suffit pas à prouver une génération réelle. Chaque statut doit distinguer code présent, test réussi, ressource disponible et fonctionnement de bout en bout.


## 7. Avancement logiciel vérifié — 16 décembre 2026

Les travaux suivants ont été ajoutés sur la branche de référence :

- Le fournisseur HTTP distant refuse les URL distantes non HTTPS et exige un jeton privé ; les URL contenant des identifiants, paramètres ou fragments sont refusées.
- Le futur endpoint BERSA Image applique aussi HTTPS aux hôtes distants et refuse un serveur HTTP public, même si un jeton est fourni.
- L'annulation du flux SSE déclenche maintenant un signal d'annulation transmis au fournisseur natif ; les écouteurs sont libérés à la fin du flux.
- Le runtime ferme son générateur interne lorsqu'un consommateur interrompt le flux et libère le verrou de génération.
- Le précontrôle mémoire compare désormais le pic de chargement au pic d'inférence, avec le cache KV, la mémoire d'attention, les logits, le tokenizer et la réserve d'exécution.
- CI complète réussie sur le commit logiciel `902a9cb948ecb20211ffb4cef1fd7e075206a3ca` : TypeScript, tests automatisés, tests du cœur conversationnel, tests des modèles/entraînement/BER​SA Image, build et contrôle d'indépendance.

Ces résultats valident les changements logiciels. Ils ne confirment toujours ni hôte disponible, ni corpus de production, ni poids entraînés, ni inférence réelle.

## 8. Raccordement HTTP natif — code ajouté, déploiement restant

Le handler natif expose maintenant `GET /v1/models` et `POST /v1/chat/completions` lorsque son `internalToken` est configuré. Les routes vérifient le jeton Bearer, prennent en charge SSE et JSON non-streaming, et peuvent être appelées par le fournisseur HTTP distant déjà utilisé par la passerelle BERSA. Les factories de service transmettent le jeton et l'alias du modèle. Un test d'intégration vérifie le trajet fournisseur HTTP → handler natif → runtime simulé.

Le marqueur `x-bersa-internal-protocol` reste un marqueur de version, pas une authentification. Les anciennes routes `/internal/bersa-ai/*` qui reposent uniquement sur ce marqueur doivent rester derrière une frontière réseau privée. Pour l'accès distant, utiliser les routes `/v1/*` avec HTTPS et un jeton interne privé.

Le test d'intégration fournisseur HTTP → handler natif a passé le CI complet sur le commit `f76318cb770ce26bc1700ba054be30ccc1656829` (run `49741758679`) : TypeScript, tests automatisés, tests conversationnels, tests modèles/entraînement, build et contrôle d'indépendance réussis.

Le code du raccordement est donc validé par tests automatisés ; son déploiement sur un hôte réel, la configuration des secrets, le chargement de poids entraînés et le test de bout en bout sur infrastructure réelle restent à réaliser. Aucune connexion de production n'est déclarée.
