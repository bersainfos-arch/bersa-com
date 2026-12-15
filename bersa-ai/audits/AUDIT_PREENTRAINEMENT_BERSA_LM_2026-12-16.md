# Audit de préparation au premier entraînement BERSA-LM

Date : 16 décembre 2026  
Branche : `icon-512.png`

## Objet

Établir l'état vérifiable du dépôt avant toute collecte de textes ou allocation de poids. Cet audit distingue le code présent, les contrôles automatisés et les prérequis opérationnels. Une suite de tests réussie ne signifie ni qu'un corpus réel existe, ni qu'un modèle a été entraîné.

## État confirmé dans le dépôt

### 1. Fondations du modèle
- Architecture native, tokenizer, préparation des exemples, entraînement, évaluation, checkpoints et reprise sont présents.
- Un pipeline de test utilise de petits jeux de données synthétiques. Il valide le fonctionnement logiciel, pas la qualité d'un modèle réel.
- La voie d'entraînement durable par flux existe, avec partitions train/validation/test séparées et checkpoints rattachés à l'empreinte du corpus.
- La configuration d'environ 110 millions de paramètres reste une cible de conception ; aucun poids de production entraîné n'est attesté.

### 2. Sources et droits
- Les dix dossiers documentaires sont définis : général, éducation, sciences, mathématiques, droit-gouvernance, histoire-cultures, technologies, économie-développement, santé et environnement.
- Le registre de candidats et le registre PostgreSQL append-only des décisions de droits sont implémentés dans le dépôt.
- La migration `0022` (candidats) et la migration `0023` (journal de décisions de droits) ne sont pas appliquées à la base de production.
- La voie d'ingestion JSONL serveur est composée pour utiliser le registre PostgreSQL ; elle n'est ni planifiée ni exposée comme route publique.
- L'ancienne admission fondée sur une décision conservée dans un fichier d'artefact est désactivée. Elle échoue désormais sans écrire dans le corpus.
- Aucun texte réel n'est déclaré admis par ce rapport. Les preuves présentes dans les tests sont synthétiques et ne constituent pas des autorisations réelles.

### 3. Stockage et calcul
- L'adaptateur de stockage dédié BERSA AI existe et refuse les espaces réservés aux livres et à la communauté.
- Le bucket dédié n'est pas confirmé comme créé/configuré en production.
- Aucun serveur de calcul privé avec ressources GPU/CPU et mémoire vérifiées n'est confirmé.
- Aucun entraînement réel, checkpoint de modèle de production ou artefact de poids publiable n'est confirmé.

### 4. Chat et indépendance
- Le chemin applicatif sait communiquer avec un moteur privé et échoue sans basculer vers un fournisseur externe.
- Aucun moteur privé réellement déployé et chargé avec des poids BERSA-LM n'est confirmé.
- Le succès des contrôles d'indépendance vérifie les garde-fous du code ; il ne prouve pas que le chat peut déjà produire une réponse avec un modèle BERSA entraîné.

### 5. BERSA Image
- Des fondations et tests du sous-système image existent.
- Aucun modèle génératif d'image entraîné par BERSA, poids, service d'inférence autonome ou génération de production n'est confirmé.
- La génération d'images indépendante demeure un chantier distinct, qui ne doit pas être présentée comme opérationnelle.

## Blocage important à traiter avant entraînement

Le validateur du corpus persistant contrôle les métadonnées de droits enregistrées dans chaque lot. Toutefois, l'audit de ces métadonnées ne constitue pas à lui seul une relecture de la décision actuellement en vigueur dans le registre PostgreSQL. Avant d'autoriser le véritable entraînement, la voie serveur d'entraînement doit revalider chaque candidat contre le registre append-only (y compris les révocations et décisions remplacées), ou consommer un instantané signé et vérifiable produit par ce registre. Aucun point d'entrée d'entraînement ne doit se contenter d'un objet `rightsReview` fourni par un appelant.

Les fonctions bas niveau d'entraînement restent utiles pour les tests synthétiques isolés. Elles ne doivent pas être exposées comme voie opérationnelle de collecte ou d'entraînement en production.

## Compléments de contrôle ajoutés après l'audit initial

- Les fonctions de préparation de l'entraînement depuis le corpus persistant revalident les droits courants auprès du fournisseur serveur de confiance avant de charger le jeu de données, d'initialiser les poids ou de reprendre un checkpoint.
- La reconstruction des entrées d'entraînement conserve les métadonnées de revue afin qu'elles ne disparaissent pas pendant la préparation.
- Le stockage des lots vérifie désormais l'identifiant de dossier, l'empreinte du texte, l'attribution, l'URL de provenance, la présence de la revue humaine, la cohérence de l'autorisation et l'absence de doublons d'identifiants ou d'empreintes dans un même lot.
- Le stockage des lots refuse désormais les textes corrompus, les compteurs de caractères incohérents et les URL source non HTTP(S) ou contenant des identifiants ; les documents trop longs sont rejetés avec demande de découpage au lieu d'être tronqués silencieusement.
- L'audit du corpus persistant recalcule l'intégrité du texte, vérifie l'absence de fuite entre partitions pour une même URL source canonique et contrôle les doublons à travers les lots et les dossiers.
- Les index de déduplication ne deviennent effectifs qu'après publication du manifeste. Un test simule l'interruption après écriture des marqueurs et vérifie que la reprise n'écarte pas à tort le lot orphelin.
- Les seuils de couverture linguistique sont configurables par dossier ; le français est exigé par défaut dans chacun des dix dossiers, avec possibilité d'une dérogation explicite par dossier. Le rapport de progression expose les objectifs et les déficits de chaque langue.
- Un ordonnanceur asynchrone entrelace de façon déterministe les flux dossier/langue, sans matérialiser tout le corpus, sans supprimer les documents des petits groupes et sans fabriquer de répétitions.
- La porte de qualité du modèle impose désormais un minimum configurable d'exemples d'évaluation pour chaque langue et dossier exigé, en plus des seuils de perte et de perplexité.
- Ces changements sont couverts par des tests de reprise, de déduplication inter-dossiers, de sécurité de l'espace de stockage, de couverture linguistique et de qualité des sous-groupes.

## Ordre de finalisation obligatoire

1. **Verrouiller les admissions** : faire échouer toute voie de production qui ne peut pas revalider le candidat, son URL canonique, son dossier, la décision courante et les droits d'usage ; couvrir approbation, rejet, révocation, remplacement, doublons et tentative de falsification par des tests.
2. **Valider le registre** : revue indépendante des migrations `0022` et `0023`, des politiques RLS et des fonctions RPC ; application uniquement après autorisation explicite et sauvegarde.
3. **Configurer le stockage dédié** : bucket BERSA AI isolé, accès serveur uniquement, limites, empreintes, versionnement et restauration ; aucune utilisation des buckets `books` ou `community`.
4. **Constituer le corpus réel** : acquérir les sources autorisées, enregistrer les preuves et décisions humaines, extraire les textes, dédupliquer et mesurer les dix dossiers. Les pages de découverte ou les métadonnées seules ne donnent aucun droit de réutilisation.
5. **Auditer le corpus complet** : seuil prévu de 10 001 documents par dossier (100 010 au total), couverture linguistique, attribution, provenance, répartition sans fuite entre train/validation/test et audit des révocations.
6. **Valider le calcul** : mesurer la mémoire réellement nécessaire, la capacité de stockage, la durée estimée, la reprise après interruption et le coût. Ne pas lancer une configuration 110M sur un appareil mobile ni prétendre qu'un test synthétique valide cette capacité.
7. **Lancer un pilote contrôlé** : petit modèle et corpus autorisé limité, métriques de perte train/validation/test, échantillons qualitatifs, sauvegarde et restauration ; aucune promotion automatique.
8. **Entraîner et publier** : seulement après réussite du pilote et disponibilité des ressources ; versionner poids, tokenizer, configuration, empreinte du corpus, provenance et résultats d'évaluation.
9. **Brancher le chat** : connecter le moteur privé BERSA-LM après vérification de la génération réelle, du streaming, de l'isolation des utilisateurs, des limites de contexte et du comportement en cas de panne.
10. **Traiter BERSA Image séparément** : définir corpus d'images, droits, architecture, ressources de calcul, entraînement et tests ; aucune dépendance à un générateur externe ne doit être masquée comme une capacité native.

## Contrôles CI du dernier changement vérifié

Commit `6bf9fed1e1946f98e0b7da46201068a7845b4935` :
- Vérification TypeScript : réussie.
- Tests automatisés : réussis.
- Tests du cœur conversationnel BERSA : réussis.
- Tests des modèles, de l'entraînement et de BERSA Image : réussis.
- Build de production : réussi.
- Vérification d'indépendance des moteurs : réussie.
- Migration privée des mémoires : ignorée, sans autorisation.

La surveillance de production ne consomme pas de génération réelle ; le test de génération réelle reste non exécuté. Aucun déploiement, aucune migration, aucune collecte, aucun entraînement et aucune écriture de production n'ont été déclenchés par ces changements.
