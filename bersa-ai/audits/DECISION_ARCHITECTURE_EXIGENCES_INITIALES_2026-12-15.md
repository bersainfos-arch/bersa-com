# Décision d'architecture — exigences initiales BERSA-LM

Date : 15 décembre 2026  
Branche : `icon-512.png`  
Dépôt : `bersainfos-arch/bersa-com`

## 1. Exigences non négociables

Cette décision conserve les exigences exprimées pour BERSA :

1. Aucun abonnement payant ou service commercial ne doit être obligatoire.
2. Aucun serveur physique ou GPU dédié ne doit être exigé de l'équipe BERSA.
3. Aucun téléchargement de poids du modèle sur le téléphone de l'utilisateur.
4. Aucun modèle tiers (Gemini, ChatGPT, Claude, Qwen, Workers AI ou équivalent) ne doit rédiger les réponses du Chat.
5. Les recherches Web et les documents servent de matériaux à vérifier et synthétiser ; les noms de sites et les liens ne remplacent pas la réponse.
6. L'application existante, ses comptes, son historique, ses données et ses fonctions doivent être conservés.
7. Aucun faux modèle, poids aléatoires, manifeste fictif ou réponse simulée ne peut être présenté comme BERSA-LM.

## 2. Constat technique

Le Chat actuel transmet la génération à `/api/bersa-ai/chat`. Cette route exige un moteur privé configuré. Aucun moteur privé opérationnel n'a été confirmé dans l'environnement de production.

Les composants de stockage (GitHub et Supabase Storage) peuvent conserver du code et des artefacts, mais ne réalisent pas l'inférence à eux seuls. Le Worker applicatif n'est pas, par défaut, une machine d'entraînement ou un serveur d'inférence capable de charger et d'exécuter le modèle 110M dans les limites garanties de son environnement.

Le chargeur navigateur existant suppose que les artefacts sont accessibles à l'appareil et chargés dans son environnement. Cette voie contredit l'exigence de ne pas télécharger le modèle sur le téléphone.

## 3. Conclusion de faisabilité

Avec toutes les exigences ci-dessus maintenues simultanément, aucune voie d'exécution de génération BERSA-LM n'est actuellement démontrée.

Il n'est donc pas techniquement honnête de déclarer l'étape « architecture d'exécution » terminée, ni de brancher un faux fournisseur pour masquer l'absence de moteur.

Cette conclusion ne remet pas en cause l'objectif d'indépendance de BERSA. Elle distingue :
- l'indépendance du code et de la propriété du modèle ;
- l'indépendance de la génération (aucun modèle tiers) ;
- l'emplacement physique ou cloud où le calcul doit effectivement être exécuté.

Les deux premières peuvent être respectées par le projet. La troisième nécessite une capacité de calcul réelle, même si elle est gratuite, temporaire ou serverless.

## 4. Décision d'ingénierie applicable dès maintenant

Tant qu'une capacité de calcul compatible avec les exigences n'est pas disponible :

- conserver le comportement fail-closed du Chat : ne pas prétendre avoir généré une réponse lorsque BERSA-LM n'est pas chargé ;
- ne pas connecter le prototype WebLLM/Qwen au Chat principal ;
- ne pas ajouter de dépendance payante, de clé d'API d'un modèle tiers, de binding fictif ou de configuration non vérifiée ;
- préserver l'orchestration de recherche, les documents, les sources séparées et les données utilisateur ;
- poursuivre uniquement les travaux qui peuvent être réalisés et vérifiés sans moteur de génération : audit du corpus, droits et provenance, qualité des documents, préparation reproductible des jeux de données, tests de sécurité et correction des contradictions documentaires ;
- marquer explicitement comme bloquées les opérations qui exigent une exécution réelle : entraînement du 110M, évaluation générative, publication d'un modèle actif et test de réponse du Chat.

## 5. Critères pour rouvrir l'étape d'architecture

L'étape ne pourra être validée que lorsqu'une solution démontrable satisfera simultanément les critères suivants :

- aucun poids de modèle à télécharger sur le téléphone ;
- aucune API de génération de texte tierce ;
- aucun coût obligatoire non accepté ;
- capacité CPU/RAM/durée suffisante mesurée pour l'inférence réelle ;
- stockage des poids sécurisé et versionné ;
- endpoint interne non public ou mécanisme d'exécution équivalent sécurisé ;
- test de bout en bout avec de vrais poids BERSA-LM et réponse produite par ce modèle ;
- compatibilité avec l'application BERSA existante et séparation des données par utilisateur.

Un hébergement gratuit/serverless ne sera retenu qu'après vérification de ses limites réelles et test avec le modèle ; le mot « serverless » ne constitue pas une preuve de capacité.

## 6. État de l'étape

**Étape 1 — architecture d'exécution : NON TERMINÉE / BLOQUÉE PAR UNE CONTRAINTE DE CALCUL.**

Le périmètre et les critères de validation sont maintenant explicites. Aucun changement de code applicatif ou de production n'a été effectué par cette décision. Les phases dépendantes (entraînement, publication et raccordement du modèle) ne sont pas déclarées commencées ni terminées.

## 7. Prochaine sous-étape autorisée

La suite sans changement des exigences est l'audit des sources et du corpus : identifier des contenus réellement réutilisables pour l'entraînement, enregistrer leur provenance et leurs conditions de licence, puis préparer un inventaire sans importer ni entraîner de données non autorisées. Cet audit peut avancer sans serveur de calcul ; il ne doit pas être confondu avec l'entraînement du modèle.


## 8. Vérification des offres gratuites — 15 décembre 2026

Les documentations officielles consultées confirment les limites suivantes :

- **Cloudflare Workers Free** : 128 MB de mémoire par Worker et 10 ms de CPU par requête. Cette enveloppe ne permet pas de considérer le Worker applicatif comme un hôte direct garanti pour charger et exécuter le moteur BERSA-LM. Référence : https://developers.cloudflare.com/workers/platform/limits/
- **Supabase Edge Functions Free** : 256 MB de mémoire et 2 secondes de temps CPU. La limite CPU est incompatible avec une génération autorégressive effectuée entièrement dans la fonction. Référence : https://supabase.com/docs/guides/functions/limits
- **Hugging Face Spaces** : les Spaces statiques sont gratuits, mais les Spaces Gradio/Docker exécutant du calcul nécessitent normalement un abonnement ; l'exception ZeroGPU pour certains comptes personnels gratuits est limitée à deux Spaces, à Gradio/PyTorch et à un quota quotidien de GPU. Les Spaces gratuits peuvent aussi s'endormir après une période d'inactivité. Ce n'est pas un service garanti de production permanent. Références : https://huggingface.co/docs/hub/spaces-overview et https://huggingface.co/docs/hub/spaces-zerogpu

Les quotas et conditions peuvent évoluer ; ils devront être revalidés avant toute nouvelle décision d'hébergement.

## 9. Clôture de la décision d'architecture (conception)

**Décision de conception : validée.** Avec les exigences maintenues et les offres gratuites vérifiées, aucune cible de calcul permanente et garantie n'est actuellement disponible. En conséquence, BERSA ne doit pas ajouter un hôte fictif ni basculer vers un modèle tiers.

**Statut précis :**
- [x] Exigences de départ recensées et rendues non négociables.
- [x] Chemin actuel du Chat et dépendance au moteur privé confirmés par l'audit du dépôt.
- [x] Limites officielles des options gratuites étudiées.
- [x] Décision « aucune inférence en production tant qu'un calcul conforme n'est pas disponible » enregistrée.
- [x] CI du commit de décision `797848224a6d0d3ab58303cda50ea21e6da7ba9c` : TypeScript, tests automatisés, tests conversationnels, tests du modèle/entraînement et build réussis ; migration privée ignorée selon la règle d'autorisation.
- [ ] Disponibilité réelle d'un calcul conforme : non acquise.
- [ ] Inférence réelle BERSA-LM en production : non acquise.

La **phase de conception de l'étape 1 est clôturée** avec une décision « no-go » documentée. Cela ne signifie pas que le moteur est opérationnel : la mise en œuvre de l'inférence reste bloquée par l'absence d'une capacité de calcul répondant aux exigences.

Aucun changement applicatif, aucune clé, aucun binding et aucun déploiement de production n'ont été ajoutés par cette clôture. Les phases suivantes ne pourront commencer que si elles sont indépendantes de l'exécution bloquée et si le programme est explicitement réorganisé pour distinguer les travaux préparatoires des étapes d'entraînement et d'activation.
