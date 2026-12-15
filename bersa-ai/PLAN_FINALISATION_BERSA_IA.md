# Programme de finalisation de BERSA IA

**Branche de travail :** `icon-512.png`  
**Objectif prioritaire :** obtenir un Chat BERSA qui répond de manière vérifiable, puis activer BERSA-LM natif après entraînement et validation.  
**Principe :** conserver l'application existante, ne pas remplacer l'architecture générale, ne pas activer un modèle non entraîné et ne pas utiliser Gemini, Supabase AI, Workers AI, OpenAI, Qwen ou un autre modèle tiers comme moteur final du Chat.

## Règles de pilotage

- Une phase à la fois ; aucune phase dépendante ne commence avant validation de ses prérequis.
- Une phase n'est « terminée » qu'après code relu, tests exécutés et critères d'acceptation satisfaits.
- Aucun déploiement ou changement de production sans autorisation explicite.
- Ne jamais exposer les secrets dans Git ou le navigateur.
- Les documents d'entraînement doivent avoir une provenance et un droit d'utilisation pour l'entraînement vérifiés.
- Le plafond mémoire de 1 Gio est une contrainte de conception à mesurer, pas une garantie que le modèle 110M peut y être entraîné.
- Ne jamais présenter l'architecture, des poids initialisés aléatoirement ou un test fictif comme un modèle entraîné.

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

## Programme et estimations

Les durées sont des estimations de travail, non des dates garanties. Elles supposent un développeur disponible, des accès fonctionnels et une validation rapide. Les phases de constitution du corpus et d'entraînement dépendent fortement des ressources et des droits.

| Phase | Travail | Estimation | Critère de sortie |
|---|---|---:|---|
| 0 | Audit figé, inventaire des chemins Chat/API, configuration et tests existants | 0,5–1 jour | Carte exacte du trajet message → moteur → réponse |
| 1 | Rendre le trajet Chat/API robuste : requête, streaming, erreurs compréhensibles, annulation, reprise et historique | 1–3 jours | Tests du contrat API et du flux réussis ; aucun faux succès |
| 2 | Préparer le Chat natif sans bascule prématurée : sélection explicite du fournisseur, état « moteur indisponible », diagnostics sûrs | 1–2 jours | Le Chat ne prétend jamais répondre si aucun moteur valide n'est chargé |
| 3 | Vérifier et corriger la suite de tests, TypeScript, lint et build ; corriger les régressions | 1–3 jours | Commandes du projet exécutées et résultats consignés |
| 4 | Installer l'infrastructure de calcul privée BERSA, sécuriser l'accès, configurer R2 et le Service Binding | 2–5 jours après disponibilité du matériel | Hôte privé mesuré, bucket et liaison vérifiés, endpoint health privé |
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
