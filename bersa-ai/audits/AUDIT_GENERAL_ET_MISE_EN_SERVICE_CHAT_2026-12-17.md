# Audit général BERSA-LM et mise en service du chat
Date : 17 décembre 2026
Dépôt : `bersainfos-arch/bersa-com`
Branche : `icon-512.png`
Commit audité : `c71b228424c6e7c267015a1f3596505b0e6a8649`
Projet Supabase : `bersa-com` (`ccjpusegbsguqczyinuu`)
Application : `https://bersa.comai.workers.dev/`

## 1. Conclusion exécutive

L'application BERSA est déployée sur Cloudflare et la CI est verte. Les routes de chat, recherche et administration du corpus sont présentes. **Le chat génératif BERSA-LM n'est toutefois pas opérationnel aujourd'hui.** Le contrôle réel de santé renvoie HTTP 503 avec `privateServerConfigured=false`. Le Worker fonctionne, mais aucun moteur privé n'est raccordé. Le contrôle de production a volontairement accepté cet état d'attente et a ignoré le test de génération réelle ; il n'a donc pas certifié une réponse générée.

Aucun fournisseur d'IA tiers n'est appelé comme solution de secours dans le trajet du chat audité. En l'absence du moteur privé, le système échoue explicitement au lieu d'afficher une fausse réponse.

## 2. Éléments confirmés comme construits

- Application BERSA existante et interface du chat : historique, édition, suppression/restauration, import de documents, reprise de réponses interrompues, annulation et streaming SSE.
- Transport du chat vers `POST /api/bersa-ai/chat`.
- Routes serveur de chat, recherche, santé et création d'images.
- Recherche documentaire publique et connecteurs de métadonnées/recherche ; elle apporte des sources, mais ne remplace pas un modèle génératif.
- Base logicielle BERSA-LM : architecture Transformer cible d'environ 110 millions de paramètres, tokenizer BPE, préparation des données, entraînement, checkpoints, reprise, quantification, export, validation et chargeur d'artefacts.
- Service de calcul privé, contrats d'API, Dockerfile et documentation de déploiement.
- Registres de sources, quarantaine documentaire, examen des droits et contrôles d'intégrité.
- Garde-fous récents : une détection automatique de licence n'est pas une approbation humaine ; les anciens examens automatiques ne suffisent pas à admettre un document à l'entraînement.

Ces éléments sont des composants logiciels et des tests. Ils ne prouvent ni l'existence de poids entraînés, ni la disponibilité d'un serveur de calcul.

## 3. Vérifications GitHub et Cloudflare

Dernier commit de la branche : `c71b228424c6e7c267015a1f3596505b0e6a8649`.

Exécution CI `50145056973` : succès.
- Installation des dépendances : succès.
- Construction de l'image du moteur privé : succès.
- Vérification TypeScript : succès.
- Tests automatisés et tests du cœur conversationnel : succès.
- Vérifications des modèles et de l'entraînement : succès au niveau des tests.
- Build de production : succès.
- Déploiement du Worker Cloudflare : succès.
- Vérification du Worker après déploiement : succès.

Surveillance `50145056847` : succès avec état d'attente attendu.
- Santé du Worker : accessible.
- Santé du moteur privé : HTTP 503, `privateServerConfigured=false`.
- Route de chat : répond avec le refus attendu en l'absence de moteur.
- Route de recherche : contrôle de route réussi.
- Routes opérateur du corpus : contrôles d'accès présents.
- Test de génération réelle : ignoré parce que le moteur privé n'est pas configuré.

Conclusion : **déploiement applicatif réussi, génération IA non disponible**.

## 4. Audit Supabase en lecture seule

Le projet Supabase est `ACTIVE_HEALTHY`.

Constats relevés dans la base :
- 262 notices candidates de sources, réparties dans les 10 dossiers.
- 1 document extrait enregistré.
- 30 événements de revue des droits, dont les décisions les plus récentes pour le candidat examiné sont des examens automatiques.
- 0 version de modèle dans `bersa_ai_model_versions`.
- 0 entrée dans `bersa_ai_model_registry`.
- Le bucket privé `bersa-lm-storage` existe et contient 2 objets : le PDF original et le texte extrait placé en quarantaine.
- Le bucket `bersa-ai-attachments` existe également et est privé.

Le document actuellement extrait :
- Source : `https://arxiv.org/abs/2602.09373v2`
- Titre identifié : « AfriNLLB: Efficient Translation Models for African Languages ».
- PDF : 247 754 octets.
- Extraction OCR : 8 pages scannées, environ 37 416 caractères enregistrés.
- Extraction partielle : oui.
- Statut : quarantaine.
- `training_eligible=false`.

Une ancienne décision favorable avait été enregistrée avec une description humaine, mais elle a été suivie par des événements automatiques plus récents. La dernière décision courante n'est donc pas une approbation humaine recevable pour l'entraînement. Aucun document n'est actuellement confirmé comme admissible à l'entraînement.

Attention : le nombre de notices candidates est un nombre de références de découverte, pas un nombre de livres ou de textes intégraux autorisés.

## 5. Pourquoi le chat ne répond pas encore

Le trajet actuellement utilisé est :

`src/routes/bersa-ai.tsx`
→ `streamHostedBersaResponse`
→ `POST /api/bersa-ai/chat`
→ `handleBersaAIChat` dans `src/server.ts`
→ moteur privé attendu.

Le serveur exige soit un Service Binding privé `BERSA_NATIVE_COMPUTE`, soit une configuration serveur d'inférence privée :
- `BERSA_AI_BASE_URL`
- `BERSA_AI_MODEL`
- `BERSA_AI_INTERNAL_TOKEN`

Aucune configuration active n'est détectée par le Worker. Le chargeur navigateur des artefacts BERSA existe, mais le parcours d'envoi du chat ne l'appelle pas. Le registre Supabase ne contient aucune version active et aucun poids de production BERSA-LM n'a été confirmé.

Le service privé présent dans le dépôt est un programme à déployer, pas un serveur qui tourne déjà. Construire son image dans un runner CI temporaire ne le rend pas accessible en permanence depuis le chat.

## 6. Rôle réel du téléphone et des applications existantes

### Téléphone Android
Le téléphone peut servir à :
- ouvrir BERSA et utiliser l'interface ;
- saisir des questions et lire les réponses ;
- importer des PDF, documents et liens ;
- administrer la quarantaine et les dossiers ;
- examiner les preuves et les licences ;
- contrôler les résultats et signaler les erreurs.

Avec environ 3 Go de RAM physique, il ne doit pas être considéré comme le serveur permanent d'inférence ni comme la machine d'entraînement du modèle 110M. La RAM virtuelle annoncée par le téléphone ne remplace pas une RAM physique rapide. Aucun téléchargement d'un modèle tiers sur le téléphone n'est requis ni prévu.

### GitHub
Code source, historique des changements, tests, build et déploiement automatisé. Les runners GitHub sont temporaires : ils conviennent aux vérifications et aux tâches ponctuelles, pas à l'hébergement permanent du chat.

### Supabase
Authentification, données privées, registre des sources et des droits, documents en quarantaine, stockage des artefacts et registre des versions. Supabase stocke les données ; il ne réalise pas à lui seul l'inférence du modèle.

### Cloudflare
Hébergement de l'application et passerelle API. Le Worker reçoit les requêtes du téléphone et doit les transmettre au moteur privé. Le Worker déployé n'est pas, à lui seul, le moteur BERSA-LM.

### Calcul privé
Il manque un processus de calcul durable, accessible de façon sécurisée, avec suffisamment de mémoire et de CPU/GPU pour charger un modèle et produire des tokens. Aucun hôte de ce type n'est confirmé à ce jour.

## 7. Étapes obligatoires pour obtenir un chat réellement testable

### Étape 1 — Geler et préserver la base actuelle
- Conserver l'application, les données, les fonctionnalités et la branche actuelle.
- Garder le comportement fail-closed : aucune réponse simulée et aucun recours silencieux à une API IA tierce.
- Maintenir CI, tests et déploiement verts.

Critère de sortie : aucune régression de l'application existante.

### Étape 2 — Choisir le moteur de première expérimentation
Deux voies techniques sont possibles, sans API d'IA tierce :
1. Un petit modèle à poids ouverts exécuté sur un hôte contrôlé par BERSA, comme moteur provisoire de test ; le modèle final BERSA-LM le remplacera après entraînement et validation.
2. Le moteur BERSA-LM entraîné par BERSA, lorsque le corpus, le calcul et les poids validés seront disponibles.

La voie 1 permettrait de tester plus tôt l'interface, le streaming et les conversations, mais elle exige tout de même un hôte de calcul et le téléchargement des poids sur cet hôte, jamais sur le téléphone. Elle ne doit pas être présentée comme un modèle entraîné par BERSA. La voie 2 est l'indépendance complète visée, mais elle ne peut pas être déclarée prête avec l'état actuel du corpus et du registre.

Aucun hébergement gratuit permanent et durable n'a été vérifié à ce jour. Un runner GitHub temporaire ne peut pas remplacer cet hôte.

Critère de sortie : un hôte choisi, démarrable, persistant, mesuré et accessible par HTTPS privé.

### Étape 3 — Déployer et sécuriser le service de calcul
- Déployer le service documenté dans `Dockerfile.bersa-private-host` et `compose.bersa-private-host.yml` sur une machine Linux compatible.
- Mesurer RAM réellement libre, CPU, disque et débit avant de charger un modèle.
- Configurer le volume persistant des artefacts.
- Configurer le jeton interne côté hôte et côté Worker ; ne jamais le placer dans le navigateur ou dans Git.
- Exposer le service uniquement derrière un tunnel/reverse proxy HTTPS privé.
- Exécuter le préflight du moteur.

Critère de sortie : le service privé répond à ses contrôles de santé et refuse les appels non authentifiés.

### Étape 4 — Fournir un modèle réellement chargeable
- Pour le pilote provisoire : installer les poids d'un modèle à poids ouverts compatibles avec les ressources mesurées et documenter leur licence.
- Pour BERSA-LM : finaliser le tokenizer, exécuter un entraînement réel, produire un checkpoint, exporter les poids, calculer les empreintes, évaluer le modèle et publier un manifeste.
- Enregistrer la version dans le registre puis l'activer seulement après validation.

Critère de sortie : le chargeur valide le manifeste, les poids, le tokenizer et le rapport d'évaluation ; une génération réelle produit du texte.

### Étape 5 — Raccorder le chat au moteur
- Renseigner les trois paramètres privés du Worker.
- Vérifier l'authentification Supabase, la séparation des comptes, le flux SSE, l'annulation et la reprise.
- Vérifier que le chat reçoit une réponse token par token.
- Vérifier qu'aucune route de secours ne fait appel à Gemini, OpenAI, Claude ou Workers AI.
- Exécuter le test de génération réelle dans la surveillance de production.

Critère de sortie : santé HTTP 200, moteur privé prêt, génération réelle réussie, aucun 503 dû à l'absence de moteur.

### Étape 6 — Terminer l'alimentation documentaire
- Reprendre les 262 notices une par une : la découverte ne donne aucun droit d'entraînement.
- Vérifier le document exact, sa licence, les éléments tiers et les conditions d'utilisation commerciale et dérivée.
- Obtenir une décision humaine authentifiée, enregistrée dans le registre append-only.
- Corriger l'extraction OCR partielle du document existant et vérifier le texte par rapport au PDF.
- Importer uniquement les documents autorisés et intègres dans les lots privés.
- Vérifier déduplication, langue, attribution, empreintes et partitions.
- Atteindre le seuil de préflight prévu par le projet : au moins 1 000 exemples tokenisés par dossier et 10 000 au total avant le pilote d'entraînement.

Critère de sortie : rapport de préparation corpus positif et chaque source traçable.

### Étape 7 — Entraîner et valider BERSA-LM
- Lancer d'abord un pilote MICRO sur le corpus admis.
- Mesurer les pertes train/validation/test, la qualité du français et des langues retenues, le suivi d'instructions, la factualité et les hallucinations.
- Sauvegarder les checkpoints et vérifier la reprise après interruption.
- N'augmenter la taille du modèle qu'après preuve de capacité et de qualité.
- Publier et activer une version seulement après validation.

Critère de sortie : modèle BERSA versionné, évalué, chargeable et réversible.

### Étape 8 — Test utilisateur sur téléphone
Scénarios obligatoires :
1. « Bonjour, présente-toi comme BERSA. »
2. Une question de connaissance générale.
3. Une question nécessitant la recherche documentaire et des sources.
4. Une demande de résumé d'un PDF importé.
5. Une demande de rédaction structurée.
6. Une conversation suivie sur plusieurs messages.
7. Annuler une génération puis la reprendre.
8. Vérifier qu'un compte ne voit jamais les documents ou conversations d'un autre compte.

Critère de sortie : réponses réelles, temps mesurés, sources visibles quand elles sont utilisées, aucun mélange de données entre comptes et aucune dépendance IA tierce.

## 8. Ordre de priorité pour ne pas perdre du temps

1. **Bloquant immédiat :** disposer d'un hôte de calcul et d'un modèle chargeable. Sans cela, le chat restera en 503.
2. **En parallèle :** conserver les routes, corriger les éventuelles erreurs d'import/OCR et poursuivre les examens humains des droits.
3. **Ensuite :** brancher le moteur, réussir le premier test de chat sur téléphone.
4. **Après le premier test :** augmenter le corpus, entraîner BERSA-LM, mesurer la qualité et remplacer le moteur provisoire.
5. **Plus tard :** optimisation, capacité multi-utilisateur, entraînement continu et génération d'images indépendante.

## 9. Ce qui n'a pas été fait et ne doit pas être déclaré terminé

- Aucun modèle BERSA-LM de production entraîné.
- Aucun tokenizer de production confirmé.
- Aucun registre de version active.
- Aucun moteur privé actuellement raccordé au Worker.
- Aucun test de génération réelle réussi en production.
- Aucun corpus d'entraînement juridiquement validé et prêt.
- Aucune preuve que le téléphone peut entraîner ou héberger durablement le modèle.

## 10. Décision de clôture de cet audit

**Application : déployée. CI : verte. Supabase : actif. Stockage privé : présent. Chat génératif : bloqué par l'absence du moteur de calcul et du modèle chargeable. Entraînement BERSA-LM : non commencé.**

La prochaine intervention technique doit se concentrer sur le chemin minimal de première génération réelle, sans reconstruire BERSA, sans effacer les données et sans ajouter de fournisseur d'IA tiers.
