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

## Contrôle critique : droits et intégrité pendant l'entraînement

Le parcours serveur de formation depuis le corpus persistant vérifie maintenant les décisions de droits auprès du registre PostgreSQL de confiance avant la préparation du jeu de données, puis de nouveau avant chaque époque d'entraînement. Le parcours serveur de reprise effectue les mêmes contrôles avant de restaurer le checkpoint et avant chaque époque reprise. Les appelants ne peuvent pas injecter leur propre fournisseur de droits ni remplacer le stockage serveur.

Chaque lot de corpus nouvellement publié possède une empreinte SHA-256 calculée sur ses octets JSON exacts. L'admission et les lecteurs utilisés pour l'entraînement vérifient cette empreinte avant de parser les lots. Les lots historiques dépourvus de cette empreinte restent consultables pour diagnostic, mais sont refusés à l'entraînement. Le code refuse de leur attribuer rétroactivement une empreinte non attestée : une nouvelle génération doit être reconstituée à partir des sources examinées et des preuves de droits vérifiables.

Les fonctions bas niveau et l'ancien parcours qui matérialise tout le corpus restent présents pour compatibilité et tests. Ils ne remplacent pas les points d'entrée serveur à flux, qui sont les seuls parcours à privilégier pour un entraînement réel. Les migrations du registre, le bucket dédié et le calcul privé doivent toutefois encore être configurés et autorisés avant toute opération réelle.

## Compléments de contrôle ajoutés après l'audit initial

- Les fonctions de préparation de l'entraînement depuis le corpus persistant revalident les droits courants auprès du fournisseur serveur de confiance avant de charger le jeu de données, d'initialiser les poids ou de reprendre un checkpoint.
- La reconstruction des entrées d'entraînement conserve les métadonnées de revue afin qu'elles ne disparaissent pas pendant la préparation.
- Le stockage des lots vérifie désormais l'identifiant de dossier, l'empreinte du texte, l'attribution, l'URL de provenance, la présence de la revue humaine, la cohérence de l'autorisation et l'absence de doublons d'identifiants ou d'empreintes dans un même lot.
- Le stockage des lots refuse désormais les textes corrompus, les compteurs de caractères incohérents et les URL source non HTTP(S) ou contenant des identifiants ; les documents trop longs sont rejetés avec demande de découpage au lieu d'être tronqués silencieusement.
- L'audit du corpus persistant recalcule l'intégrité du texte, vérifie l'absence de fuite entre partitions pour une même URL source canonique et contrôle les doublons à travers les lots et les dossiers.
- Les index de déduplication ne deviennent effectifs qu'après publication du manifeste. Un test simule l'interruption après écriture des marqueurs et vérifie que la reprise n'écarte pas à tort le lot orphelin.
- Les seuils de couverture linguistique sont configurables par dossier ; le français est exigé par défaut dans chacun des dix dossiers, avec possibilité d'une dérogation explicite par dossier. Le rapport de progression expose les objectifs et les déficits de chaque langue.
- L'échantillonnage des époques est désormais stratifié en deux parcours bornés par couple dossier/langue. Le plafond mémoire reste explicite ; si le nombre de groupes dépasse ce plafond, l'entraînement échoue au lieu d'exclure silencieusement un groupe.
- Les exemples tokenisés sont contrôlés avant entraînement : identifiant, langue, dossier, forme des séquences et bornes des identifiants de tokens doivent être valides.
- Les métriques globales, par langue et par dossier de validation sont agrégées en un seul passage, rapprochées des totaux et sauvegardées dans le journal de chaque époque.
- La porte de qualité peut maintenant évaluer directement les métriques d'une époque persistée ; elle vérifie que les totaux et la perte globale correspondent aux métriques des sous-groupes avant d'autoriser une promotion.
- Les lots persistés portent une empreinte SHA-256 exacte, vérifiée à chaque lecture de production. Les tests couvrent le remplacement des lots, les empreintes manquantes, la mise à niveau sans modification du contenu et les tentatives de falsification.
- Ces changements sont couverts par des tests de reprise, de déduplication inter-dossiers, d'intégrité SHA-256, de sécurité de l'espace de stockage, de couverture linguistique et de qualité des sous-groupes.

### Contrôle supplémentaire du parcours d'évaluation finale

- Les deux points d'entrée serveur d'entraînement depuis un corpus persistant transmettent maintenant les poids réellement mis à jour par les époques à l'évaluation du jeu de test. Le résultat de l'entraînement expose explicitement ces poids ; le test automatisé vérifie que les tenseurs ont changé par rapport à l'initialisation.
- Les droits du corpus sont revalidés après la dernière époque et avant l'ouverture du jeu de test, afin qu'une révocation survenue en fin d'entraînement bloque encore l'évaluation.
- Ce correctif ne signifie pas qu'un entraînement réel a été exécuté : il corrige le parcours logiciel et ses tests sur données synthétiques.

## Ordre de finalisation obligatoire

1. **Verrouiller les admissions** : faire échouer toute voie de production qui ne peut pas revalider le candidat, son URL canonique, son dossier, la décision courante et les droits d'usage ; couvrir approbation, rejet, révocation, remplacement, doublons et tentative de falsification par des tests.
2. **Valider le registre** : revue indépendante des migrations `0022` et `0023`, des politiques RLS et des fonctions RPC ; application uniquement après autorisation explicite et sauvegarde.
3. **Configurer le stockage dédié** : bucket BERSA AI isolé, accès serveur uniquement, limites, empreintes, versionnement et restauration ; aucune utilisation des buckets `books` ou `community`.
4. **Constituer le corpus réel** : acquérir les sources autorisées, enregistrer les preuves et décisions humaines, extraire les textes, dédupliquer et mesurer les dix dossiers. Les pages de découverte ou les métadonnées seules ne donnent aucun droit de réutilisation.
5. **Auditer le corpus complet** : vérifier les droits et la provenance de chaque source, la déduplication, la couverture des dix dossiers et la qualité linguistique. L'objectif de volume d'apprentissage est de 10 000 exemples générés de prédiction du prochain token au total, avec au moins 1 000 exemples de la partition train par dossier ; le nombre de documents sources est distinct. Maintenir validation et test séparés, sans fuite, et contrôler les révocations.
6. **Valider le calcul** : mesurer la mémoire réellement nécessaire, la capacité de stockage, la durée estimée, la reprise après interruption et le coût. Ne pas lancer une configuration 110M sur un appareil mobile ni prétendre qu'un test synthétique valide cette capacité.
7. **Lancer un pilote contrôlé** : petit modèle et corpus autorisé limité, métriques de perte train/validation/test, échantillons qualitatifs, sauvegarde et restauration ; aucune promotion automatique.
8. **Entraîner et publier** : seulement après réussite du pilote et disponibilité des ressources ; versionner poids, tokenizer, configuration, empreinte du corpus, provenance et résultats d'évaluation.
9. **Brancher le chat** : connecter le moteur privé BERSA-LM après vérification de la génération réelle, du streaming, de l'isolation des utilisateurs, des limites de contexte et du comportement en cas de panne.
10. **Traiter BERSA Image séparément** : définir corpus d'images, droits, architecture, ressources de calcul, entraînement et tests ; aucune dépendance à un générateur externe ne doit être masquée comme une capacité native.

## Contrôles CI du dernier changement de code vérifié

Commit `6f0f78244d7d105d47dbd6c7980f473587d950bd` :
- Vérification TypeScript : réussie.
- Tests automatisés : réussis.
- Tests du cœur conversationnel BERSA : réussis.
- Tests des modèles, de l'entraînement et de BERSA Image : réussis.
- Build de production : réussi.
- Vérification d'indépendance des moteurs : réussie.
- Migration privée des mémoires : ignorée, sans autorisation.

Les commits suivants `4ccd8a7`, `150d996` et `06475df` mettent à jour la documentation uniquement. Le contrôle de surveillance ne lance pas de génération réelle ; ce test reste non exécuté. Aucun déploiement, aucune migration, aucune collecte, aucun entraînement et aucune écriture de production n'ont été déclenchés.
- Le parcours de reprise revalide également les décisions de droits après la dernière époque reprise et immédiatement avant l'ouverture du jeu de test. Une révocation pendant la reprise bloque ainsi l'évaluation finale ; ce contrôle ne déclenche aucune opération sur les données de production.
