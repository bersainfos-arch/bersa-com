# BERSA-LM — parcours opérateur simplifié

Ce guide correspond au parcours mobile à cinq étapes de la branche `icon-512.png`. La recherche, la quarantaine, la vérification et l'intégration sont distinctes de l'entraînement. Le pipeline ne demande aucune analyse de licence, preuve ou décision juridique comme condition technique ; il conserve toutefois l'URL, le titre et les métadonnées de provenance. Les conditions d'accès des sites ne sont jamais contournées.

## 1. Recherche

- Rechercher un sujet dans le Laboratoire BERSA.
- Ouvrir le résultat pour consulter la page originale et ses liens.
- Télécharger le fichier disponible ou enregistrer la page en DOCX.
- Une notice de recherche ou un extrait court n'est pas considéré comme un document intégral.

## 2. Quarantaine

Deux actions documentaires sont disponibles :
- **Intégrer manuellement** : choisir un fichier local depuis le téléphone si l'enregistrement automatique a échoué.
- **Enregistrer en quarantaine** : conserver le fichier original et le texte extrait dans le bucket privé `bersa-lm-storage`.

Le serveur conserve l'URL demandée et finale, le titre disponible, le type MIME, la méthode d'acquisition, la taille, les avertissements et les empreintes SHA-256. Les originaux ne sont pas remplacés par les textes OCR.

## 3. Vérification

Le bouton **Vérifier** contrôle :
- la présence et l'intégrité de l'original ;
- l'intégrité du texte extrait et les empreintes SHA-256 ;
- la provenance et les métadonnées nécessaires ;
- au moins 200 caractères exploitables ;
- l'absence d'OCR partiel ou d'extraction encore en attente.

Pour les PDF et images incomplets, le bouton **Vérifier** tente d'abord une reprise OCR sur l'original conservé. Les documents incomplets restent exclus de l'intégration jusqu'à réussite des contrôles techniques.

## 4. Intégration

Le bouton **Intégrer** effectue directement, depuis les documents sélectionnés en quarantaine :
- l'indexation documentaire ;
- la préparation des enregistrements d'entraînement ;
- l'écriture des lots, manifestes et empreintes dans Supabase Storage privé.

Le stockage d'artefacts utilise le bucket privé existant `bersa-lm-storage`, sous le préfixe `bersa-ai/`. Aucun fichier JSONL intermédiaire ni import manuel séparé n'est nécessaire dans le parcours mobile. Une réintégration d'un document déjà indexé peut compléter la préparation des lots si une précédente tentative n'avait créé que l'index.

## 5. Résultat et pilote MICRO

L'écran Résultat distingue :
- les documents indexés ;
- les nouveaux documents préparés ;
- le nombre total d'enregistrements durables du corpus ;
- les éventuelles erreurs d'import.

Lorsque le corpus contient des enregistrements persistés, le lien **Ouvrir le workflow BERSA-MICRO** mène au lancement manuel dans GitHub Actions. Le formulaire utilise par défaut le corpus `bersa-general-20261216` et une époque. Aucun plafond du nombre de documents ou d'exemples n'est appliqué : chaque exemple du flux d'entraînement est consommé une fois par époque, sans charger tout le corpus en mémoire. Le versionnement est généré automatiquement si aucun identifiant n'est fourni.

Le pilote utilise les partitions train, validation et test attribuées aux documents dans le corpus. Si une partition d'évaluation manque, il peut réaffecter de manière déterministe un groupe complet de sources depuis train, uniquement si chaque dossier conserve au moins une source d'entraînement. La réaffectation est inscrite dans le rapport ; elle ne modifie pas le corpus stocké. Un document et une même URL source ne sont jamais répartis entre plusieurs partitions ; aucun texte n'est artificiellement découpé entre train, validation et test. Les trois partitions doivent contenir des exemples réels. Ce pilote technique ne constitue pas une évaluation scientifique définitive : il ne prouve ni la qualité scientifique, ni la représentativité, ni les performances d'un modèle destiné à la production. Le candidat entraîné n'est jamais activé automatiquement.

## 6. Sécurité et limites

- Les routes de quarantaine et d'intégration exigent une session opérateur authentifiée.
- Les originaux, textes, manifestes et lots restent dans le stockage privé.
- Un document ne devient pas admissible si son original manque, si son empreinte ne correspond pas ou si l'extraction est incomplète.
- Les CAPTCHA, pages de connexion, accès refusés et protections anti-robot ne sont pas contournés.
- Les données personnelles sensibles, conversations privées et fichiers personnels restent exclus sans consentement et traitement appropriés.
- Les métadonnées absentes ne sont jamais inventées.
- Le pilote MICRO utilise un runner temporaire GitHub Actions pour l'entraînement batch. Il ne constitue pas un serveur permanent d'inférence. Le chat BERSA-LM reste indisponible tant qu'un moteur de calcul privé BERSA n'est pas réellement raccordé.
