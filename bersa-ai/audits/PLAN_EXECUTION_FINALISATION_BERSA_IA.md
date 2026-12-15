# Plan d'exécution et de finalisation — BERSA IA

Date : 15 décembre 2026  
Branche de travail : `icon-512.png`  
Dépôt : `bersainfos-arch/bersa-com`

## Règle de conduite

Une phase n'est clôturée que si son code/documentation est complet, ses tests ciblés et la CI sont réussis, et ses critères d'acceptation sont démontrés. Une architecture, un test unitaire ou un prototype ne sont jamais présentés comme un modèle entraîné. Aucun déploiement ni changement de production n'est effectué par ce plan.

Les exigences initiales restent obligatoires : préserver l'application BERSA et ses données ; aucun moteur de génération tiers (ChatGPT, Claude, Gemini, Qwen, Workers AI ou service équivalent) ; aucun téléchargement de poids sur le téléphone ; aucun faux modèle ou poids fictifs ; pas de dépense obligatoire ni de serveur physique/GPU dédié imposé ; confidentialité et séparation des données utilisateur ; Cloudflare peut rester le plan de contrôle, jamais être présenté comme le moteur IA.

## État de départ vérifié

Le commit audité est `03ba4c0eac1d8505065e2e699edb3418b3ca0cf5`.

### BERSA-LM — code déjà présent
- Architecture Transformer cible 111 204 864 paramètres, tokenizer BPE, préparation et séparation des corpus.
- Primitives tensorielles, forward pass, attention, rétropropagation, AdamW et entraînement par époques.
- Checkpoints, reprise, quantification, export/chargement d'artefacts et runtime borné.
- Préparation des dix dossiers, import JSONL, découverte de sources et vérification de métadonnées/licences.
- Tests sur petites architectures et corpus de test.

### BERSA-LM — non démontré / restant
- Corpus réel validé et complet (objectif documentaire déclaré : 100 010 enregistrements).
- Exécution d'un essai reproductible d'apprentissage sur un corpus réel autorisé et rapport de perte/perplexité.
- Ressources de calcul réelles et mesurées compatibles avec le volume choisi.
- Entraînement du modèle cible 110M, poids et tokenizer de production.
- Évaluation indépendante et artefact de production.
- Service d'inférence réellement hébergé et raccordement de bout en bout au Chat.
- L'audit du Chat signale aussi la vérification de l'authentification du point d'entrée et de la protection anti-abus distribuée.

### BERSA Image — code déjà présent
- Contrat d'architecture latent-diffusion 512×512.
- Admission de candidats, revue humaine, journal chaîné, manifeste versionné et contrat de stockage atomique conditionnel.
- Adaptateur serveur privé fail-closed.

### BERSA Image — non démontré / restant
- Corpus image réel avec droits de formation établis, fichiers binaires et stockage durable.
- VAE, tokenizer/encodeur de texte, U-Net/DiT, entraînement et checkpoints.
- Poids entraînés, sampler, runtime, tests de génération réelle et raccordement aux outils de l'application.
- L'architecture existante est une spécification, pas un générateur opérationnel.

### État de CI connu
Le workflow principal et le workflow de surveillance ont réussi sur le commit `03ba4c0e`. Cette validation couvre les tests exécutés par ces workflows ; elle ne prouve ni entraînement, ni présence de données réelles, ni déploiement d'un moteur.

## Phases et portes de validation

### Phase 0 — Audit et gouvernance
État : audit de départ réalisé.  
Travaux : maintenir l'inventaire exact, harmoniser les documents contradictoires, établir les critères de validation et les interdictions de production.  
Sortie exigée : inventaire versionné, CI verte, aucune affirmation non prouvée.

### Phase 1 — Préparation reproductible du premier essai BERSA-LM
État : TERMINÉE — commit `514ff70253551bf35328b05407230dc933f9b32d`; CI principale et surveillance réussies.  
Travaux :
1. Vérifier les imports/exports publics et les interfaces de préparation des données.
2. Créer un jeu de test minuscule, synthétique et clairement marqué TEST ONLY ; il ne doit jamais être présenté comme corpus de formation réel.
3. Exécuter la chaîne complète tokenizer → dataset → initialisation → entraînement → validation/test → checkpoint → reprise → génération.
4. Vérifier que les poids changent, que les pertes sont finies, que le checkpoint est restaurable et que la reprise conserve l'état AdamW.
5. Produire un rapport machine-readable avec seed, configuration, empreinte du jeu de test, métriques et limites.
6. Garder un test d'apprentissage synthétique strictement séparé de l'admission des données réelles.

Critère de sortie : SATISFAIT pour le pipeline logiciel de petite taille. Le test d'intégration couvre préparation synthétique, entraînement, évaluation tenue à l'écart, checkpoint durable, restauration de l'état AdamW, reprise et génération native de tokens. La CI a validé TypeScript, tests, build et indépendance des moteurs. Cela ne valide ni un corpus réel, ni la qualité conversationnelle, ni un modèle 110M entraîné.

### Phase 2 — Corpus linguistique réel
État : INFRASTRUCTURE LOGICIELLE DE DÉCOUVERTE ET REGISTRE TERMINÉE ; collecte réelle, revue des droits et approbations non commencées.  
Travaux déjà réalisés : registre documentaire `bersa-ai/corpus/REGISTRE_SOURCES_PHASE_2.md`, catalogue de fournisseurs et règles de droits, registre persistant de candidats, normalisation/déduplication des URL, puis orchestration séquentielle reliant la découverte des dix dossiers au registre (`dossier-source-registry-sync.ts`). La synchronisation est relançable, conserve les statuts de revue et n'acquiert pas les textes intégraux. Les tests couvrent la reprise, les doublons, les erreurs isolées, les dossiers invalides et l'annulation. Commit d'intégration testé : `51feb48e3586d644c5473bf7bb690f5dec205cc3`. CI `49665093648` : TypeScript, tests automatisés, tests conversationnels, tests modèles/entraînement/Image, build et contrôle d'indépendance réussis ; migration privée des mémoires ignorée car elle exige une autorisation explicite.  
Travaux restant : exécuter la découverte contrôlée via un stockage durable déjà autorisé, examiner chaque source et ses conditions, faire approuver humainement les droits, puis seulement acquérir, extraire, normaliser, dédupliquer, contrôler la qualité, segmenter par langue/domaine, créer les splits sans fuite et publier un manifeste. Aucune activation de stockage ou collecte en production n'est autorisée par ce commit.  
Critère de sortie : documents réels inspectables, licences et attributions traçables, couverture mesurée, aucun contenu non autorisé. Le seuil 100 010 ne doit jamais être rempli par des données fictives.

### Phase 3 — Faisabilité du calcul
État : bloqué faute de ressources mesurées.  
Travaux : comparer uniquement des ressources réellement accessibles et conformes aux exigences, mesurer RAM/CPU/GPU/durée/espace disque et conditions de rétention, benchmarker le petit modèle.  
Critère de sortie : rapport de capacité réel et reproductible. Aucune plateforme gratuite, quota GPU ou durée d'exécution ne doit être supposé disponible sans vérification. Si aucune ressource conforme n'est disponible, l'entraînement reste bloqué et le développement préparatoire continue sans fausse déclaration.

### Phase 4 — Entraînement progressif BERSA-LM
État : bloqué par Phases 2 et 3.  
Travaux : baseline petit modèle BERSA, expériences contrôlées, sélection d'hyperparamètres, montée en taille, checkpoints, évaluations par langue et domaine, tests de sécurité, puis seulement entraînement 110M.  
Critère de sortie : journal complet, poids BERSA issus de cet entraînement, tokenizer associé, manifeste/empreintes et rapport de validation indépendant.

### Phase 5 — Service natif et Chat
État : code préparatoire présent, activation bloquée.  
Travaux : hôte conforme, stockage privé d'artefacts, chargement vérifié, service privé, authentification, limites d'accès, tests de séparation des comptes et test Chat de bout en bout.  
Critère de sortie : réponse effectivement produite par les poids BERSA validés ; aucun fallback tiers ; application et historiques existants préservés.

### Phase 6 — Corpus BERSA Image
État : admission et revue metadata présentes ; corpus binaire absent.  
Travaux : acquisition d'images autorisées, consentements distincts, déduplication visuelle, captions, stockage immuable, manifestes et audits humains.  
Critère de sortie : corpus image réellement disponible et juridiquement vérifié.

### Phase 7 — Construction et entraînement BERSA Image
État : architecture seulement.  
Travaux : implémenter et tester les composants VAE, tokenizer/encodeur texte, U-Net/DiT, fonction de perte, scheduler, sampler et pipeline d'entraînement ; faire des essais à petite échelle avant tout modèle cible.  
Critère de sortie : poids entraînés par BERSA, tests de génération réels, évaluations, manifestes et runtime contrôlé par BERSA.

### Phase 8 — Intégration des outils et validation finale
État : non commencé.  
Travaux : relier l'interface de création d'images au moteur BERSA Image, tests de bout en bout, accessibilité mobile, sécurité, confidentialité, observabilité, documentation et procédure de retour arrière.  
Critère de sortie : les outils ne sont annoncés disponibles qu'après génération réelle par les poids BERSA.

## Politique de stockage et de production

- Ne pas ajouter de migration Supabase, bucket, secret, binding, service ou variable de production sans autorisation et vérification préalables.
- Ne jamais publier de conversations, documents privés, secrets, clés ou poids privés dans le dépôt public.
- Les écritures de corpus et de modèles doivent être versionnées, vérifiées par empreinte et immuables ; l'activation d'une version doit être atomique.
- Les tests synthétiques ne doivent pas franchir les portes d'admission du corpus réel.
- La recherche Web fournit des pistes et des sources à vérifier ; elle ne confère aucun droit de réutilisation pour l'entraînement.

## Prochaine tâche active

Phases 1 et 2A (infrastructure logicielle de découverte et de registre) sont clôturées. La tâche active est maintenant la première exécution contrôlée de la découverte et l'examen humain des candidats pour les dix dossiers, avec provenance et droits non approuvés par défaut. Aucun document ne sera intégré au corpus tant qu'une décision humaine et les preuves correspondantes ne sont pas enregistrées. La Phase 3 reste bloquée faute de ressource de calcul mesurée ; les Phases 4 à 8 restent bloquées par leurs prérequis.
