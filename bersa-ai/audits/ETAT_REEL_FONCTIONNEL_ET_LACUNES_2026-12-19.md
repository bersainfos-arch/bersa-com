# BERSA-LM — état fonctionnel, composants existants et lacunes à fermer

Date : 19 décembre 2026
Branche auditée : `icon-512.png`

## Décision générale

Ne pas reconstruire BERSA et ne pas ajouter de dépendance à ChatGPT, Gemini, Claude ou à un fournisseur d'inférence tiers. L'application Cloudflare reste le plan de commande et l'interface mobile. Supabase reste le stockage persistant et le registre. GitHub conserve le code, les tests et les workflows de calcul temporaires.

Le dépôt contient déjà une grande partie du moteur natif. Le blocage principal est le raccordement opérationnel entre le chat, le moteur, le modèle candidat et le stockage. Une fonction présente dans le dépôt n'est pas considérée comme opérationnelle tant qu'elle n'est pas appelée par le parcours réel et testée de bout en bout.

## Inventaire vérifié dans le code

| Domaine | Éléments présents | État réel |
|---|---|---|
| Interface et transport du chat | `streamHostedBersaResponse`, route `/api/bersa-ai/chat`, streaming SSE | Le transport existe. Il ne prouve pas que le modèle natif répond. |
| Recherche documentaire | `public-web-research.ts`, recherche multilingue et synthèse expérimentale | Recherche disponible séparément du moteur génératif. |
| Architecture du modèle | Transformer BERSA-LM-110M et profils MICRO/NANO/SMALL/BASE/PLUS | Spécifications et code d'exécution présents ; aucun poids entraîné validé n'est démontré. |
| Calcul natif | tenseurs Float32, attention causale, autodiff, AdamW, génération autoregressive, KV cache | Fondations et tests synthétiques présents ; débit réel non mesuré sur une cible de production. |
| Stockage | adaptateur Supabase Storage et registre PostgreSQL | Adaptateurs présents ; bucket, politiques et disponibilité des artefacts doivent être vérifiés dans le projet réel. |
| Chargement du modèle | chargeur actif, vérification SHA-256, manifeste, tokenizer, rapport de validation | Présent ; exige une version activée et validée. |
| Entraînement | workflow GitHub Actions MICRO, checkpoints, tokenizer, shards et rapport vers Supabase | Présent ; exécution réelle sur un corpus réel non confirmée. |
| Service natif | handler HTTP, santé, chat SSE, gestionnaire du moteur, composition Supabase | Présent comme composition logicielle, mais pas raccordé au chemin du chat principal. |
| Téléphone | interface web et stockage distant | Le téléphone n'a pas à télécharger ni exécuter le modèle. |

## Lacunes opérationnelles prioritaires

### 1. Le chat n'appelle pas la composition Supabase native

Le parcours actuel du chat appelle `/api/bersa-ai/chat`. Le serveur sait utiliser un Service Binding `BERSA_NATIVE_COMPUTE` ou une adresse privée `BERSA_AI_BASE_URL`, mais il ne construit pas la composition `createBersaSupabaseNativeComputeService` dans ce parcours. Le fichier `wrangler.jsonc` ne déclare pas de Service Binding de calcul.

À créer : une passerelle d'inférence réellement déployable dans l'environnement serverless retenu, qui utilise le registre PostgreSQL et les artefacts Supabase sans exposer la clé service-role au navigateur.

### 2. Le profil MICRO n'est pas encore une solution de chat validée

Le profil MICRO est nettement plus petit que le modèle cible 110M. Il peut servir de banc d'essai technique et de premier candidat entraînable, mais sa qualité linguistique et sa vitesse ne sont pas établies. Le pilote enregistre un candidat ; il ne l'active pas automatiquement. Le chargeur actif exige un rapport d'évaluation tenu à l'écart de l'entraînement, positif et non vide.

À créer/vérifier : un parcours complet candidat → évaluation indépendante → validation explicite → activation réversible → chargement par le chat. Aucun candidat ne doit être activé sur la seule base d'un entraînement réussi.

### 3. Calcul serverless : ne pas confondre stockage et puissance de calcul

Supabase Storage conserve les poids et checkpoints ; il n'exécute pas le modèle. Cloudflare Worker orchestre le chat, mais le chargement du modèle 110M dépasse le budget mémoire normal du Worker. Les runners GitHub Actions sont temporaires et conviennent aux tâches batch de durée bornée, pas à un serveur de chat permanent.

À créer : une exécution d'inférence serverless séparée, avec profil mémoire et durée CPU bornés, et des tests de charge. Le premier essai doit viser MICRO, pas charger le modèle 110M dans le Worker principal. Toute limite réelle de CPU/mémoire doit être mesurée sur le service choisi ; aucun quota gratuit illimité ne doit être présumé.

### 4. File de tâches durable

Les opérations de corpus, OCR, entraînement et évaluation doivent pouvoir reprendre après fermeture du navigateur. Les données sont déjà persistées dans Supabase, mais un mécanisme unifié de tâches avec états, bail/lease, tentatives, progression, reprise et idempotence doit être vérifié et complété.

À créer : une file durable Supabase pour les tâches longues, avec un exécuteur compatible GitHub Actions ou fonction serverless, et une interface mobile de suivi. Les tâches de calcul ne doivent pas dépendre de la présence du téléphone.

### 5. Séparation des états

Conserver des états distincts et vérifiables :
- document conservé en quarantaine ;
- extraction/OCR techniquement vérifiée ;
- document importé dans le corpus ;
- admissibilité à l'entraînement décidée séparément ;
- entraînement exécuté ;
- candidat évalué ;
- version activée ;
- chat ayant réellement généré une réponse avec cette version.

Une étape ne doit jamais être marquée terminée par simple présence d'un fichier ou d'une ligne en base.

## Architecture cible sans ordinateur côté utilisateur

1. Téléphone : interface BERSA uniquement.
2. Cloudflare : authentification, API, contrôle d'accès, orchestration et streaming.
3. Supabase Database : registre, état des tâches, décisions et versions.
4. Supabase Storage : originaux, textes extraits, corpus autorisé, checkpoints, tokenizer, poids et rapports.
5. GitHub Actions : calcul batch temporaire et automatisations déclenchées/pilotées par des tâches persistées.
6. Exécuteur d'inférence serverless distinct : chargement d'une version BERSA validée et réponse au chat.

Le téléphone ne télécharge pas de modèle et ne fournit pas de RAM au serveur.

## Ordre de réalisation et critères de feu vert

1. **Passerelle d'inférence** : ajouter le service serverless séparé et le relier au handler natif Supabase ; test HTTP santé et génération.
2. **MICRO de bout en bout** : préparer un corpus de test autorisé, entraîner un candidat, enregistrer les checkpoints et reprendre après interruption.
3. **Évaluation et activation** : jeu tenu à l'écart, métriques non nulles, validation explicite, activation et retour arrière testés.
4. **Chat réel** : le chat principal appelle la passerelle, reçoit du texte généré par les poids actifs et conserve les conversations isolées par utilisateur.
5. **File de tâches** : tâches durables, progression mobile, reprises et absence de doublons.
6. **Montée en capacité** : benchmarker chaque profil avant d'augmenter taille, contexte ou nombre de tokens.

## Règles de vérité

- Les tests synthétiques ne prouvent pas un entraînement scientifique.
- Un candidat enregistré n'est pas un modèle actif.
- Un statut HTTP 200 de l'application n'est pas une preuve de génération native.
- Une recherche web ou une synthèse de sources n'est pas une réponse générée par BERSA-LM.
- Le stockage Supabase ne constitue pas une capacité de calcul.
- Ne jamais afficher le feu vert global avant un test réel de chat avec les poids BERSA actifs.


## Contrôle de production après le déploiement du 19 décembre 2026

Commit contrôlé : `faa55d06042a35eda85d749b5a05e165e661f523`.

- CI `50534441853` : TypeScript, tests automatisés, tests conversationnels, tests des modèles/entraînement/Image, build de production et contrôle d'indépendance des moteurs : succès.
- Déploiement Cloudflare Workers : succès. Les contrôles de route et de recherche publique après déploiement : succès.
- Surveillance production `50534441858` : Worker joignable, routes chat/recherche/corpus correctement enregistrées et contrôle d'accès actif.
- Santé réelle du moteur : HTTP 503, `privateServerConfigured=false`, `status=unavailable`. Le workflow a volontairement ignoré le test de génération réelle, car aucun serveur privé n'est raccordé.
- Aucun résultat de génération à partir de poids BERSA actifs n'est donc certifié. Aucun document réel n'a été suivi de bout en bout par ce contrôle de déploiement.

### Blocage matériel et décision

Le dépôt ne déclare aucun Service Binding d'inférence, aucun endpoint privé, aucun artefact de modèle actif confirmé. Le service natif 110M exige environ 106,1 MiB de poids INT8 ou 424,3 MiB en Float32, avant tokenizer, cache KV, activations et mémoire du runtime. GitHub Actions fournit des runners temporaires de CI/batch ; ils ne constituent pas un serveur permanent de génération. Supabase Storage conserve les artefacts, mais ne calcule pas les tokens. Le Worker applicatif Cloudflare n'est pas le moteur natif et ne doit pas être présenté comme tel.

Aucun serveur, GPU, abonnement de calcul ou secret de raccordement ne doit être inventé. En l'absence d'un exécuteur de calcul distant réellement disponible et d'un modèle entraîné/validé, le feu vert global demeure bloqué. Les fonctionnalités de recherche, de quarantaine et de contrôle documentaire restent indépendantes de ce blocage et doivent continuer à être vérifiées sans contourner les règles d'accès des sources.

### Feu vert par périmètre

- Application et API déployées : **VERT**.
- CI, build et tests logiciels : **VERT**.
- Recherche publique et routes protégées : **VERT pour le smoke test effectué** (pas une preuve d'exhaustivité des sources).
- Moteur génératif BERSA-LM en production : **BLOQUÉ — aucun exécuteur privé raccordé**.
- Entraînement réel, évaluation indépendante et activation de poids : **NON DÉMONTRÉS**.
- Téléchargement réel, OCR intégral, SHA-256 et admission d'un document réel : **NON CERTIFIÉS par ce workflow**.

Ne pas transformer un succès de déploiement en feu vert du modèle.


## Mise à jour — recherche Web, capture DOCX et déploiement du 19 décembre 2026

Commit déployé : `a0cbd53297f9352a5933efb66d86774c119e8f8d`. Version Cloudflare : `c5ea9994-62d5-4a94-867f-e96500908337`.

### Travail livré
- Le plan de recherche donne explicitement une place aux sites institutionnels, aux publications scientifiques et aux articles Web, en plus des dépôts de fichiers PDF.
- Les requêtes couvrent notamment les institutions congolaises, les médias publics, les organismes internationaux et les revues/dépôts scientifiques.
- Les pages HTML et les contenus texte/XML/JSON enregistrés par l'opérateur sont convertis en DOCX avant l'envoi vers la quarantaine.
- La capture DOCX inclut le texte de la page, les métadonnées, les données structurées JSON-LD (dont articleBody), les liens HTTP(S) et les descriptions alternatives des images.
- Les pages de moins de 200 caractères exploitables sont refusées ; le plafond de 500 000 caractères évite toute troncature silencieuse.
- La réponse de quarantaine n'est considérée réussie côté interface qu'après confirmation d'un identifiant de document, d'une empreinte SHA-256 de 64 caractères, d'au moins 200 caractères extraits et d'un état serveur `quarantined` ou `validated`.
- Le serveur conserve le DOCX original et le texte extrait séparément. La validation des droits reste indépendante ; une capture Web ne donne pas automatiquement le droit d'entraînement.
- L'extraction DOCX serveur utilise désormais l'entrée binaire Mammoth `buffer`, couverte par les tests de lecture du document.

### Vérifications exécutées
- CI `50536578754` : TypeScript réussi ; 239 tests automatisés réussis ; tests du cœur conversationnel réussis ; tests modèles/entraînement/Image réussis ; build réussi ; contrôle d'indépendance réussi.
- Déploiement Cloudflare : réussi ; Worker `bersa.comai.workers.dev` version `c5ea9994-62d5-4a94-867f-e96500908337`.
- Smoke tests après déploiement : page `/bersa-lm` HTTP 200 ; route de découverte protégée HTTP 401 sans session ; recherche publique HTTP 200 avec 30 sources Web exploitables ; contrat de santé du Worker valide.
- Santé du moteur privé : `privateServerConfigured=false`, HTTP 503 ; test de génération réelle volontairement ignoré.

### Limites qui restent à certifier
- Le smoke test de recherche confirme 30 URL exploitables, mais ne prouve pas à lui seul la pertinence de chaque résultat ni la diversité effective de formats sur une requête donnée.
- Aucun test de production authentifié n'a encore ouvert une page réelle, converti cette page en DOCX, vérifié le fichier dans Supabase Storage, relu l'extraction, recalculé les deux empreintes et confirmé sa présence dans la liste de quarantaine. Le circuit logiciel est testé par CI, mais cette preuve bout en bout réelle reste à effectuer.
- Le moteur natif BERSA-LM reste indisponible : aucun serveur privé d'inférence n'est raccordé. Entraînement réel, évaluation indépendante, activation de poids et génération avec les poids BERSA ne sont pas démontrés.

### Feu vert par périmètre après cette livraison
- Code, TypeScript, tests automatisés et build : **VERT**.
- Déploiement Cloudflare et smoke tests des routes : **VERT**.
- Recherche publique de production : **VERT pour 30 URL exploitables sur le smoke test**.
- Conversion DOCX et contrôles unitaires : **VERT en tests automatisés**.
- Capture réelle d'une page et admission vérifiée en quarantaine de production : **À CERTIFIER**.
- Inférence native, entraînement réel et activation des poids : **BLOQUÉS / NON DÉMONTRÉS**.
- Feu vert global BERSA-LM : **NON ACCORDÉ** tant que les deux derniers parcours réels ne sont pas démontrés.


## Vérification renforcée du caractère non-PDF de la recherche — 19 décembre 2026

Le workflow de déploiement exige maintenant qu'une recherche de production retourne au moins une URL de page Web qui n'est pas un lien direct vers un fichier documentaire. Cela empêche un retour silencieux à un moteur qui ne présenterait que des PDF.

- Commit de contrôle/déploiement : `ffa2af1c5d3ff907eb9c082ae1be1b5aa11c7c38`.
- CI `50536976348` : succès (TypeScript, tests automatisés, tests conversationnels, tests modèle/entraînement/Image, build et indépendance).
- Surveillance production `50536975908` : succès.
- Déploiement Cloudflare : succès.
- Version Worker : `df263953-3049-4b2f-bc2f-1f6103996735`.
- Smoke test de recherche réel après déploiement : 20 URL exploitables, dont 20 pages Web et 0 lien direct vers un fichier sur la requête testée. La recherche générale ne se limite donc pas aux PDF.
- Les requêtes et la voie de recherche documentaire dédiée restent présentes pour retrouver également des fichiers lorsque la requête en retourne.

### État final de cette livraison
- Recherche publique non limitée aux PDF : **VERT — démontré en production par 20 pages Web**.
- Code de capture/conversion DOCX : **VERT — TypeScript, tests DOCX et build réussis**.
- Déploiement Cloudflare et routes de recherche : **VERT**.
- Mise en quarantaine réelle d'une page authentifiée, avec vérification de son original, extraction et SHA-256 dans le compte opérateur : **À CERTIFIER par un essai authentifié dans l'interface**.
- Génération native BERSA-LM : **BLOQUÉE — `privateServerConfigured=false`, HTTP 503 ; aucune génération réelle testée**.

Cette vérification confirme la correction demandée sur la recherche Web. Elle ne remplace pas le test authentifié d'enregistrement d'une page réelle, et ne donne pas de feu vert global au modèle natif.


## Corrections des contradictions d’interface et de capture — 20 décembre 2026

Commit contrôlé et déployé : `a3ace0066531422941d6e922e643e46a7620ab1b`.
Version Cloudflare : `c07e4132-d8f4-4128-8776-97b50be56f90`.

### Contradictions corrigées
1. La vérification technique des documents cochait auparavant automatiquement `humanIndexApproval`. Elle ne vaut plus autorisation : après un rapport technique entièrement valide, l'opérateur doit cliquer sur le bouton distinct « J’autorise l’indexation documentaire ». L'autorisation peut être retirée et la sélection reste bloquée tant qu'elle n'est pas donnée. Le texte précise qu'il s'agit uniquement d'indexation documentaire, pas d'une licence ni d'une autorisation d'entraînement.
2. L'ouverture d'une nouvelle source réinitialise les attestations, la décision, l'autorisation, les portées commerciales/dérivées, la preuve et les mentions détectées. Une source ne peut plus hériter du brouillon juridique de la précédente.
3. Une décision juridique déjà approuvée reprend les champs commerciaux et dérivés réellement renvoyés par le registre. Le formulaire ne présume plus une portée plus large.
4. Le plafond de 500 000 caractères est maintenant appliqué à tout le DOCX construit, y compris les liens, descriptions d'illustrations, métadonnées et données structurées, pas seulement au corps principal. Un test de surcharge par liens a été ajouté.

### Vérification CI et production
- CI `50577307746` : succès.
- TypeScript : succès.
- Tests automatisés : 240 tests dans le lot principal ; 321 tests du cœur conversationnel ; 716 tests du lot modèles/entraînement et intégration (les suites sont séparées et les totaux ne doivent pas être additionnés comme un nombre unique de tests distincts).
- Build : succès.
- Contrôle d'indépendance : succès.
- Déploiement Cloudflare : succès.
- Version Worker : `c07e4132-d8f4-4128-8776-97b50be56f90`.
- Route `/bersa-lm` : accessible.
- Recherche de production : 30 sources exploitables, dont 28 pages Web et 2 liens de fichiers. Le contrôle vérifie explicitement qu'au moins une page Web est présente.
- Santé moteur privé : `privateServerConfigured=false`, HTTP 503. Aucun test de génération native n'a été exécuté.

### Feu vert par périmètre
- Contradiction autorisation technique/humaine : **CORRIGÉE — bouton explicite ajouté**.
- Transfert involontaire des droits entre sources : **CORRIGÉ — réinitialisation à chaque nouvelle source**.
- Portée des droits déjà approuvés : **CORRIGÉE — portée réelle reprise**.
- Limite globale DOCX : **CORRIGÉE — plafond appliqué aux éléments annexes et testé**.
- TypeScript, tests et build : **VERT**.
- Déploiement Cloudflare et routes : **VERT**.
- Recherche publique avec pages Web : **VERT**.
- Essai authentifié réel de la capture DOCX jusqu'à la liste de quarantaine : **À CERTIFIER**.
- Moteur natif, entraînement réel et activation d'un modèle : **BLOQUÉS / NON DÉMONTRÉS**.

Le feu vert de cette livraison couvre les corrections logicielles et la recherche de production, pas encore le parcours authentifié complet ni le modèle génératif natif.


## Audit direct du projet Supabase de production — 20 décembre 2026

Projet BERSA : `ccjpusegbsguqczyinuu` (état Supabase `ACTIVE_HEALTHY`, PostgreSQL 17). Contrôles réalisés en lecture seule ; aucune donnée ni aucun schéma n'a été modifié.

### Quarantaine et stockage
- 24 documents enregistrés dans `public.bersa_ai_extracted_documents`.
- Les 24 références d'objets extraits existent dans le bucket `bersa-lm-storage`.
- Les 24 références de fichiers originaux existent également.
- Aucun objet original ou extrait manquant selon les références du registre.
- 23 documents ont une extraction de type HTML ; 1 document est un PDF avec OCR partiel.
- 15 documents satisfont le contrôle agrégé d'au moins 200 caractères et d'OCR non partiel ; 9 ne le satisfont pas encore.
- Le bucket `bersa-lm-storage` est privé (`public=false`).

### Droits et admissibilité
- 23 des 24 documents n'ont pas de décision juridique actuelle liée au couple dossier/source du document.
- Le seul document lié à une décision humaine approuvée est encore techniquement incomplet.
- Résultat réel : **0 document admissible à l'entraînement**.
- Les 15 décisions approuvées et 18 rejetées présentes dans le registre des droits concernent l'ensemble des sources examinées ; elles ne signifient pas que les 24 documents en quarantaine sont tous approuvés. La jointure dossier + identifiant de source confirme les 23 documents sans décision et le document approuvé mais incomplet.
- Aucune décision juridique ne doit être créée automatiquement pour augmenter artificiellement le nombre de documents admissibles.

### Modèle et registre
- `bersa_ai_model_registry` : 0 version active référencée.
- `bersa_ai_model_versions` : 0 version de modèle enregistrée.
- Le moteur privé de production demeure non configuré ; l'API de santé retourne HTTP 503.
- Aucun poids BERSA entraîné, évalué et activé n'est démontré.

### Isolation et sécurité observées
- RLS est activé sur les tables des conversations, mémoires, connaissances, documents et registre du corpus.
- Les conversations ont des politiques SELECT/INSERT/UPDATE/DELETE limitées à `user_id = auth.uid()`.
- Les mémoires et connaissances utilisateur ont des politiques de lecture/écriture limitées à `user_id = auth.uid()`.
- Les tables privées du corpus (documents extraits, registre de modèles, versions, candidats et décisions de droits) n'accordent ni SELECT ni INSERT direct à `anon` ou `authenticated`; leur bucket Storage est privé. Les routes serveur utilisent l'accès privilégié après authentification opérateur.
- Les avertissements Supabase sur certaines fonctions SECURITY DEFINER ont été examinés : les fonctions pertinentes contrôlent `auth.uid()` ou le rôle administrateur ; les RPC du corpus ne sont pas directement accordées aux rôles publics/authentifiés.
- Avertissement de plateforme restant : la protection des mots de passe compromis est désactivée. Ce paramètre Auth n'a pas été modifié pendant cet audit.
- Les avis de performance (politiques permissives multiples, clés étrangères non indexées, index non utilisés) restent à examiner séparément ; aucune suppression d'index ou refonte de politiques n'a été effectuée sans analyse d'impact.

### Décision opérationnelle
- Conservation des 24 originaux et extraits référencés : **VERT au niveau des références Storage/registre** (les empreintes réelles doivent encore être relues par le parcours opérateur de vérification).
- Isolation des conversations, mémoires et connaissances : **VERT selon les politiques RLS inspectées**.
- Corpus d'entraînement : **BLOQUÉ — 0 document admissible** ; 15 extractions complètes restent en attente d'une preuve/décision de droits propre à leur source.
- Entraînement et modèle actif : **BLOQUÉS — aucun modèle enregistré ni activé**.


## Réparation du passage intégration → corpus → pilote MICRO — 20 décembre 2026

Commit déployé : `bf91695e183d52d49e00a1fc1851195fc65e0cff`.
Version Worker Cloudflare : `bea2c365-facf-4e53-9132-869097d3faea`.

### Défauts détectés et corrigés
- L'intégration documentaire construisait l'entrée d'index avec une variable `rightsApproved` inexistante. Ce défaut d'exécution était masqué par le `@ts-nocheck` du fichier de route. La route utilise maintenant un helper typé `buildBersaCorpusIndexRightsStatus`, qui refuse l'admissibilité si aucune décision humaine identifiée n'est fournie. Des tests couvrent l'absence de décision et la présence d'une décision.
- Le pilote MICRO avait une incohérence entre son audit de préparation (un exemple réel par dossier présent) et le moteur d'entraînement (seuil par défaut de 1 000 exemples). Le runner MICRO transmet désormais explicitement un minimum d'un exemple réel par dossier pour ce pilote uniquement. Les seuils du parcours d'entraînement complet ne sont pas modifiés. Un test verrouille ce seuil.
- La liste de quarantaine affiche maintenant séparément l'état OCR/extraction et l'admissibilité d'entraînement. Un document de 200 caractères n'est plus présenté implicitement comme prêt à entraîner : droits et intégrité restent affichés séparément.

### Vérification
- CI `50577941617` : succès.
- TypeScript, tests automatisés, tests conversationnels, tests modèles/entraînement/Image, build et contrôle d'indépendance : succès.
- Déploiement Cloudflare : succès.
- Version Worker : `bea2c365-facf-4e53-9132-869097d3faea`.
- Smoke test : route `/bersa-lm` accessible ; 30 sources de recherche dont 25 pages Web et 5 liens de fichiers ; contrat de santé Worker valide.
- Moteur privé : toujours non configuré, `privateServerConfigured=false`, HTTP 503.

### État Supabase réel à cette date
- 24 documents de quarantaine et leurs 24 originaux sont référencés dans le bucket privé ; aucune référence d'objet manquante.
- 15 extractions complètes selon le seuil technique agrégé ; 9 documents restent techniquement incomplets/partiels.
- 23 documents n'ont pas de décision de droits liée à leur couple dossier/source ; un document possède une décision humaine approuvée mais reste techniquement incomplet.
- 0 document admissible à l'entraînement ; aucun manifeste de corpus ni lot préparé dans `corpora/bersa-general-20261216`.
- Aucun registre de modèle ni version de modèle active.

### Feu vert précis
- Recherche Web en production : **VERT**.
- Intégration documentaire et calcul du statut des droits : **CORRIGÉ ET TESTÉ PAR CI** ; essai authentifié réel à confirmer.
- Pilote MICRO avec seuil de 1 exemple : **CORRIGÉ ET TESTÉ AU NIVEAU DU CODE** ; aucun entraînement réel exécuté.
- Corpus d'entraînement réel : **BLOQUÉ — aucun document actuellement admissible**.
- Entraînement natif et modèle activé : **NON DÉMONTRÉS**.


## Dernier contrôle lint ciblé et publication — 20 décembre 2026

Commit déployé : `bad0f82a8682ab87318ec893302413aeeb882f71`.
Version Worker Cloudflare : `8f462872-6401-4890-a297-b7a49e1ead51`.

- Un lint ciblé est désormais exécuté sur les routes sensibles de téléchargement/quarantaine, le laboratoire technique et le convertisseur DOCX. Le contrôle ignore uniquement les règles de formatage Prettier et l'avertissement historique `@ts-nocheck`, pour ne pas reformater massivement les routes existantes.
- Les déclarations mutables inutiles dans la route de téléchargement ont été corrigées.
- CI `50578249379` : succès, y compris lint ciblé, TypeScript, tests automatisés, tests conversationnels, tests modèles/entraînement/Image, build et contrôle d'indépendance.
- Déploiement Cloudflare : succès.
- Smoke test après déploiement : `/bersa-lm` accessible ; recherche 30 sources dont 25 pages Web et 5 liens de fichiers ; santé Worker valide.
- Le moteur privé demeure non configuré et la génération native reste indisponible (HTTP 503).


## Contrôle croisé Supabase et correction de reprise OCR — 20 décembre 2026

### Constat réel sur les données de production
Audit en lecture seule du projet Supabase BERSA-LM :
- 25 documents enregistrés en quarantaine.
- 25 empreintes SHA-256 au format valide.
- 25 originaux présents dans le stockage ; 25 fichiers extraits présents.
- 16 extractions atteignent au moins 200 caractères sans OCR partiel.
- 9 documents restent bloqués par un critère de qualité (texte trop court ou OCR partiel).
- 0 document actuellement admissible à l'entraînement.
- 1 capture automatique de page Web a effectivement été enregistrée comme DOCX ; extraction native complète de 41 984 caractères et original préservé. Elle reste correctement non admissible faute de revue de droits correspondante.
- 1 document PDF de 37 416 caractères dispose d'une revue humaine CC-BY approuvée et de preuves enregistrées, mais son OCR est partiel (8 pages scannées, indicateur `ocr_partial=true`). Le contrôle SQL de validation l'a refusé comme prévu. Il n'a pas été promu artificiellement.
- Le registre de versions de modèle et le registre de modèle actif sont vides. Aucun modèle entraîné ou activé n'est démontré.

### Défaut OCR détecté et correction logicielle
Le document PDF partiellement reconnu pouvait conserver `extraction_pending=NULL`. L'interface relançait déjà les OCR partielles quand la valeur était NULL, mais l'API de liste ne matérialisait pas cet état de reprise de façon explicite. Cela rendait l'état ambigu et l'indication de l'étape moins claire.

Commits :
- `e35a89079bcad0b5f07d515f57db1a5a1bd289f3` : l'API marque désormais toute OCR partielle PDF/image comme élément nécessitant une reprise, même si l'ancien champ de base de données est NULL.
- `c69a63651c0e3e6a1c429011f36fe5267279b6be` : libellé mobile explicite « Reprise OCR requise · non admissible ».

### Feu vert actualisé
- Capture réelle page Web vers DOCX, stockage de l'original, extraction et empreintes : **DÉMONTRÉE sur un document**.
- Conservation et contrôle d'intégrité du corpus existant : **VERT sur les 25 entrées inspectées**.
- OCR partielle : **CORRECTION LOGICIELLE DE REPRISE COMMITÉE ; nouvelle exécution réelle à confirmer**.
- Admission à l'entraînement : **0 document admissible à cet instant** ; la garde juridique et technique fonctionne et a refusé le PDF partiel.
- Modèle BERSA-LM entraîné/activé : **NON DÉMONTRÉ** ; les tables de registre de modèles et versions sont vides.
- CI/build/déploiement des deux derniers commits OCR : **NON CONFIRMÉS** ; aucune exécution GitHub Actions n'a été retournée pour le commit `c69a63651c0e3e6a1c429011f36fe5267279b6be`.

Ne pas démarrer l'entraînement tant qu'un document n'a pas franchi tous les contrôles, ni présenter la reprise OCR comme réussie avant une nouvelle extraction complète et une nouvelle validation.


### Correctif supplémentaire : boucle infinie de reprises OCR
L'inspection du parcours de reprise a révélé un défaut supplémentaire : après une nouvelle OCR toujours partielle, le rechargement de la liste pouvait remettre immédiatement le nouveau document dans la file automatique. Comme chaque reprise crée une nouvelle entrée, cela pouvait provoquer une chaîne de relances sans fin.

Correctifs commités :
- `0e3f017b1c435422de2cde2c21d754c323ea8edf` : première OCR partielle planifiée pour une reprise automatique ; si la reprise échoue encore, son état est explicitement arrêté à `extraction_pending=false`. Le document reste conservé et une relance manuelle reste possible depuis l'aperçu.
- `22fdf7a75b0b8116adf1b052e4a2fd630eed4fd8` : la liste respecte cet arrêt explicite et ne ré-enfile pas une OCR partielle déjà tentée.
- `466fe49bc96a52a234df8d429326604f00707294` : l'identification de la reprise s'appuie sur le dossier et le candidat d'origine, même si le reclassement automatique place le nouveau résultat dans un autre dossier.

État de validation : correctifs commités, mais pas encore de nouvelle exécution CI/build/déploiement confirmée sur ces derniers commits. La reprise OCR d'un vrai PDF doit encore être observée en production avant de déclarer ce sous-parcours vert.


## Correctifs issus des captures Android — 20 décembre 2026

Les captures du laboratoire ont permis d'identifier deux défauts d'interface/parcours et une ambiguïté de comptage :

- La carte de vérification pouvait laisser les identifiants longs se contracter dans une colonne étroite. La présentation est désormais en pleine largeur, avec police monospace, retour contrôlé des identifiants et message d'état séparé. La contrainte de SHA-256 reste stricte ; l'identifiant de candidat est traité comme une clé de provenance non vide, et non comme une empreinte. Le serveur conserve ses contrôles stricts du format, du chemin privé et de l'empreinte.
- Le rafraîchissement de quarantaine utilisait une stratégie tout-ou-rien : une seule erreur réseau parmi les dix dossiers faisait échouer l'ensemble, même si les autres réponses étaient disponibles. Le chargement conserve maintenant les dossiers récupérés, signale explicitement ceux qui sont indisponibles et permet une nouvelle actualisation. Si aucun dossier ne répond, l'erreur reste visible et les fichiers déjà enregistrés ne sont pas supprimés.
- Le résultat « 8 nouveaux documents / 0 déjà indexé / 4 dossiers » représente trois unités différentes : huit documents ajoutés, aucun document déjà présent, répartis dans quatre dossiers. Ces chiffres ne sont pas contradictoires et ne doivent pas être artificiellement égalisés.

Commit du correctif Android : `1c8616c021ce815e6de656ee76cac6ec5ce50b4f`.

Validation : GitHub Actions CI et surveillance de production ont été déclenchés pour ce commit, mais étaient encore en file d'attente lors du dernier contrôle. Aucune conclusion de réussite ni nouveau déploiement n'est donc revendiquée. Le point de progression OCR à 26 % nécessite encore une observation d'exécution complète sur le téléphone ; ce pourcentage seul ne prouve ni réussite ni blocage.


## Clarification du périmètre des droits dans le parcours mobile — 20 décembre 2026

Le code du parcours d'indexation a été contrôlé directement :

- Recherche, ouverture de la page, capture, conversion DOCX, quarantaine, vérification d'intégrité et indexation documentaire ne consultent pas le registre des licences pour autoriser ces opérations.
- L'indexation du corpus documentaire est déjà indépendante de la revue de droits. La revue éventuelle est lue en complément pour déterminer si un document peut également être préparé pour l'entraînement.
- La confirmation humaine du bouton de l'étape 3 concerne uniquement le classement/indexation du lot choisi ; ce n'est ni une preuve de licence ni une décision juridique.
- Les documents sans revue de droits peuvent donc être indexés dans le corpus documentaire, tout en restant séparés des données préparées pour l'entraînement.
- Le flux d'import direct de JSONL d'entraînement (`/api/bersa-corpus-import`) exige encore une revue humaine approuvée, une attribution et une preuve enregistrée. Ce verrou ne peut pas être supprimé en prétendant que les contenus trouvés en ligne sont tous libres de réutilisation. L'entraînement doit utiliser des contenus autorisés ou couverts par une base légale applicable.

Commit d'interface clarifiant l'absence d'exigence de licence/preuve pour l'indexation : `41305f24cc5701b6dc0d471a12ab38221b7c5207`.

Validation :
- Commit antérieur `1c8616c021ce815e6de656ee76cac6ec5ce50b4f) : CI complète réussie (lint ciblé, TypeScript, tests, tests modèles/entraînement, build) et déploiement Cloudflare réussi.
- Le commit d'interface `41305f24cc5701b6dc0d471a12ab38221b7c5207) n'a pas encore de résultat CI retourné et ne doit pas être annoncé comme déployé.
- Aucun nouvel essai réel de reprise OCR ni admission réelle à l'entraînement n'est confirmé par cet audit.
