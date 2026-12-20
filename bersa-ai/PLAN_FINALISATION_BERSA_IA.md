> **DÉCISION ARCHITECTURALE EN VIGUEUR — 16 décembre 2026 : calcul distant indépendant contrôlé par BERSA.**
> Le téléphone reste une interface ; aucun poids du modèle n'est téléchargé ou exécuté sur le téléphone. Cloudflare peut héberger l'application BERSA existante, mais pas l'inférence. Aucun fournisseur IA tiers n'est autorisé pour la génération finale. Les anciennes sections de ce plan qui prescrivent GitHub + navigateur/WebGPU, une inférence dans le Worker serverless ou l'absence d'hôte physique sont des archives historiques et sont remplacées par [ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md](./docs/ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md). Ne pas suivre ces anciennes instructions.

# Programme de finalisation de BERSA IA

**Branche de travail :** `icon-512.png`  
**Objectif prioritaire :** rendre opérationnel le moteur indépendant BERSA-LM sur un hôte de calcul distant contrôlé par BERSA, puis raccorder le chat existant sans supprimer ses fonctionnalités.  
**Principe :** conserver l'application existante, ne pas remplacer l'architecture générale, ne pas activer un modèle non entraîné et ne pas utiliser Gemini, Supabase AI, Workers AI, OpenAI, Qwen ou un autre modèle tiers comme moteur final du Chat.

## Règles de pilotage

- Une phase à la fois ; aucune phase dépendante ne commence avant validation de ses prérequis.
- Une phase n'est « terminée » qu'après code relu, tests exécutés et critères d'acceptation satisfaits.
- Aucun déploiement ou changement de production sans autorisation explicite.
- Ne jamais exposer les secrets dans Git ou le navigateur.
- Les documents d'entraînement doivent avoir une provenance et un droit d'utilisation pour l'entraînement vérifiés.
- Le plafond mémoire de 1 Gio est une contrainte de conception à mesurer, pas une garantie que le modèle 110M peut y être entraîné.
- Ne jamais présenter l'architecture, des poids initialisés aléatoirement ou un test fictif comme un modèle entraîné.

## Mise à jour vérifiée — 16 décembre 2026

- **Passerelle native distante : code intégré et CI réussie.** Le handler BERSA natif expose les routes HTTP authentifiées attendues par le fournisseur distant, en SSE et JSON. Le jeton privé est exigé pour les routes distantes ; le transport distant doit être HTTPS.
- **Stockage privé local : code intégré et CI réussie.** Un adaptateur disque pour hôte Node/Bun contrôle les chemins, refuse les liens symboliques, applique les permissions restrictives, publie les fichiers immuables sans écrasement et met à jour atomiquement les seuls enregistrements de registre autorisés.
- **Hôte de calcul : composition prête côté code.** Le service natif peut être lancé sur un hôte BERSA avec stockage local, handler HTTP privé et registre PostgreSQL.
- **Mesure mémoire : code intégré et CI réussie.** La mémoire libre de l'hôte et la limite restante cgroup v1/v2 sont mesurées juste avant le chargement. La valeur la plus prudente est utilisée ; ce contrôle n'est pas une réservation de RAM.
- **CI complet réussi** sur le commit `a05f99e5b53102d6f96da4707dca9a9c1022f479`, workflow `49743457657` : TypeScript, tests automatisés, tests conversationnels, tests du modèle et de l'entraînement, build et contrôle d'indépendance.
- **Aucune infrastructure réelle n'a été créée ni déployée.** Aucun hôte, corpus autorisé de production, tokenizer final, poids entraînés ou modèle actif n'est encore confirmé. Les tests restent des validations logicielles.

## État constaté dans le dépôt

### Déjà présents
- Interface de chat BERSA et historique des conversations.
- Adaptateur WebLLM de prototype dans le navigateur (modèles tiers) ; il ne correspond pas à la cible finale BERSA-LM.
- Contrat de fournisseur, adaptateur de service binding, gestionnaire de runtime natif, handler privé et flux SSE.
- Architecture BERSA-LM-110M, tokenizer BPE, préparation de corpus, dataset, entraînement, checkpoints, quantification et chargement d'artefacts.
- Première infrastructure de sauvegarde/reprise par lots et contrôles de mémoire.
- Route serveur de chat qui sait utiliser un service privé configuré, mais répond 503 lorsqu'aucun moteur privé n'est configuré.

### Non démontré / restant à réaliser
- Aucun artefact de poids BERSA-LM entraîné et validé n'a été confirmé.
- Aucun tokenizer final appris sur le corpus réel et approuvé n'a été confirmé.
- Aucun corpus de production conforme au seuil visé et entièrement autorisé n'a été confirmé.
- Aucun entraînement complet du modèle 110M, évaluation finale ni rapport de qualité n'a été confirmé.
- Aucun hôte de calcul BERSA opérationnel, benchmarké et relié en production n'a été confirmé.
- Aucun bucket R2 de production, manifeste de modèle actif et liaison privée opérationnelle n'a été confirmé.
- Les tests présents dans le dépôt ne sont pas réputés réussis tant qu'ils n'ont pas été exécutés.

## Avancement réel au 15 décembre 2026

- **Phase 0 — audit statique : terminée.** Rapport : `bersa-ai/audits/PHASE_00_CHAT_API_AUDIT.md` (commit `34b87fee780f6eb3796b2eb07d2dccfc51df4a01`). Le trajet interface → API → fournisseur → SSE est identifié. L'authentification du Chat, l'exécution des tests et le raccordement du moteur restent des travaux distincts.
- **Phase 1 — fiabilisation du Chat : socle de code et CI validés ; intégration fonctionnelle en attente du moteur.** La validation stricte du type MIME JSON, des entrées nulles/non-objets et des contenus individuels supérieurs à 16 000 octets est en place ; la troncature silencieuse des messages a été supprimée. **CI réussie sur le commit `a45dd209fdcac3b3e116d06eb680020dc6f7b046`**, workflow `49597345539` : TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production. L'annulation client est transmise au fournisseur privé ; les deux passerelles SSE ont aussi été corrigées pour ne plus écrire dans un flux déjà annulé, et un test dédié vérifie la fermeture silencieuse du flux natif. L'interface prend en charge les visiteurs invités et les comptes connectés : aucune authentification obligatoire ne sera imposée sans décision produit. La détection des flux incomplets est maintenant implémentée : la passerelle navigateur exige le marqueur SSE `[DONE]`, signale explicitement une fermeture prématurée et laisse intact le texte déjà reçu ; elle ne relance pas aveuglément une génération partielle. **CI réussie sur le commit `f19775eca2b349f39c55360847521e502a44702d`**, workflow `49599061034` : TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production réussis. Les fixtures de rédaction longue ont été alignées sur le protocole SSE complet. La continuation explicite est maintenant renforcée : un bouton « Continuer » apparaît pour la dernière réponse interrompue. La requête transmet les échanges précédents et le texte partiel au moteur, avec une instruction séparée pour poursuivre sans répétition. Les fragments sont ajoutés à la réponse existante en supprimant les chevauchements exacts. Correction importante : l'état `interrupted` reste vrai pendant toute la génération et n'est effacé qu'après réception d'une continuation non vide et terminée ; si la connexion est interrompue à nouveau, le bouton de reprise et le texte partiel restent disponibles. L'assemblage du contexte est couvert par un test dédié. **CI réussie sur le commit `3407bfb053b3709e90086fc20c34c2a21f782380`**, workflow `49601084304` : TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production réussis. Le contrôle d'accès reste à auditer et la continuation réelle avec le moteur BERSA-LM attend encore le serveur privé et ses poids. Les deux adaptateurs d'inférence privés (HTTP auto-hébergé et Service Binding Cloudflare) vérifient désormais eux aussi le marqueur SSE terminal `[DONE]`. Une fermeture prématurée du flux interne devient une erreur au lieu d'être transformée en fin normale par le Worker ; le texte déjà transmis est conservé pour permettre la reprise. Des tests dédiés couvrent les deux transports. **CI réussie sur le commit `ebd13f2407b3842b1d2ef2fe90f2a020a1760260`**, workflow `49601635684` : TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement et build de production réussis. La limite locale de 30 requêtes/IP/minute a été testée et son nettoyage mémoire a été durci ; elle reste toutefois propre à chaque instance Worker et ne remplace pas une limitation distribuée pour une ouverture large. Le test bout en bout avec les poids réels du moteur natif attend toujours l'infrastructure. Aucun déploiement de production n'a été lancé.
- **Phase 2 — raccordement natif : composants présents, dépendances d'infrastructure absentes.** L'audit `bersa-ai/audits/PHASE_02_NATIVE_COMPUTE_READINESS.md` confirme que `wrangler.jsonc` ne déclare ni `BERSA_NATIVE_COMPUTE`, ni stockage R2 d'artefacts BERSA, ni configuration de serveur privé. Le code répond donc volontairement 503 lorsque le moteur privé n'est pas disponible. Un hôte de calcul contrôlé par BERSA, sa mémoire mesurée, un stockage privé et des poids entraînés/validés sont des prérequis avant tout raccordement. Aucun binding ou bucket fictif ne sera ajouté.

## Politique permanente de coûts et d'autonomie

- Aucun abonnement payant ni fournisseur d'IA commercial ne doit être un prérequis au fonctionnement des fonctions essentielles de BERSA.
- Le dépôt GitHub est la source du code : interfaces, règles métier, orchestration, moteur, algorithmes, tests et fonctions serverless. Les fonctionnalités doivent être implémentées dans le code existant, sans reconstruire l'application.
- Supabase est le stockage persistant des données BERSA : comptes/profils, conversations, documents, paramètres, corpus autorisé, checkpoints, manifests, tokenizer et artefacts du modèle dans Supabase Storage. Les données privées restent protégées par RLS et les secrets d'administration restent côté serveur.
- L'exécution doit utiliser les fonctions serverless déjà disponibles dans l'environnement applicatif, sans exiger de machine ou serveur physique administré par BERSA. Les limites réelles de CPU, RAM, durée et taille des fonctions doivent être mesurées ; aucune puissance illimitée n'est promise.
- R2, Cloudflare Containers, GPU cloud, API d'IA commerciales et stockage local de serveur ne sont pas des prérequis. Les services payants ne doivent pas être introduits comme dépendances obligatoires.
- Les fonctions essentielles doivent rester utilisables dans les limites de l'environnement gratuit choisi. Les recherches Google, Wikipédia, sites officiels et réseaux sociaux sont des connecteurs facultatifs ; leur panne ne doit pas bloquer le chat ni la rédaction locale.
- Les poids de modèle et checkpoints ne doivent pas être committés dans GitHub : GitHub conserve le code et Supabase Storage conserve les données binaires versionnées.

## Programme et estimations

Les durées sont des estimations de travail, non des dates garanties. Elles supposent un développeur disponible, des accès fonctionnels et une validation rapide. Les phases de constitution du corpus et d'entraînement dépendent fortement des ressources et des droits.

| Phase | Travail | Estimation | Critère de sortie |
|---|---|---:|---|
| 0 | Audit figé, inventaire des chemins Chat/API, configuration et tests existants | 0,5–1 jour | Carte exacte du trajet message → moteur → réponse |
| 1 | Rendre le trajet Chat/API robuste : requête, streaming, erreurs compréhensibles, annulation, reprise et historique | 1–3 jours | Tests du contrat API et du flux réussis ; aucun faux succès |
| 2 | Préparer le Chat natif sans bascule prématurée : sélection explicite du fournisseur, état « moteur indisponible », diagnostics sûrs | 1–2 jours | Le Chat ne prétend jamais répondre si aucun moteur valide n'est chargé |
| 3 | Vérifier et corriger la suite de tests, TypeScript, lint et build ; corriger les régressions | 1–3 jours | Commandes du projet exécutées et résultats consignés |
| 4 | Installer le moteur sur un hôte Linux déjà disponible et contrôlé par BERSA ; privilégier le stockage local et le réseau privé | 2–5 jours après disponibilité du matériel | Hôte privé mesuré, stockage local vérifié, endpoint de santé privé ; aucun abonnement requis |
| 5 | Auditer les sources, licences et autorisations ; constituer les dossiers et les jeux train/validation/test | 1–3 semaines ou plus | Corpus dédoublonné, traçable, autorisé et rapport d'admission conforme |
| 6 | Finaliser le tokenizer, le découpage en séquences, le streaming du corpus et les empreintes reproductibles | 3–5 jours | Tokenizer versionné et dataset reproductible sans fuite entre splits |
| 7 | Mesurer l'entraînement sous plafond 1 Gio ; corriger l'estimateur, l'optimiseur, les activations, les checkpoints et les reprises | 1–2 semaines | Benchmark de pic mémoire réel et entraînement pilote interrompu/repris sans divergence |
| 8 | Entraîner BERSA-LM depuis zéro sur l'hôte retenu | Plusieurs semaines à plusieurs mois selon corpus, matériel et nombre de tokens | Poids issus d'un entraînement réel, checkpoints récupérables et journal complet |
| 9 | Évaluer la qualité, le français, les langues ciblées, le raisonnement, la sécurité et les hallucinations | 1–2 semaines, puis itérations | Rapport d'évaluation indépendant et seuils d'acceptation définis atteints |
| 10 | Publier un artefact versionné, tokenizer correspondant, manifeste actif et chargement contrôlé | 2–4 jours | Runtime charge uniquement un modèle validé et expose un health fiable |
| 11 | Relier le Chat de production au runtime BERSA-LM via le fournisseur natif ; tests de bout en bout | 2–4 jours | Un utilisateur envoie une question et reçoit une réponse réellement générée par BERSA-LM |
| 12 | Stabilisation, charge, sécurité, mobile, reprise après panne, sauvegardes et documentation | 3–5 jours | Tests d'acceptation réussis et plan de retour arrière disponible |

## Calendrier réaliste

- **Chat techniquement prêt à recevoir un moteur privé :** environ 1 à 2 semaines de travail, après audit et tests.
- **Infrastructure privée prête :** 2 à 5 jours après obtention d'un hôte compatible et des accès.
- **Corpus admissible :** 1 à 3 semaines au minimum si les sources autorisées sont accessibles ; davantage si les autorisations manquent.
- **BERSA-LM entraîné et évalué :** impossible à dater sérieusement avant de connaître le matériel, le volume de tokens et les performances mesurées. Prévoir plusieurs semaines à plusieurs mois.
- **Chat connecté à BERSA-LM validé :** environ 1 à 2 semaines après disponibilité des poids, du tokenizer, de l'hôte et du rapport d'évaluation.

**Estimation globale indicative :** 6 à 12 semaines si le matériel et le corpus autorisé sont rapidement disponibles et si l'entraînement se déroule sans incident. En l'absence de budget, de serveur ou de corpus autorisé, le calendrier sera suspendu sur ces dépendances ; il serait trompeur de promettre une date de mise en service.

## Ordre d'exécution obligatoire

1. Phase 0 : audit précis.
2. Phases 1 à 3 : fiabiliser le Chat et les tests sans remplacer le moteur par un modèle tiers.
3. Phases 4 à 7 : rendre possible et mesurer le pipeline privé et la limite mémoire.
4. Phases 8 et 9 : entraîner et évaluer le vrai BERSA-LM.
5. Phases 10 à 12 : publier, connecter, tester et stabiliser.

## Décision de mise en service

Le Chat ne bascule vers BERSA-LM que si les quatre conditions suivantes sont simultanément vraies :
1. les poids sont issus d'un entraînement BERSA vérifiable ;
2. le tokenizer correspond exactement à ces poids ;
3. le rapport d'évaluation est accepté ;
4. le runtime privé passe les contrôles de santé, mémoire, sécurité et génération.

Tant que ces conditions ne sont pas remplies, le Chat doit afficher clairement que le moteur natif est en préparation plutôt que d'inventer une réponse ou d'appeler silencieusement un fournisseur tiers.

## Mise à jour d'avancement — 15 décembre 2026, fin de session

### Travaux validés depuis la version précédente du programme

- Fiabilisation du flux SSE, annulation et continuation des réponses interrompues.
- Validation CI complète du socle chat et du modèle, notamment sur le commit `20e4c72e4bc063318952eb3e2a20712db0cee114`, run `49607970884`.
- Chargement du manifeste à partir des octets exacts dont l'empreinte a été vérifiée, pour éviter une seconde lecture mutable.
- Inscription de versions désormais conditionnée à un manifeste v2 valide, au tokenizer présent et aux empreintes SHA-256 obligatoires.
- Promotion et rollback revérifient les empreintes du manifeste et du tokenizer.
- Vérification des fragments de tenseurs INT8 (présence, taille, checksum, SHA-256 et confinement sous le préfixe du modèle) ajoutée avant inscription et activation.
- CI complète réussie sur le commit `d639eac243a800b73ed083299f841c702dde555c`, run `49608328443` : TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement et build de production.
- Tests supplémentaires du vérificateur de fragments ajoutés dans le commit `ce8e39d127045b676a5e26ad386aea7fc5ebc706`. Leur CI propre reste à confirmer.

### Liste de contrôle restante pour la première version complète

L'expression « première version complète » désigne ici une version exploitable et vérifiée du Chat BERSA connecté à un véritable BERSA-LM entraîné, et non simplement un build vert.

1. **Terminer la validation des changements récents** : CI du commit `ce8e39d127045b676a5e26ad386aea7fc5ebc706`, corriger toute régression, puis obtenir TypeScript, tous les tests et build verts.
2. **Fermer les points de sécurité du cycle d'artefacts** : examiner la cohérence des écritures de version et du pointeur actif en cas d'échec partiel, tester le rollback, les objets manquants et les écritures concurrentes ; documenter une conversion contrôlée des artefacts v1 historiques si de tels artefacts existent.
3. **Finaliser le contrat du moteur natif** : santé/version, limites de génération, erreurs structurées, authentification interne, annulation, SSE terminal, reprise, timeout et comportement explicite si moteur indisponible.
4. **Installer l'hôte privé de calcul BERSA** : hôte contrôlé par BERSA, runtime Node/Bun, ressources CPU/RAM mesurées, réseau privé, secrets côté serveur, journalisation et redémarrage supervisé.
5. **Connecter le stockage des modèles** : bucket privé R2 ou stockage BERSA équivalent, liaison privée au Worker, politique d'accès et sauvegarde des poids, tokenizer, manifeste, rapports d'évaluation et checkpoints.
6. **Raccorder la télémétrie réelle** : brancher `createBersaNodeMemorySampler` sur le processus d'inférence et enregistrer RSS, heap, external et ArrayBuffers pendant chargement, préremplissage, génération, annulation et déchargement. Le seuil de 1 Gio n'est accepté qu'après mesures sur l'hôte réel.
7. **Constituer le corpus autorisé** : inventorier les sources, vérifier droits d'entraînement et provenance, dédoublonner, filtrer la qualité, établir les dossiers et séparer train/validation/test sans fuite. L'objectif est de produire 10 000 exemples d'entraînement générés au total, avec au moins 1 000 par dossier ; le nombre de documents sources nécessaire est distinct et dépend de leur longueur et de la préparation.
8. **Finaliser et figer le tokenizer** : apprentissage sur le corpus accepté, tests de couverture linguistique, sérialisation déterministe, empreinte et version liées au dataset.
9. **Exécuter un entraînement pilote reproductible** : petit lot, checkpoint, interruption, reprise, vérification des pertes, stabilité et consommation mémoire réelle.
10. **Entraîner BERSA-LM depuis zéro** : journaux de données/configuration, graines, checkpoints, progression et traçabilité des poids. Ne pas déclarer le modèle entraîné avant l'existence d'un artefact produit par cet entraînement.
11. **Évaluer et accepter le modèle** : tests français et langues prioritaires, connaissances, suivi d'instructions, rédaction longue, factualité, sécurité, biais et hallucinations ; rapport de validation mesurable et critères d'acceptation définis.
12. **Publier une version immuable** : poids, tokenizer, manifeste, empreintes, rapport d'évaluation et identifiant de version ; inscription, validation, promotion et test de rollback.
13. **Connecter le Chat au moteur natif** : liaison privée effective, aucun repli silencieux vers un fournisseur tiers, test réel question → génération → réponse dans l'interface existante.
14. **Recette fonctionnelle du Chat** : invités et comptes connectés selon les règles produit, historique, réponses longues, continuation, mobile, erreurs réseau, surcharge, annulation et reprise.
15. **Durcissement avant ouverture** : limitation distribuée des requêtes, contrôle d'accès, protection contre abus, gestion des secrets, tests de charge, sauvegarde/restauration, alertes et plan de retour arrière.
16. **Documentation et mise en service** : guide d'exploitation, versions et limites connues, procédure de mise à jour du modèle, critères d'incident, validation finale et autorisation explicite de déploiement.

### Critères de sortie de la première version

La V1 ne sera déclarée terminée que lorsque les conditions suivantes sont toutes satisfaites :

- le workflow CI complet est vert sur le commit final ;
- le Chat de l'application existante envoie et reçoit réellement des réponses depuis BERSA-LM, sans moteur tiers caché ;
- les poids proviennent d'un entraînement BERSA documenté et le tokenizer correspond exactement ;
- le rapport d'évaluation est accepté et la version active est immuable et vérifiée ;
- l'hôte privé, le stockage et la liaison sont sécurisés et supervisés ;
- la mémoire est mesurée en conditions représentatives ; toute promesse de plafond de 1 Gio est étayée par ces mesures ;
- les tests de conversation longue, flux SSE, annulation, continuation, charge, sécurité et rollback passent ;
- les procédures d'exploitation et de restauration sont documentées ;
- le déploiement final est explicitement autorisé.

**Blocages externes majeurs :** disponibilité d'un hôte de calcul adéquat, accès réseau privé et stockage, corpus dont les droits d'entraînement sont confirmés. Les durées d'entraînement et d'évaluation ne peuvent pas être garanties avant le benchmark matériel et le comptage des tokens du corpus.

### Avancement de la session — 15 décembre 2026

**Étape 1 — validation du socle et du vérificateur de fragments : TERMINÉE.**
- CI du commit `ce8e39d127045b676a5e26ad386aea7fc5ebc706`, run `49608726630` : TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement et build réussis.

**Étape 2 — intégrité du registre et transitions de versions : TERMINÉE au niveau du code et de la CI.**
- Compensation du statut candidat/rollback si l'écriture du pointeur actif échoue.
- Pointeur actif mémorisant la version précédente pour permettre la réconciliation.
- Fonction `reconcileBersaModelVersionRegistry` réparant les statuts après une transition partiellement enregistrée.
- Tests couvrant échec d'écriture du pointeur, promotion partiellement validée et rollback partiellement validé.
- CI du commit `1e415506af9ddeba85bb0abda332e98a86202627`, run `49609896888` : toutes les étapes réussies, y compris build de production et contrôles finaux du workflow.

**Précision :** cette validation porte sur le code, les tests et le build. Elle ne prouve pas qu'un bucket R2, un hôte de calcul privé ou un modèle entraîné sont déjà disponibles en production.

**Étape 3 — contrat du moteur natif : TERMINÉE au niveau du code et de la CI.**
- Endpoint de santé fail-closed avec HTTP 503 si le moteur ou l'identité de version n'est pas valide.
- Validation stricte des types MIME et des payloads JSON.
- Limite de requête portée à 256 000 octets, avec plafond de génération cohérent avec le fournisseur privé.
- Tests de contexte long, de paramètres de génération, de démarrage et d'indisponibilité.
- CI complète réussie sur le commit `978b556ea22cc9a4f69cd660690d128d7c0bb73a`, run `49610921805`.

**Étape 4 — hôte privé de calcul : BLOQUÉE PAR UNE RESSOURCE EXTERNE.** Le dépôt contient le service natif et les adaptateurs de stockage, mais aucun hôte BERSA, système d'exploitation, capacité RAM mesurée ni réseau privé confirmé. Aucun nom de service, adresse, bucket ou secret ne sera inventé.

### Étape 4 — choix de l'hôte : voie Cloudflare Containers identifiée, décision externe requise

Une voie additive a été évaluée sans modifier la configuration existante : un Worker de calcul distinct pourrait gérer un Container via Durable Object, tandis que le Worker applicatif l'appellerait par Service Binding. Les instances publiées vont jusqu'à 12 GiB RAM, 4 vCPU et 20 GB de disque, mais exigent Workers Paid. Le disque de Container étant éphémère par défaut, les artefacts doivent rester dans un stockage persistant comme R2.

Les types d'instances documentés ne présentent pas d'option GPU. Cette voie peut être évaluée pour l'inférence CPU ; elle ne constitue pas une garantie de performance ni une solution de formation accélérée. La limite mémoire de 1 Gio devra être mesurée sur le modèle réel.

Aucune configuration Containers, Durable Object, bucket, liaison ou déploiement n'a été ajouté. L'étape 4 attend la confirmation d'un compte Workers Paid autorisé pour Containers et du budget correspondant, ou la disponibilité d'un serveur Linux BERSA dédié.

Références officielles :
- https://developers.cloudflare.com/containers/
- https://developers.cloudflare.com/containers/platform/limits/
- https://developers.cloudflare.com/containers/api/durable-object-container/
- https://developers.cloudflare.com/containers/platform/pricing/

### Étape 4 — prévalidation logicielle du budget mémoire : TERMINÉE

Le service natif R2 et le service storage-neutral exigent maintenant un budget mémoire explicite, entier sûr et strictement positif. Les tests couvrent les valeurs absentes, nulles et non finies. CI complète réussie sur le commit `1953bd6c36e8b1d270ce661b4f11800ea4aa4b4d`, run `49611353736`.

**Étape 4 — installation réelle de l'hôte : TOUJOURS BLOQUÉE.** Le contrôle ci-dessus valide seulement la configuration logicielle du budget ; il ne mesure pas la RAM de la machine. L'hôte, sa limite mémoire, le stockage persistant et le réseau privé doivent encore être fournis et vérifiés.


### Décision d'architecture — autonomie sans abonnement obligatoire (15 décembre 2026)

La voie Cloudflare Workers Paid / Containers est retirée du chemin critique. La cible par défaut devient un service privé BERSA exécuté sur un ordinateur ou serveur Linux déjà disponible, avec Node.js ou Bun, stockage local persistant et accès privé depuis la passerelle existante. Aucun service d'inférence tiers, abonnement payant, GPU cloud, bucket R2 payant ou API commerciale ne doit être nécessaire au démarrage. Le stockage local devra être implémenté et testé avant le raccordement du modèle. Si aucun matériel BERSA n'est disponible, l'étape d'exécution reste matériellement bloquée ; la documentation et le code indépendant de l'hébergement peuvent continuer, mais aucun modèle ne sera déclaré opérationnel.

Les recherches Google, Wikipédia et sites externes restent des connecteurs facultatifs : elles enrichissent les réponses avec des sources, mais le chat local ne doit pas dépendre de leur disponibilité.


### Étape suivante — stockage local autonome : CODE ET CI VALIDÉS (15 décembre 2026)

Un adaptateur `bersa-ai/model/filesystem-artifact-store.ts` implémente désormais le contrat `BersaArtifactStore` sur le disque local d'un hôte Node.js/Bun BERSA. Il exige un répertoire racine absolu, refuse les clés avec traversée de répertoires et les liens symboliques dans l'arborescence, crée les répertoires avec des permissions restrictives, écrit dans un fichier temporaire exclusif puis remplace la cible par renommage. Les lectures retournent une copie indépendante des octets. Le module reste volontairement hors du barrel partagé Worker/navigateur : son import `node:fs` doit rester un choix explicite côté serveur.

Tests ajoutés pour persistance, copies de buffers, remplacement, absence d'objet, chemins dangereux et lien symbolique. **CI complète réussie sur le commit `02a39ad5d522cdc7dbdcd0a582d4139e5d177d92`, run `49612952248`** : TypeScript, tests automatisés, tests du cœur conversationnel, tests BERSA-LM/entraînement, build et contrôles finaux réussis.

**Limite restante :** l'adaptateur est créé et testé, mais n'est pas encore raccordé au gestionnaire du moteur natif ni à un processus Linux opérationnel. Il ne prouve ni la présence d'un serveur BERSA, ni la disponibilité de poids entraînés, ni une mesure mémoire réelle.


### Étape suivante — composition du moteur natif sur disque local : CODE ET CI VALIDÉS

Le point d'entrée `bersa-ai/src/filesystem-native-compute-service.ts` compose désormais l'adaptateur disque avec le service natif storage-neutral existant. Il construit le service sans lecture immédiate des poids, conserve le chargement paresseux, réutilise les validations d'artefacts/versions/mémoire et expose le même contrat privé `fetch`/SSE. Aucun bucket R2, binding Cloudflare, API externe ou abonnement n'est requis pour cette composition. Tests ajoutés : démarrage paresseux, réponse 503 tant qu'aucun modèle actif validé n'existe sur disque et refus d'un budget mémoire invalide.

**CI complète réussie sur le commit `95247f012f169239179644834da5f2ef220875b3`, run `49613276902`** : TypeScript, tests automatisés, tests du cœur conversationnel, tests du modèle/entraînement, build et contrôles finaux réussis.

**Limite :** cette composition est validée en tests, mais aucun processus Linux n'a été installé ni démarré sur un ordinateur BERSA. Aucun modèle entraîné n'est encore disponible ; l'endpoint de santé reste donc volontairement non prêt.


### Rectification d'architecture — GitHub + Supabase + serverless

La voie de stockage sur système de fichiers local a été retirée : elle ne correspond pas à l'architecture demandée. Les fichiers `filesystem-artifact-store.ts`, `filesystem-native-compute-service.ts` et leurs tests ont été supprimés. Le stockage d'artefacts est maintenant ciblé sur Supabase Storage via `supabase-artifact-store.ts`, et `supabase-native-compute-service.ts` compose cet adaptateur avec le moteur natif existant. Les données applicatives restent dans Supabase Database/Storage ; le code source et les tests restent dans GitHub. Le service Supabase est injecté côté serveur, sans clé service-role dans le navigateur. Ces nouveaux adaptateurs doivent encore passer la CI et être raccordés au runtime serverless existant ; cela ne prouve pas que le modèle entraîné est prêt ni que les quotas gratuits suffiront à une inférence 110M soutenue.


---

## Décision d'architecture mise à jour — 15 décembre 2026

**Cette décision remplace toute instruction antérieure qui imposerait Supabase Storage, R2, un stockage disque local, un serveur privé permanent ou une machine dédiée comme condition de stockage ou de fonctionnement du Chat.** Elle s'aligne sur la demande explicite : GitHub comme centre de stockage/versionnement, calcul prioritaire dans le navigateur, aucune machine physique de stockage à fournir.

Le document de référence détaillé est désormais : `bersa-ai/docs/ARCHITECTURE_GITHUB_BROWSER.md`.

### Architecture retenue

- GitHub conserve le code et les données techniques versionnées de BERSA : corpus autorisé, tokenizer, manifests, poids, checkpoints, évaluations et documentation.
- BERSA-LM doit s'exécuter dans le navigateur sur l'appareil existant : WebGPU si disponible, sinon WebAssembly/JavaScript lorsque les ressources le permettent.
- GitHub Actions peut effectuer des tâches ponctuelles dans ses quotas ; il ne remplace pas un moteur d'inférence permanent et ne fournit pas une puissance illimitée.
- Les données privées et les conversations ne doivent jamais être placées dans un dépôt public. Toute écriture dans un dépôt privé exige une authentification sûre, sans jeton exposé au navigateur.
- Les anciens adaptateurs disque, R2, Supabase Storage et serveur privé sont des éléments historiques/provisoires et ne doivent pas être rendus obligatoires dans le parcours cible.
- Le prototype WebLLM/Qwen ne constitue pas BERSA-LM et ne doit pas être utilisé comme moteur final.

### Recherche documentaire : état corrigé

La recherche multi-sources existe déjà dans `bersa-ai/src/public-web-research.ts` et `src/server.ts`. Elle couvre Google, Bing, DuckDuckGo, Google News, Wikipédia, Crossref, OpenAlex, Open Library, Europe PMC, arXiv, GDELT, annuaires d'éditeurs/revues et découverte de contenus publics sur plusieurs réseaux sociaux. La page du chat transmet déjà les sources récupérées au contexte du modèle. **L'affichage final des titres et liens de sources dans la conversation reste à terminer** ; l'existence du moteur de recherche ne signifie pas que toutes les sources possibles sont accessibles ou que tous les résultats sont fiables.

### État de service

Le chat n'est pas encore certifié opérationnel avec BERSA-LM : le code du runtime natif et du fournisseur existe, mais les poids réellement entraînés et évalués ne sont pas établis, et le chemin navigateur utilise encore un prototype WebLLM/Qwen tandis que le chemin hébergé dépend d'un moteur privé non configuré. Il faut donc terminer le raccordement navigateur, le stockage GitHub sécurisé, les sources visibles et l'entraînement/validation avant de déclarer le chat pleinement opérationnel.

Les étapes A à L de `bersa-ai/docs/ARCHITECTURE_GITHUB_BROWSER.md` remplacent l'ancien ordre des phases lorsque celui-ci mentionne une machine, un serveur privé, R2 ou Supabase comme prérequis. Aucune production n'est déployée dans le cadre de cette mise à jour.


## Mise à jour de construction — stockage GitHub et sources du chat

- Le dépôt `bersainfos-arch/bersa-com` est actuellement public. Les données personnelles, conversations privées et corpus confidentiels ne doivent pas y être enregistrés.
- Le lecteur GitHub public `bersa-ai/src/github-artifact-store.ts` a été ajouté. Il valide les chemins, borne la taille des fichiers et refuse toute écriture anonyme depuis le navigateur. Il est exposé par `bersa-ai/src/provider.ts`.
- L'adaptateur de stockage disque local et son export public ont été supprimés après vérification des références. Aucun stockage local sur une machine serveur n'est retenu.
- Les sources de recherche sont maintenant conservées dans l'historique du message assistant et la section de liens « Sources consultées » a été ajoutée à l'interface. Un test de persistance des sources a été ajouté.
- **Validation encore requise :** la CI du dernier commit n'a pas retourné de run consultable dans cette session ; les tests TypeScript/Vitest/build ne sont donc pas déclarés réussis. Les essais Chrome, Edge et Android restent à effectuer.
- **Reste majeur :** le lecteur GitHub est en lecture seule. L'écriture de données privées dans GitHub exige un dépôt privé et une authentification sûre côté serveur/Actions ; aucun jeton ne sera exposé dans le navigateur. Le stockage des conversations, du corpus, des checkpoints et des poids n'a pas encore été migré intégralement vers GitHub.


## Principe éditorial obligatoire des réponses du chat

Les moteurs de recherche, sites web, plateformes, encyclopédies, éditeurs et publications ne sont que des sources documentaires. Ils ne constituent jamais en eux-mêmes la réponse à l'utilisateur. BERSA doit extraire et comprendre les informations utiles, confronter les sources, puis rédiger une réponse autonome, structurée, approfondie et en français naturel et soigné. La réponse commence par traiter directement la question ; elle explique les faits et raisonnements au lieu de recopier les titres, liens ou extraits. Les références et liens détaillés restent dans la section documentaire distincte sous la réponse. Le moteur doit distinguer notice, extrait et texte intégral réellement consulté, et ne jamais inventer des faits ou des références.


## Audit général — étape 1 (15 décembre 2026)

Le rapport statique détaillé est enregistré dans bersa-ai/audits/ETAPE_01_AUDIT_GENERAL_APPLICATION.md (commit 91a64b9f51ea8fe862cbcba4e975a6270d790895). Il confirme l'existence de l'interface, de l'historique, de la bibliothèque documentaire, du pipeline de recherche, du contrat SSE et de briques préparatoires BERSA-LM. Il confirme aussi que le chat utilise un fournisseur privé et répond 503 lorsque celui-ci n'est pas configuré ; aucun poids BERSA-LM entraîné et validé n'a été prouvé.

### Contradictions documentaires identifiées et neutralisées

- bersa-ai/README.md présentait encore WebLLM/Qwen comme fonctionnement actuel : un avertissement de dépréciation est maintenant ajouté en tête.
- bersa-ai/docs/NATIVE_COMPUTE_SERVICE.md contenait des procédures incompatibles (hôte Linux, R2, Supabase Storage, Containers et serveur privé) : un avertissement prioritaire et une décision de remplacement sont ajoutés en tête et en fin de document.
- Les fichiers de prototypes locaux/R2/Supabase restent présents dans le dépôt : ils ne sont pas supprimés dans cet audit, car une suppression sans cartographie complète des imports pourrait casser le build. Ils sont classés comme composants historiques non retenus pour la cible.

### État de clôture de l'étape 1

- [x] Audit statique du dépôt et du parcours Chat/API.
- [x] Inventaire des fonctions existantes et des composants de recherche/stockage.
- [x] Identification des blocages d'inférence et des risques d'authentification.
- [x] Identification et neutralisation documentaire des contradictions architecturales majeures.
- [ ] Exécution des tests TypeScript, unitaires, lint et build sur la révision courante.
- [ ] Vérification sur Chrome/Edge/Android.
- [ ] Vérification du parcours chat avec un vrai runtime BERSA-LM et des poids entraînés.

**Conclusion : audit statique et harmonisation documentaire terminés. Validation fonctionnelle non terminée et dépendante des tests d'exécution et de l'existence des poids/runtime.** Ne pas présenter l'étape comme entièrement validée en production.


## Clôture de l'étape 1 — audit statique (15 décembre 2026)

Le périmètre d'audit statique et de cartographie est maintenant terminé. Le rapport complet est disponible dans bersa-ai/audits/ETAPE_01_AUDIT_GENERAL_APPLICATION.md.

La cartographie confirme deux parcours distincts dans browser-engine.ts : le chat hébergé, utilisé par la conversation principale et la rédaction, et l'ancien moteur WebLLM/Qwen, encore référencé par le sélecteur local et le laboratoire technique. Elle confirme également que le lecteur GitHub est en lecture seule et que le runtime natif conserve des dépendances R2/Supabase historiques.

Décision de passage : l'étape 1 (audit statique) est clôturée. Les tests d'exécution, la recette navigateur et le test de bout en bout avec un modèle réellement entraîné restent des critères de validation ultérieurs ; ils ne sont pas déclarés réussis. La prochaine étape de construction sera l'étape 2 : finaliser l'architecture GitHub + navigateur, le stockage des artefacts shardés et le chargement BERSA-LM côté navigateur, sans serveur physique ni service de stockage tiers obligatoire.


## Étape 2 — premier incrément de code ajouté (15 décembre 2026)

Un point d'entrée navigateur GitHub → runtime BERSA-LM a été ajouté dans `bersa-ai/src/browser-bersa-engine.ts`, avec tests de garde et export dans le fournisseur public. Le chemin navigateur est paresseux, lecture seule, n'utilise aucun jeton GitHub et exige un budget mémoire explicite. L'import de l'ancien adaptateur R2 a été rendu dynamique pour ne pas le charger dans le parcours navigateur.

**Étape 2 non clôturée.** Aucun pointeur de version active, artefact de modèle, tokenizer entraîné ou checkpoint validé n'a été trouvé dans le dépôt. Le chat n'est pas encore raccordé à ce chargeur. Le runtime de calcul existant est JavaScript/CPU ; aucun backend WebGPU BERSA-LM n'a été confirmé. Les tests ajoutés n'ont pas été exécutés. Voir le rapport d'audit, section 13, pour les critères précis restant à satisfaire.


### Étape 2 — contrat de publication GitHub

Le contrat de publication des artefacts est documenté dans `bersa-ai/docs/GITHUB_MODEL_ARTIFACT_PUBLICATION.md` : structure versionnée, shards INT8 de 4 MiB recommandés, manifeste SHA-256, tokenizer lié à la version, publication immuable et promotion conditionnée par une vraie évaluation. Deux tests du lecteur GitHub couvrent maintenant les limites de taille en streaming et les erreurs HTTP non-404. Ils restent à exécuter.

L'étape 2 n'est pas terminée : pas de checkpoint entraîné et validé, pas de tokenizer/manifest publié et pas de pointeur actif réel. Le navigateur ne peut qu'effectuer la lecture ; la publication nécessite un contexte autorisé de mainteneur ou une tâche CI à permissions limitées, sans jeton côté client.


### Étape 3 — export candidat ajouté (15 décembre 2026)

Le dépôt contient maintenant `model/candidate-export.ts`, exporté par `model/index.ts`. Ce pipeline valide le checkpoint et le tokenizer avant écriture, génère les artefacts INT8 shardés, publie le manifeste après les shards et vérifie leur intégrité. Les tests de prévalidation sont ajoutés.

**Critères non satisfaits :** aucun checkpoint de modèle entraîné n'est disponible ; aucun export réel n'a été produit ; aucun test n'a été exécuté dans cette session ; aucune validation indépendante ni activation n'est possible. Le chat ne doit pas être raccordé à des poids inexistants. Prochaine opération : fournir un environnement de calcul autorisé et un corpus d'entraînement licencié, puis exécuter l'entraînement par petits essais mesurés avant de lancer un entraînement de grande taille.


### Étape 3 — test d'intégration complet sur architecture jouet

Un test relie désormais les fonctions déjà présentes : corpus autorisé → entraînement natif minuscule → évaluation tenue à part → checkpoint + tokenizer → export INT8 → vérification des shards. Il utilise des données synthétiques créées uniquement pour les tests et une architecture minuscule ; il ne prétend pas entraîner ni valider le modèle 110M. Le test a été ajouté mais n'a pas encore été exécuté dans cette session.


### Étape 4 — diagnostic CI et correction TypeScript (15 décembre 2026)

La première exécution CI sur la révision précédente a échoué pendant `bun run typecheck` : `browser-bersa-engine.ts` transmettait un champ `prefix` interdit par le type `Omit<BersaRuntimeArtifactOptions, "prefix">`. Le champ a été retiré ; le préfixe d'artefacts est fourni par le registre de version active au moment du chargement. Le fichier corrigé a été relu sur la branche.

Le workflow CI a également été durci : la migration privée des mémoires n'est plus déclenchée automatiquement par un push ; elle exige maintenant un lancement manuel avec l'entrée booléenne d'autorisation activée. Aucun lancement de migration n'a été effectué.

**Validation encore ouverte :** aucun nouveau résultat CI n'est encore associé aux commits correctifs consultés. Les tests et le build ne sont donc pas déclarés réussis. Le prochain contrôle doit confirmer le passage TypeScript, puis permettre aux suites de tests et au build de s'exécuter.


### Étape 5 — libération déterministe du graphe d'autodifférentiation (15 décembre 2026)

L'inspection de `model/train-step.ts` a révélé que chaque pas d'entraînement créait un `GradientTape` sans appeler explicitement `release()` après la mise à jour de l'optimiseur. Le ramasse-miettes pouvait récupérer les graphes devenus inaccessibles, mais la libération n'était pas déterministe. Les chemins AdamW et Adafactor utilisent maintenant un bloc `try/finally` qui libère les activations et gradients capturés immédiatement après la consommation des gradients par l'optimiseur, y compris si une opération échoue. Un import de type inutilisé a également été retiré.

Le test `model/train-step.test.ts` vérifie désormais que les paramètres sont mis à jour, que l'étape d'optimiseur progresse et que les gradients sont effacés après le pas. Les deux fichiers ont été relus sur GitHub.

**Limite de validation :** le test est ajouté mais n'a pas été exécuté dans cette session. Aucun gain chiffré de mémoire ou de vitesse n'est revendiqué ; il faudra mesurer ces valeurs lors d'une exécution réelle.


### Étape 6 — estimation mémoire du Transformer et nettoyage du checkpointing (15 décembre 2026)

L'analyse du graphe réel a montré que l'ancien calcul sous-estimait les besoins : il ne comptabilisait pas explicitement les probabilités d'attention triangulaires ni les logits de vocabulaire et leur gradient. Le calcul a été remplacé par `estimateBersaTrainingMemory()`, qui détaille poids, gradients, deux moments AdamW, réserve de sécurité, sorties de blocs conservées, espace de travail d'un bloc recomputé, probabilités d'attention et logits/gradient de perte. L'initialisation refuse désormais un modèle lorsque ce total dépasse le plafond configuré.

Pour la configuration BERSA-LM 110M (32 000 tokens, 768 dimensions, 12 blocs, contexte 2 048), l'estimation du code est d'environ **3 056 715 776 octets (2,85 Gio)** avec le chemin d'entraînement AdamW actuel. Ce chiffre est une estimation statique conservatrice, pas une mesure réelle sur téléphone ou ordinateur. Le plafond par défaut actuel de 1 Gio bloque donc volontairement l'initialisation 110M au lieu de risquer une allocation mémoire non maîtrisée. Un entraînement 110M complet n'est pas réaliste sur un téléphone Android ordinaire avec ce moteur Float32.

Le checkpointing des blocs libère maintenant le graphe de la passe avant après avoir conservé la sortie, puis libère le graphe temporaire de recomputation après la rétropropagation. Le pas d'entraînement efface également explicitement les gradients des paramètres après que l'optimiseur les a consommés. Cette dernière correction est importante : `GradientTape.release()` ne pouvait pas effacer à lui seul les gradients des poids, car ces poids sont des variables externes au tape de calcul du pas.

Tests ajoutés/renforcés : estimation des probabilités d'attention et des logits, vérification du plafond mémoire, et vérification de l'effacement des gradients après l'optimiseur. Les fichiers concernés ont été relus sur la branche. **Aucun test Vitest, typecheck ou build n'a encore été exécuté** ; aucun résultat de performance mesuré n'est revendiqué.


### Étape 7 — filtrage des tokens internes en génération (15 décembre 2026)

L'audit de la génération a montré que le moteur pouvait sélectionner des IDs techniques du tokenizer (PAD, UNK, BOS et emplacements `<unused_n>`). Le décodage masquait certains tokens de frontière, mais pas tous les tokens réservés : le chat risquait donc d'afficher des marqueurs internes ou des caractères de remplacement.

Le moteur `generation.ts` accepte maintenant `bannedTokenIds` et les exclut réellement du choix greedy comme de l'échantillonnage top-k/température. Le token EOS reste autorisé pour arrêter proprement la réponse. Les IDs interdits sont validés avant inférence. Le chemin asynchrone/streaming applique exactement le même filtre.

Le contrat du runtime expose cette option. Le fournisseur natif la configure automatiquement à partir du tokenizer : PAD, UNK, BOS et tous les tokens `<unused_n>` sont interdits ; EOS reste le marqueur d'arrêt. Les tokens ordinaires restent disponibles.

Tests ajoutés : filtrage greedy, filtrage avec température, filtrage en streaming, rejet d'un ID interdit invalide et propagation du filtre à travers le runtime. Les fichiers modifiés ont été relus sur la branche.

**Validation non exécutée :** aucun résultat Vitest/typecheck/build n'est disponible pour ces commits. Cette correction évite des tokens techniques dans la sortie ; elle ne rend pas un modèle non entraîné cohérent et ne prouve pas encore que le chat principal utilise ce fournisseur.


### Vérification de l'environnement d'exécution — 15 décembre 2026

Une tentative de validation a été effectuée dans un environnement distant isolé après clonage de la branche publique `icon-512.png`. Le dépôt a bien été cloné. Cet environnement fournit Node.js v24.22.1, mais ni Bun ni npm ; il ne peut donc pas installer les dépendances du projet ni lancer Vitest, TypeScript, ESLint ou Vite. La recherche d'une exécution GitHub Actions liée au dernier commit n'a retourné aucun workflow run. En conséquence, les tests restent **non exécutés** et aucun succès de build/typecheck n'est déclaré.

La correction de génération est enregistrée, mais il reste à exécuter sur un environnement Bun autorisé : `bun install --frozen-lockfile`, `bun run test:bersa-model`, `bun run test:bersa-core`, `bun run typecheck`, `bun run lint` et `bun run build`. Aucun déploiement ni migration de base de données n'a été effectué.


### Étape 8 — libération du graphe de calcul pendant l'évaluation (15 décembre 2026)

L'audit du chargement actif a confirmé les contrôles déjà présents : empreinte SHA-256 du manifeste et du tokenizer, correspondance de l'architecture et des formes de tenseurs, rapport de validation, limites de taille et prévision mémoire. Le chargement échoue si un de ces éléments manque ou ne correspond pas.

Un défaut de cycle de vie a toutefois été trouvé dans `training-stream-evaluation.ts` : chaque exemple de validation créait un `GradientTape` sans libérer son graphe après calcul de la perte. L'évaluation ne fait aucune rétropropagation ; conserver ces graphes est inutile et peut augmenter la mémoire consommée pendant les évaluations de grands corpus.

Correction appliquée : le calcul de chaque exemple est maintenant placé dans un `try/finally` et appelle `tape.release()` systématiquement, y compris si le calcul de perte échoue. Le résultat numérique reste calculé avant la libération. Fichier relu après écriture.

**État de l'intégration du chat :** le serveur principal `src/server.ts` ne charge pas encore automatiquement `createBersaBrowserEngine` ni le fournisseur natif. Le point d'entrée navigateur existe, mais il est distinct du chemin serveur actuel. Le serveur renvoie encore HTTP 503 si ni `BERSA_AI_BASE_URL`/`BERSA_AI_MODEL` ni le binding `BERSA_NATIVE_COMPUTE` ne sont configurés. Ne pas brancher le moteur 110M sur le chat avant qu'un artefact réel, entraîné et validé soit disponible et qu'un environnement d'exécution compatible soit choisi : le simple fait de créer des poids aléatoires ne constitue pas un modèle conversationnel.

**Validation non exécutée :** le clone de la branche est possible, mais l'environnement distant disponible n'a ni Bun ni npm ; les tests et le build ne peuvent pas être lancés dans cet environnement. Aucun déploiement n'a été effectué.

### Phase 9 — audit du raccordement réel au Chat (15 décembre 2026)

**Résultat : audit terminé ; bascule du Chat bloquée par l'absence d'un modèle BERSA-LM actif.**

Vérifications effectuées sur la branche `icon-512.png` :

- `src/routes/bersa-ai.tsx` utilise encore `streamHostedBersaResponse` pour le parcours de conversation principal.
- `bersa-ai/src/browser-engine.ts` contient encore le prototype WebLLM/Qwen et l'adaptateur HTTP vers `/api/bersa-ai/chat`. Ce prototype n'est pas BERSA-LM et ne doit pas être activé comme modèle final.
- `bersa-ai/src/native-provider.ts` adapte correctement un runtime BERSA déjà chargé au contrat de fournisseur, avec génération et streaming natifs.
- `bersa-ai/src/browser-bersa-engine.ts` sait charger paresseusement une version active validée depuis les artefacts publics GitHub, sans jeton GitHub ni API d'inférence externe. Il exige cependant un budget mémoire explicite et des artefacts réels.
- L'arbre Git de la branche ne contient aucun fichier sous `bersa-ai/model/manifests/`, `bersa-ai/model/weights/` ou `bersa-ai/model/checkpoints/`. Aucun manifeste actif, poids entraînés ou tokenizer final n'est donc disponible à charger.
- La route Worker `/api/bersa-ai/chat` ne peut pas exécuter directement le moteur navigateur : elle attend un service binding privé ou un endpoint privé configuré. Ne pas relier un moteur navigateur à cette route serveur.

**Décision de sécurité et de qualité :** aucune bascule artificielle n'a été faite. Il serait incorrect de faire croire que le Chat utilise BERSA-LM alors qu'aucun poids entraîné n'existe. Il serait également incorrect de remplacer le moteur par Qwen, Gemini, Workers AI ou un autre modèle tiers, contrairement à l'objectif d'autonomie retenu.

**Critères obligatoires avant le raccordement final :**
1. Produire un tokenizer final et un jeu d'artefacts issus d'un entraînement BERSA réel.
2. Publier un manifeste actif validé et les fragments de poids correspondants dans le stockage retenu.
3. Définir un budget mémoire mesuré et compatible avec l'appareil cible ; ne pas déduire une mémoire libre fictive de `navigator.deviceMemory`.
4. Ajouter un test d'intégration qui charge cette version et vérifie une réponse générée par les poids réels.
5. Seulement ensuite, relier le fournisseur natif au parcours Chat existant et conserver un état explicite « modèle indisponible » tant que le chargement échoue.

**Limites de vérification :** audit statique GitHub uniquement. Les tests, le typage et le build n'ont pas été exécutés dans cet environnement ; aucun déploiement n'a été lancé.

### Phase 10 — durcissement de l'identité des documents du corpus (15 décembre 2026)

**Correction de code enregistrée :** `prepareTrainingCorpus` rejette désormais un identifiant déjà utilisé par un document accepté, même si le texte du second document est différent. Un identifiant n'est toutefois pas réservé par une entrée qui échoue auparavant aux contrôles de droits, de texte, de langue ou d'attribution ; une entrée corrigée peut donc réutiliser cet identifiant. La déduplication du contenu reste distincte de l'unicité des identifiants.

Fichiers modifiés :
- `bersa-ai/src/corpus-preparation.ts`
- `bersa-ai/src/corpus-preparation.test.ts`

Deux tests de régression ont été ajoutés : réutilisation d'un identifiant avec un contenu différent, et réutilisation après rejet de la première entrée.

**Contrôle statique :** les dossiers d'entraînement contiennent encore uniquement leurs README de consignes ; aucun corpus JSONL réel n'a été trouvé dans les dix dossiers. L'importateur JSONL et les portes d'admission existent déjà, mais ils ne remplacent pas la vérification humaine des licences et des autorisations.

**Limites :** les tests ajoutés n'ont pas été exécutés dans cet environnement. Aucun corpus n'a été importé, aucun tokenizer final n'a été appris et aucun entraînement n'a été lancé. La phase 10 est terminée au niveau du correctif et de la documentation, sous réserve d'exécution de la suite de tests.

### Phase 11 — renforcement des empreintes de contenu du corpus (15 décembre 2026)

**Correction de code enregistrée :** l'empreinte de contenu utilisée pour la déduplication et l'affectation déterministe des splits passe de 32 à 64 bits (deux voies de hachage 32 bits indépendantes). Cette empreinte réduit le risque de collisions accidentelles ; elle ne constitue ni une preuve cryptographique, ni une preuve de licence, ni une signature de provenance.

Fichiers modifiés :
- `bersa-ai/src/corpus-preparation.ts`
- `bersa-ai/src/corpus-preparation.test.ts`

Le test couvre la longueur de 16 caractères hexadécimaux, la stabilité après normalisation et la différence entre deux contenus distincts. Les autres consommateurs stockent l'empreinte comme chaîne opaque ; l'audit statique n'a révélé aucune dépendance à une longueur de huit caractères.

**Limites :** les tests n'ont pas été exécutés dans cet environnement. Aucun corpus réel n'a été importé, aucun tokenizer final n'a été appris et aucun entraînement n'a été lancé. Cette phase durcit le prétraitement ; elle ne constitue pas encore un modèle entraîné.

### Phase 12 — bornes strictes de l'importateur JSONL (15 décembre 2026)

**Correctif enregistré :** l'importateur des dossiers rejette désormais les identifiants dépassant 200 caractères par défaut (plafond configurable, maximum absolu 1 000), les caractères de contrôle dans les identifiants, les titres dépassant 300 caractères ou contenant des caractères de contrôle, ainsi que les codes de langue hors format normalisé (ex. `fr`, `en`, `sw`, `fr-CD`). Les contrôles de droits restent dans la porte d'admission du corpus ; un URL ou une déclaration JSON ne constitue pas à lui seul une preuve de licence.

Fichiers modifiés :
- `bersa-ai/model/dossier-jsonl.ts`
- `bersa-ai/model/dossier-jsonl.test.ts`

Tests de régression ajoutés pour les identifiants trop longs, les caractères de contrôle, les langues invalides et les limites de configuration. Le code a été relu sur la branche après enregistrement.

**Limites :** tests, typage et build non exécutés dans cet environnement. Aucun document réel importé et aucune licence vérifiée par ces changements. L'importateur conserve encore le contenu JSONL reçu en mémoire ; une importation de corpus massif devra être effectuée par lots bornés, pas par un fichier monolithique. Aucun entraînement n'a été lancé.

### Phase 13 — importation JSONL progressive (15 décembre 2026)

**Fonction ajoutée :** `importBersaDossierJsonlLines` accepte un `AsyncIterable<string>` de lignes JSONL et produit des lots bornés (500 lignes par défaut, maximum configurable de 10 000). Le contenu d'un lot est libéré par l'appelant après traitement ; l'importateur conserve uniquement le lot courant et un index compact des identifiants déjà vus. Les doublons d'identifiants sont détectés même lorsqu'ils apparaissent dans des lots différents. Les limites de taille de ligne, nombre total d'enregistrements et longueur d'identifiant sont appliquées pendant la lecture.

Fichiers modifiés :
- `bersa-ai/model/dossier-jsonl.ts`
- `bersa-ai/model/dossier-jsonl.test.ts`

Un test asynchrone vérifie les lots successifs et la détection d'un doublon entre lots. Cette API fournit le mécanisme de lecture progressive, mais elle ne lit pas elle-même un fichier R2 ou un fichier local : l'adaptateur doit lui fournir un flux de lignes. Elle ne persiste pas encore les lots et ne remplace pas l'admission juridique du corpus.

**Limites :** tests et build non exécutés. Aucun corpus réel importé, aucun stockage R2 configuré ou vérifié, aucun entraînement lancé. Le contrôle des doublons de contenu et la persistance doivent être exécutés par le pipeline de stockage existant après préparation et admission de chaque lot.

### Phase 14 — reprise sûre des écritures de lots (15 décembre 2026)

L'audit a confirmé que le pipeline `dossier-jsonl-ingestion.ts` raccordait déjà le flux JSONL, le contrôle des droits/provenances, la préparation, la déduplication persistante et l'écriture des lots. Il manquait toutefois une propriété essentielle à la reprise : après interruption, un payload orphelin pouvait bloquer définitivement le nouvel essai, et une réponse perdue après publication du manifeste provoquait un faux doublon.

**Correction :** `appendBersaPreparedCorpusBatch` compare désormais le payload existant octet par octet avec le lot demandé. Un payload orphelin identique peut être réutilisé pour terminer la publication ; un lot déjà publié et strictement identique retourne le manifeste courant sans le compter deux fois. Toute différence de contenu ou de métadonnées reste refusée. Deux tests couvrent ces scénarios.

Fichiers modifiés :
- `bersa-ai/model/corpus-batch-store.ts`
- `bersa-ai/model/corpus-batch-store.test.ts`

**Limites :** le stockage exige toujours un seul écrivain par préfixe de corpus. Cette reprise sécurise les répétitions du même lot, mais ne permet pas de reprendre aveuglément un flux source différent ni de résoudre une concurrence multi-écrivains. Les tests et le build n'ont pas été exécutés dans cet environnement. Aucun corpus réel n'a été importé.

### Phase 15 — durcissement de l'audit d'admission (15 décembre 2026)

L'audit du corpus stocké vérifie désormais que chaque lot du manifeste pointe exactement vers le chemin déterministe correspondant au préfixe, à l'identifiant du corpus, au dossier et au numéro du lot. Il rejette aussi les déclarations répétées d'un même lot, les titres contenant des caractères de contrôle et les codes de langue ne respectant pas le format attendu (ex. `fr`, `en`, `sw`, `fr-CD`). Un test de falsification du chemin de stockage vérifie que le contrôle échoue fermé.

Fichiers modifiés :
- `bersa-ai/model/stored-corpus-admission.ts`
- `bersa-ai/model/stored-corpus-admission.test.ts`

**Portée :** cet audit vérifie la cohérence et la traçabilité des données préparées ; il ne certifie ni la véracité scientifique des documents, ni la validité juridique réelle des licences, ni l'absence de contenus malveillants. Ces validations nécessitent une revue humaine et des preuves externes conservées avec les sources.

**Limites :** tests, typecheck et build non exécutés dans cet environnement. Aucun corpus réel importé et aucun entraînement lancé.

### Phase 16 — préparation asynchrone des jeux d'entraînement (15 décembre 2026)

Ajout de `prepareBersaAsyncDatasetStream` dans `bersa-ai/model/dataset.ts`. Cette API accepte une source asynchrone réouvrable, entraîne le tokenizer BPE uniquement sur les documents de la partition `train`, puis expose trois générateurs asynchrones indépendants : entraînement, validation et test. Les exemples sont produits document par document et fenêtre par fenêtre ; ils ne sont pas accumulés dans trois tableaux géants. Les limites de vocabulaire, de séquences, de statistiques BPE et les checkpoints de tokenizer peuvent être configurés.

Tests ajoutés dans `bersa-ai/model/dataset.test.ts` : isolement du vocabulaire (un symbole présent seulement en validation reste inconnu du tokenizer), séparation des trois partitions et refus d'un corpus sans document d'entraînement.

**Important :** l'API est désormais disponible, mais elle n'est pas encore branchée directement au lecteur du stockage durable et au lanceur d'entraînement dans un orchestrateur de bout en bout. La source asynchrone doit être réouvrable et retourner exactement le même snapshot à chaque passage. Les tests/typecheck/build n'ont pas été exécutés dans cet environnement ; aucun entraînement réel n'a été lancé.

### Phase 17 — lecteur durable avec contrôle d'admission (15 décembre 2026)

Ajout de `bersa-ai/model/stored-corpus-dataset.ts` :
- `openBersaAdmittedCorpusSource` exécute obligatoirement l'audit complet du corpus avant d'autoriser la lecture ;
- le lecteur charge un lot persistant à la fois et vérifie le chemin et le nombre d'enregistrements ;
- chaque nouveau passage vérifie que l'empreinte du manifeste est identique à celle admise, sinon il s'arrête ;
- `prepareBersaStoredCorpusDataset` relie ce lecteur à la préparation asynchrone du tokenizer et des trois partitions.

Un test vérifie qu'aucune préparation n'est permise sans manifeste de corpus admis.

**Limites restantes :** le lanceur d'entraînement existant consomme encore des sources synchrones ; le pont durable asynchrone n'est donc pas encore raccordé au calcul d'optimisation. La source doit être immuable pendant toute la session, et un changement de manifeste bloque les lectures suivantes. Les tests, le typage et le build n'ont pas été exécutés ici ; aucun corpus réel ni modèle entraîné n'est disponible.

### Phase 18 — raccordement au véritable lanceur natif asynchrone (15 décembre 2026)

Audit complémentaire : le dépôt possédait déjà `streaming-durable-training.ts` et `stored-corpus-training.ts`. Le premier effectue un échantillonnage réservoir borné par époque et sauvegarde poids + moments AdamW ; le second, ancien point d'entrée, matérialisait encore tous les textes en mémoire. La phase a donc réutilisé le lanceur asynchrone existant au lieu de maintenir un second entraîneur concurrent.

Modifications :
- `trainBersaStreamingFromStoredCorpus` ajouté dans `stored-corpus-training.ts` : admission obligatoire, lecture durable par lots, préparation tokenizer/partitions asynchrones, initialisation native, entraînement sur train uniquement, validation sur validation uniquement, puis évaluation finale du test uniquement.
- Les checkpoints de cette voie sont placés sous un sous-répertoire portant l'empreinte du manifeste admis ; un autre snapshot de corpus ne réutilise donc pas le même préfixe.
- `evaluateBersaAsyncExamples` est désormais exportée et libère systématiquement son `GradientTape` dans un `finally`, évitant l'accumulation du graphe pendant validation et test.
- Contrôle ajouté : arrêt avant initialisation du modèle si le corpus durable n'est pas admis.
- Un fichier de lanceur expérimental redondant créé pendant l'audit a été supprimé au profit du composant streaming déjà présent.

**Limites :** le lanceur utilise un réservoir borné par époque, donc il parcourt le flux d'entraînement pour sélectionner un sous-ensemble plafonné ; il ne garantit pas encore un passage d'optimisation sur chaque exemple du corpus à chaque époque. Le point d'entrée historique `trainBersaFromStoredCorpus` reste disponible et conserve son comportement matérialisant les textes. Le nouveau point d'entrée streaming est distinct et doit être appelé explicitement. Aucun corpus réel n'a été admis ni entraîné. Les tests/typecheck/build ne sont pas déclarés réussis avant la fin de la CI.

Complément de la phase 18 : ajout de `resumeBersaStreamingFromStoredCorpus`. La reprise réexécute d'abord l'admission et la préparation sur le snapshot courant, puis utilise le préfixe de checkpoint lié à l'empreinte du manifeste. Le lanceur de reprise vérifie ensuite le journal et le checkpoint avant de continuer. Un test confirme qu'une reprise est refusée si le corpus ne passe pas l'admission. La voie de reprise réévalue également le jeu test après restauration.

### Phase 19 — audit du raccordement au chat et conditions de mise en service (15 décembre 2026)

Vérifications effectuées après validation de la CI de la phase 18 :
- Le chat public appelle `/api/bersa-ai/chat` et accepte uniquement le service de calcul privé `BERSA_NATIVE_COMPUTE` ou l'ancien endpoint privé explicitement configuré. Aucun basculement silencieux vers Gemini, Workers AI ou un fournisseur tiers n'est permis.
- Le contrat Service Binding et le handler natif existent déjà : `service-binding-provider.ts`, `native-compute-handler.ts`, `native-compute-service.ts` et `r2-native-compute-service.ts`.
- Le Worker principal `wrangler.jsonc` ne déclare actuellement aucun binding `BERSA_NATIVE_COMPUTE`, aucun bucket R2 dédié aux artefacts du modèle, ni service de calcul séparé.
- Le chargeur actif exige un pointeur de version, un manifeste et des shards validés, un tokenizer correspondant, un rapport de validation indépendant et un budget mémoire hôte mesuré.
- Aucun artefact de modèle entraîné/validé et aucune version active BERSA-LM ne sont présents dans le dépôt. L'étape 18 fournit le chemin d'entraînement et de reprise, pas les poids entraînés.

**Décision technique :** ne pas brancher artificiellement le moteur dans le Worker applicatif. Un Worker Cloudflare ordinaire n'est pas un hôte GPU et ne peut pas être considéré comme une mémoire d'entraînement de plusieurs Gio. La configuration du Service Binding ne sera ajoutée qu'après choix et disponibilité d'un hôte de calcul privé disposant d'une mémoire mesurée suffisante, du stockage d'artefacts et d'un modèle candidat ayant passé les tests de validation. Cette séparation évite un binding fictif qui ferait seulement retourner 503 ou chargerait un modèle impossible à tenir en mémoire.

**État du chat :** le refus 503 en l'absence de moteur privé est volontaire et sûr ; il ne simule pas une réponse IA. Le chat n'est pas encore opérationnel avec BERSA-LM.

**Validation phase 18 :** commit `34959834719a57d4a80e946d89eaeb548a4365d3`, CI complète `49631128107` — TypeScript, tests automatiques, tests chat, tests modèle/entraînement et build réussis. Migration privée des mémoires ignorée car elle exige une autorisation explicite. Aucun déploiement de production.

### Phase 20 — contrôle préalable des ressources du serveur privé (15 décembre 2026)

Ajout de `model/compute-host-preflight.ts`, exporté depuis l'API publique du modèle :
- reçoit les mesures réelles du processus hôte : mémoire disponible, espace disque libre et cœurs CPU logiques ;
- reçoit les exigences de stockage prévues et les métadonnées de taille maximale du shard et du tokenizer ;
- calcule séparément la mémoire conservatrice de l'entraînement (poids, gradients, moments AdamW, activations, attention et logits) et celle du chargement d'inférence ;
- retourne deux décisions indépendantes `canTrain` et `canLoadModel`, ainsi que les blocages explicites ;
- refuse les mesures manquantes, négatives, non entières ou incohérentes ; ne devine ni RAM, ni espace disque, ni performances ;
- ne requiert pas obligatoirement de GPU : un hôte CPU peut être éligible en mémoire, mais son débit doit être mesuré séparément.

Tests ajoutés : hôte suffisamment dimensionné, blocage du profil 110M avec 1 Gio et disque insuffisant, rejet des mesures invalides, absence de promesse de performance basée sur le nombre de cœurs.

**Portée et limites :** ce préflight est une fonction d'évaluation de mesures fournies par l'opérateur. Il ne détecte pas lui-même le matériel, ne réserve aucune ressource, ne crée pas de serveur et ne prouve pas qu'un entraînement est rapide. Aucun serveur de calcul n'a encore été fourni ; aucun modèle n'a été entraîné ou activé. La configuration Cloudflare et le chat public restent inchangés.



## Reprise vérifiée — étape 2, contrôle CI du correctif de sérialisation (15 décembre 2026)

Le commit `3643f78e7a8712ba0ec85f4d4e0a4cff6abf8828` a maintenant un résultat GitHub Actions consultable sur la branche `icon-512.png` :

- Workflow `CI — TypeScript, tests et build`, run `49638192247` : terminé avec succès.
- Job `verify` : TypeScript, tests automatisés, tests du cœur conversationnel, tests du modèle et de l'entraînement BERSA, build de production et contrôle de la liaison Workers AI : réussis.
- Étape de migration privée des mémoires : ignorée, conformément à l'exigence d'autorisation explicite.
- Workflow `Surveillance BERSA AI en production`, run `49638191991` : terminé avec succès. Ce workflow de surveillance ne constitue ni un déploiement ni une preuve d'inférence par BERSA-LM.

Le correctif du test de sérialisation est donc **validé par la CI**. Cette validation ne doit pas être étendue à la disponibilité du modèle.

### Contrôle matériel des artefacts sur la branche

L'inspection du contenu de `bersa-ai/model/` confirme que les sources et tests d'export sont présents, notamment `candidate-export.ts` et `candidate-export.integration.test.ts`. En revanche, les chemins de publication attendus `bersa-ai/model/manifests/`, `bersa-ai/model/weights/` et `bersa-ai/model/checkpoints/` sont absents. Aucun pointeur de version active n'a été trouvé.

Le test d'intégration existant entraîne une architecture jouet synthétique. Il prouve le raccordement logiciel entraînement → checkpoint/tokenizer → export INT8 → vérification des shards ; il ne produit pas les poids BERSA-LM-110M.

### État précis de l'étape 2 après ce contrôle

- [x] CI du correctif de sérialisation : réussie.
- [x] Tests et build du dépôt sur ce commit : réussis.
- [x] Lecteur GitHub public en lecture seule et chargeur navigateur paresseux : présents dans le code.
- [x] Exporteur candidat et test d'intégration sur modèle jouet : présents.
- [ ] Artefacts réels BERSA-LM-110M : absents.
- [ ] Tokenizer final correspondant au corpus de production : absent.
- [ ] Rapport d'évaluation indépendant du modèle 110M : absent.
- [ ] Version active publiée et test de chargement navigateur réel : impossibles tant que les artefacts validés n'existent pas.
- [ ] Raccordement du chat principal au runtime natif : non effectué.

**Décision :** ne pas créer de faux manifeste, de poids aléatoires, de pointeur actif ou de rapport de validation. Le prochain travail logiciel utile est de préparer la publication reproductible du vrai candidat issu d'un corpus autorisé et d'un entraînement réel ; l'exécution de cet entraînement nécessite des ressources de calcul effectives et ne peut pas être remplacée par un commit documentaire.


## Audit complet du chat et de BERSA-LM — 15 décembre 2026

Le rapport détaillé `bersa-ai/audits/AUDIT_COMPLET_CHAT_BERSA_LM_2026-12-15.md` a été ajouté sur la branche `icon-512.png` (commit `bcb78cafa02b38a11da79e274bb49bf38714a8e2`).

**Conclusion : le chat principal n'utilise pas encore BERSA-LM.** La page appelle `streamHostedBersaResponse` puis `/api/bersa-ai/chat`. Le serveur utilise uniquement le Service Binding privé `BERSA_NATIVE_COMPUTE` ou la configuration privée `BERSA_AI_BASE_URL` + `BERSA_AI_MODEL`. Sans moteur configuré, il renvoie 503. Le chargeur `createBersaBrowserEngine` existe mais n'est pas appelé par le parcours d'envoi du chat.

**Déjà construits :** interface et historique, SSE/annulation/continuation, mémoire et documents locaux, recherche documentaire multi-sources, architecture BERSA-LM-110M, tokenizer BPE, pipeline logiciel d'entraînement/checkpoints, quantification INT8, registre/chargeur d'artefacts, runtime natif et contrats de calcul.

**Toujours absents ou non démontrés :** corpus réel autorisé, tokenizer final, poids issus d'un entraînement 110M, rapport d'évaluation indépendant, version active, service de calcul prêt, connexion du runtime au chat, test de bout en bout avec de vrais poids et essais Android/ordinateur.

La CI TypeScript/tests/build a réussi sur les commits `3643f78` (run `49638192247`), `1925f273` (run `49638916214`) et `bf00b617` (run `49638936964`). Ces résultats valident les contrôles automatisés du dépôt, pas un modèle entraîné ni une inférence réelle en production.

**Décision préalable obligatoire :** les documents actuels indiquent GitHub + navigateur comme architecture cible, ce qui implique le téléchargement/cache des poids sur l'appareil. Cette option contredit la contrainte antérieure de ne pas télécharger de modèle sur le téléphone. L'inférence distante sans téléchargement exige, elle, un hôte de calcul réel. GitHub et Supabase Storage ne remplacent pas le calcul. Il faut arrêter une seule architecture compatible avant de connecter le runtime.

Aucun code fonctionnel ni paramètre de production n'a été modifié par cet audit ; seul le rapport d'audit et le présent programme ont été documentés. Aucun déploiement n'a été effectué.


## Clôture de la phase de conception d'architecture — 15 décembre 2026

La phase de conception de l'étape 1 est clôturée par une décision « no-go » documentée : aucune offre gratuite examinée ne garantit aujourd'hui une exécution permanente de BERSA-LM conforme à toutes les exigences. Cloudflare Workers Free (128 MB, 10 ms CPU), Supabase Edge Functions Free (256 MB, 2 s CPU) et les options gratuites Hugging Face (ZeroGPU sous quotas/conditions ; CPU Spaces de calcul soumis à abonnement) ne constituent pas une cible de production garantie.

- Décision détaillée : `bersa-ai/audits/DECISION_ARCHITECTURE_EXIGENCES_INITIALES_2026-12-15.md`.
- Commit de clôture de conception : `43c2bdd6ab91fc2c87599d6af1a3110e7e3dd2d9`.
- CI du commit de décision précédent `797848224a6d0d3ab58303cda50ea21e6da7ba9c` : TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement et build réussis ; migration privée ignorée conformément à l'autorisation explicite requise.
- La clôture concerne la **décision d'architecture**, pas la mise en service : l'inférence réelle reste bloquée faute de capacité de calcul conforme. Aucun changement applicatif ni déploiement n'a été effectué.

Le travail préparatoire sur le corpus peut être planifié séparément, mais ne doit pas être présenté comme entraînement ou activation du modèle. Les étapes de génération réelle restent conditionnées à l'obtention d'un calcul conforme aux exigences initiales.


## Audit de gouvernance du corpus — 15 décembre 2026

L'audit du code de découverte, vérification des droits, extraction, revue humaine et préparation du corpus est consigné dans `bersa-ai/audits/AUDIT_GOUVERNANCE_CORPUS_ET_DROITS_2026-12-15.md` (commit `3ad0534267ca2a68de7898dcebb12432fcd01335`).

**Résultat : audit du code terminé, admission de données réelles non autorisée.** Le dépôt possède un parcours de candidats non éligibles, de vérification indicative, d'extraction, de revue humaine et de préparation avec attribution. Aucun corpus de production réel n'a été identifié ; les tests synthétiques ne constituent pas des données d'entraînement.

**Corrections bloquantes avant toute admission réelle :**
- Propager la preuve de revue structurée (réviseur, date, fondement, URL et description de la preuve, juridiction) de la fiche approuvée jusqu'aux enregistrements du corpus préparé ; elle est actuellement perdue lors de la conversion vers `CorpusInputRecord`.
- Renforcer la protection SSRF au niveau réseau : le contrôle actuel du nom d'hôte et des redirections ne démontre pas une protection contre les résolutions DNS privées / DNS rebinding.
- Confirmer le stockage privé, les contrôles d'accès et la séparation des rôles pour les documents de revue.
- Vérifier individuellement les droits couvrant le texte complet, les figures, les annexes, les conditions de l'éditeur et les usages prévus.

Aucune source n'a été déclarée juridiquement autorisée ; aucun corpus, tokenizer final ou poids réels n'a été créé. L'étape de génération demeure bloquée par l'absence d'un calcul conforme aux exigences initiales.

## Mise à jour vérifiée — 16 décembre 2026, raccordement du pipeline privé

- **Ingestion JSONL vers stockage privé : raccordement serveur ajouté** dans `filesystem-dossier-jsonl-ingestion.server.ts`. Le stockage est résolu depuis `BERSA_MODEL_ARTIFACTS_DIR` et les preuves de droits proviennent du registre serveur PostgreSQL ; le navigateur ne peut pas fournir son propre fournisseur de droits.
- **Entraînement continu depuis le même stockage : raccordement serveur ajouté** dans `filesystem-stored-corpus-training.server.ts`. Les fonctions exposées côté serveur couvrent l'entraînement et la reprise sur checkpoint ; elles réutilisent l'admission du corpus, la revalidation des droits, les partitions train/validation/test et les contrôles d'intégrité existants.
- **Validation CI réussie** sur le commit `57b9dd1b4d63d7e38b898999feaeefb73ab83e78`, workflow CI `49751779753` et surveillance `49751779716`. Une première erreur TypeScript sur l'accès strict à une variable d'environnement a été corrigée avant ce commit validé.
- **Limite importante :** la CI démontre que le code compile et que la suite automatisée passe ; elle ne prouve ni qu'un corpus de production existe, ni qu'un entraînement réel a été exécuté.
- **Prérequis de lancement toujours absents :** chemin de stockage configuré sur un hôte privé BERSA, paramètres de stockage du corpus, registre PostgreSQL opérationnel sur cet hôte, corpus réellement autorisé et approuvé, tokenizer final compatible, configuration d'entraînement mesurée et ressources de calcul suffisantes.
- **Décision :** ne pas lancer d'entraînement de production tant que ces prérequis ne sont pas vérifiés. La prochaine validation technique doit être un prévol reproductible sur hôte, puis un entraînement pilote sur corpus approuvé ; pas une nouvelle couche d'architecture.



## Mise à jour — 16 décembre 2026, sélection adaptative de capacité

- Ajout de profils candidats BERSA-MICRO, BERSA-NANO, BERSA-SMALL, BERSA-BASE, BERSA-PLUS et BERSA-LM-110M dans `model/capacity-planner.ts`.
- Le sélecteur compare les besoins estimés de chaque profil aux mesures réelles de mémoire et de disque. Il ne retient désormais un profil que si les contrôles d'entraînement **et** de chargement/inférence passent ; sinon, il bloque.
- Raccordement dans `filesystem-stored-corpus-training.server.ts` via `trainBersaAdaptivelyFromPrivateFilesystemCorpus`. La configuration retenue est utilisée par le pipeline streaming existant, avec admission du corpus et revalidation des droits conservées.
- Tests dédiés couvrent la sélection d'un profil, le refus si aucune capacité ne convient et l'absence de fausse déclaration de performance.
- CI et surveillance réussies sur le commit de raccordement `525b2fd46c7b8af269a5ba7c2b991f9ab7051a2d` (workflow CI `49763626321`, surveillance `49763626565`). Un contrôle supplémentaire impose aussi la capacité de chargement/inférence avant sélection.
- **Portée réelle :** ces profils sont des architectures candidates initialisées de zéro, pas des modèles préentraînés. La taille en paramètres ne garantit pas une qualité conversationnelle ; les performances CPU/GPU restent à mesurer.
- **Toujours bloqué pour l'entraînement réel :** aucune machine privée mesurée, aucun tokenizer final et aucun corpus de production approuvé ne sont disponibles dans le dépôt. Aucun poids n'a été entraîné. Les nombres de ressources fournis par un appelant doivent provenir du prévol réel de l'hôte, jamais d'une valeur fictive.


## Mise à jour — 16 décembre 2026, prévol privé mesuré et sortie tokenizer

- Ajout de `private-host-capacity-measurement.server.ts` : lecture en lecture seule de la mémoire libre de l'hôte, des limites/consommations cgroup v1/v2, de l'espace disque réel du volume d'artefacts et du parallélisme CPU disponible. Le contrôle refuse un chemin d'artefacts absent, symbolique, non répertoire ou non accessible en lecture/écriture ; il ne crée pas de dossier.
- Ajout de `trainBersaAdaptivelyOnMeasuredPrivateHost` : mesure du serveur immédiatement avant la sélection du profil et le lancement du pipeline. Les mesures ne viennent plus du navigateur ni de chiffres libres saisis par un utilisateur.
- Le prévol mémoire inclut maintenant le modèle, la borne maximale du tokenizer et la réserve d'exécution. Le pipeline vérifie la taille réelle du tokenizer sérialisé avant d'allouer les poids, puis renvoie ses octets exacts pour permettre l'export ultérieur du candidat.
- La borne tokenizer est explicitement une **borne supérieure conservatrice**, pas une taille prétendument connue avant construction. Si le tokenizer réel dépasse cette borne, l'entraînement est bloqué avant l'initialisation des poids.
- Tests ajoutés pour le calcul mémoire cgroup, le rejet de mesures invalides, le dépassement de capacité et l'inclusion du tokenizer/réserve dans le budget.
- CI complète précédemment réussie sur le commit `80708880d8f6bb50405ee4f4d1b65fa282cdccee`. Les modifications ultérieures de sortie tokenizer et de mesure mémoire sont en cours de validation séparée ; ne pas les présenter comme déjà validées tant que leur CI propre n'a pas terminé.
- **Aucun serveur privé n'est connecté à ce dépôt et aucun entraînement réel n'a été lancé.** Le code sait maintenant mesurer un hôte lorsqu'il existera, mais il ne crée pas de capacité de calcul. Il reste à fournir l'hôte BERSA, le stockage et le registre PostgreSQL, un corpus dont les droits sont approuvés, puis à exécuter un pilote et à mesurer le débit/qualité avant activation.


## Mise à jour — 16 décembre 2026, entraînement vers candidat immuable

- Le prévol privé est maintenant exécuté avant toute lecture/écriture du stockage candidat ; le répertoire `BERSA_MODEL_ARTIFACTS_DIR` doit déjà exister et être accessible. Les identifiants, préfixes, versions parentes et tailles de fragments sont validés avant de consommer du calcul.
- Après l'apprentissage du tokenizer et avant l'allocation des poids, le processus re-mesure la mémoire hôte/cgroup. Le budget restant pour le modèle est diminué de la réserve d'exécution ; si le budget est insuffisant, l'initialisation est refusée.
- Ajout de `trainAndRegisterBersaCandidateOnMeasuredPrivateHost` : prévol, sélection adaptative, entraînement streaming avec contrôles de droits, sérialisation du checkpoint et du tokenizer, publication des fragments/manifestes immuables, puis enregistrement PostgreSQL d'une version **candidate**.
- La fonction ne valide ni ne promeut la version. L'activation reste impossible sans rapport de validation indépendant avec métriques de validation, couverture des langues et dossiers. Elle est serveur uniquement et ne doit pas être exposée comme route publique.
- CI complète et surveillance réussies sur le commit `0a20772d98540b6e8cdaf710045466ce928fdd4b` (CI run `49766049584`, surveillance run `49766049637`). Les tests et le build réussissent ; la migration privée des mémoires a été ignorée.
- **Limite d'exploitation persistante :** aucun hôte privé, aucun stockage de production configuré, aucun corpus réel approuvé et aucun poids issus d'un entraînement réel ne sont fournis par ces commits. Le chemin candidat est implémenté, mais il n'a pas été exécuté contre la base PostgreSQL ni sur des données réelles. Ne pas activer un modèle de test ou une version non évaluée.


## Mise à jour — 16 décembre 2026, rapport de candidat et hôte d'inférence privé

- Le pipeline de publication génère maintenant `training-report.json` à partir des métriques réelles de fin d'entraînement : validation agrégée par langue et dossier, évaluation finale sur le split de test, nombre de paramètres, vocabulaire et empreinte du corpus. Aucun texte brut du corpus n'est recopié dans ce rapport.
- Le rapport est épinglé dans l'enregistrement de version par SHA-256. Une modification ou suppression du rapport après inscription bloque la promotion. Il indique explicitement `requires-independent-review` : aucune réussite de qualité n'est inventée et aucune version n'est activée automatiquement.
- Tests ajoutés pour le rapport agrégé, l'absence d'exemples de test, les couvertures manquantes et la détection de rapport altéré. La CI du commit `06d4d17b4cf9b11ca555af5a5c5698ce69133e65` a réussi : TypeScript, tests automatisés, cœur conversationnel, modèle/entraînement/BERSA Image, build et contrôle d'indépendance.
- Ajout de `createBersaLMPrivateHostService` : composition du moteur natif Node/Bun avec stockage filesystem, registre PostgreSQL autoritaire, mesure de mémoire réelle et secret interne. Le secret `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` doit faire au moins 32 caractères ; le stockage `BERSA_MODEL_ARTIFACTS_DIR` doit être un chemin absolu. La fonction construit le handler mais n'ouvre aucun port et ne déploie rien.
- Ajout d'un lecteur de configuration serveur et de tests dédiés. Le commit `ca08bc074a7bcd1892b600495966cd0f2f382818` a passé TypeScript, tests automatisés, tests BERSA et build. Les tests ajoutés dans les commits ultérieurs de configuration doivent encore être repris par une CI déclenchée sur le dernier SHA.
- **Toujours non opérationnel en conditions réelles :** aucun hôte privé, secret, registre de production, corpus approuvé ni modèle entraîné/activé n'a été fourni ou lancé. Le serveur privé ne doit pas être exposé publiquement ; un listener local/privé et son intégration au gateway applicatif restent à installer sur l'infrastructure BERSA.

## Mise à jour — 20 décembre 2026, fidélité documentaire et diagnostics durables du corpus

- Le passage de la quarantaine au JSONL d'entraînement conserve le texte extrait exact (y compris accents, ponctuation et retours à la ligne), son nombre réel de caractères et les métadonnées de provenance disponibles : titre, langue, auteurs, DOI, résumé, fournisseur, URL demandée/finale, nom de fichier, format, nombre de pages, méthode OCR/extraction, SHA-256, taille originale et identifiants du document/candidat.
- Le lecteur JSONL conserve les métadonnées structurées et le corpus préparé les transporte jusqu'aux lots durables. Les tests vérifient l'égalité exacte du texte et la conservation des métadonnées après relecture du lot.
- Les en-têtes et pieds de page répétés ne sont plus, à eux seuls, considérés comme corruption. Les caractères de remplacement, octets nuls et contrôles anormaux restent signalés ; le texte original n'est pas silencieusement réécrit pour contourner ces contrôles.
- Une tentative rejetée sans aucun document admis n'écrit plus de lot vide `[]`. Ses motifs techniques sont enregistrés dans le manifeste mutable, sans modifier les compteurs de lots réellement admis. Le prévol peut maintenant restituer ces diagnostics après fermeture de l'application.
- La CI manuelle sur le commit `9b98d141b012b3d5df504123cdafb871735d5814` a validé TypeScript, tests automatisés, tests du cœur conversationnel, tests des modèles/entraînement/BERSA Image, build et indépendance des moteurs. Le déploiement Cloudflare n'a pas été exécuté par cette CI manuelle (le job est réservé aux événements push).
- **État réel au moment de cette mise à jour :** les documents déjà présents en quarantaine ont un texte extrait et un original conservé, mais le corpus de production audité ne compte encore aucun enregistrement admis. Il faut une nouvelle intégration depuis l'interface pour écrire les diagnostics de ces documents et vérifier leur admission. Aucun entraînement réel ni modèle actif n'est attesté par cette mise à jour.

## Contrôle du 20 décembre 2026 — intégrité des textes et pilote MICRO

- Le décodage documentaire partagé reconnaît les BOM UTF-8/UTF-16, les encodages déclarés dans les en-têtes HTTP, les déclarations XML/HTML et les textes Windows-1252 historiques. Le repli sur Windows-1252 n'est utilisé qu'après échec d'un décodage UTF-8 strict; les octets originaux restent conservés.
- La quarantaine et le pipeline de recherche traitent les textes Unicode sans conversion ASCII destructive. Les formats textuels pris en charge comprennent TXT, HTML, XML, JSON, CSV, TSV et Markdown; PDF, DOCX et images PNG/JPEG suivent leurs extracteurs dédiés.
- Le pipeline de recherche accepte également DOCX et conserve le Content-Type original, y compris le paramètre charset. Le texte est ensuite sérialisé en UTF-8 pour les lots durables.
- Les contrôles automatisés couvrent les accents, les écritures non latines, UTF-8, UTF-16LE/BE, Windows-1252, XML, CSV, TSV, Markdown et JSON.
- Le fingerprint du manifeste de corpus est un identifiant de génération BERSA de 16 caractères hexadécimaux; il ne doit pas être validé comme un SHA-256 de 64 caractères. Les SHA-256 des payloads de lots restent vérifiés séparément.
- Audit Supabase du corpus `bersa-general-20261216`: 4 enregistrements admis, 3 rejetés, 1 294 exemples d'entraînement, 1 388 de validation et 1 502 de test générés. Les 4 documents admis sont présents dans les trois partitions. Les rejets historiques n'ont pas encore de motifs détaillés dans le manifeste.
- Le pilote MICRO reste une version candidate non activée. Une évaluation indépendante et un moteur d'inférence privé permanent restent nécessaires avant toute activation.
