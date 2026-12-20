# Cartographie des exigences et des boutons BERSA-LM

Branche : `icon-512.png`. Référence : `src/components/BersaAITechnicalLab.tsx` et les API de téléchargement/quarantaine.

**Règle :** cette cartographie décrit le code observé. Un bouton n'est réussi que lorsque le serveur confirme l'action. Un test CI ne prouve ni l'entraînement ni l'inférence réelle.

## Principes non négociables
- Le téléphone reste l'interface de pilotage ; pas de poids du modèle téléchargés ou exécutés sur le téléphone.
- Préserver comptes, données, fichiers originaux, provenance et architecture existante.
- Séparer acquisition, quarantaine, index documentaire, corpus d'entraînement, poids entraînés et inférence.
- Ne jamais confondre page web capturée/convertie en DOCX avec le fichier original téléchargeable depuis cette page.
- La confirmation humaine de classement n'est pas une licence ni une autorisation d'entraînement.
- Aucun statut de réussite sans confirmation serveur et preuve correspondante.

## Étape 1 — Recherche et source originale

**Exigences :** accepter mots-clés ou URL ; rechercher pages institutionnelles, publications scientifiques, articles, rapports, statistiques et fichiers ; classer par pertinence/contenu, non par format PDF ; montrer titre, URL et extrait ; ouvrir la source originale.

| Bouton / commande existante | Rôle attendu et résultat |
|---|---|
| Champ « Rechercher un document ou saisir une URL » | Saisir la requête ou l'adresse HTTPS ; conserver la requête pendant le parcours. |
| « Rechercher » | Déclencher la recherche multi-sources ; afficher résultats, extraits et avertissements ; désactivé pendant la recherche. |
| Résultat (titre/lien) | Ouvrir le lecteur de la source et sélectionner le candidat ; ne marque pas le document comme téléchargé. |
| « Ouvrir le site original » | Ouvrir la page d'origine afin de vérifier le contenu, l'auteur et les liens. Respecter login, paywall, CAPTCHA et contrôles humains. |
| « Fermer » | Fermer le lecteur sans supprimer les fichiers ou enregistrements déjà conservés. |
| « Télécharger » | Télécharger le vrai fichier lié ; si conservation activée, transmettre aussi l'original à la quarantaine. Vérifier MIME et signature. |
| « Enregistrer » | Fichier direct : télécharger et conserver l'original. Page web : capturer le contenu utile, créer un DOCX et conserver l'URL. Retourner un identifiant de quarantaine confirmé. |
| « Partager » | Partager le titre, extrait et URL ; ne change aucun droit ni statut documentaire. |
| « Suivant » (lecteur) | Accéder à la quarantaine uniquement après confirmation d'une acquisition/enregistrement. |
| « Télécharger » sur un fichier détecté | Télécharger précisément le fichier choisi, sans le remplacer par un autre lien. |

**Sortie exigée :** source et URL conservées ; pour fichier, vrai binaire reçu ; pour page, DOCX créé et au moins 200 caractères utiles ; quarantaine confirmée. Une page capturée ne doit jamais être présentée comme un téléchargement original.

## Étape 2 — Quarantaine documentaire

**Exigences :** ajout automatique depuis la recherche ; ajout manuel depuis Android ; original conservé ; extraction/OCR ; séparation des comptes et dossiers ; aucun document incomplet déclaré prêt.

| Bouton / commande existante | Rôle attendu et résultat |
|---|---|
| « Actualiser » | Relire la liste depuis le serveur sans créer de doublons ni supprimer de documents. |
| Champ « Source (HTTPS) » | Attacher la provenance ; une URL déclarée manuellement ne prouve pas le téléchargement depuis cette URL. |
| « Ajouter un document » | Ouvrir le sélecteur de fichiers Android ; afficher nom et taille ; formats acceptés et limite de 47 Mio. |
| « Ajouter à la quarantaine » | Envoyer le fichier local ; conserver l'original et lancer extraction ou OCR ; confirmer l'identifiant. |
| « Ajouter le contenu à la quarantaine » | Envoyer un texte intégral ; le qualifier comme texte seul, pas comme fichier original. |
| Case de sélection | Inclure/exclure le document de la vérification ; toute modification invalide le rapport et réinitialise la confirmation humaine. |
| « OCR » | Reprendre l'OCR du PDF/image à partir de l'original conservé ; afficher progression et résultat ; un OCR partiel reste non admissible. |
| Icône aperçu (livre) | Ouvrir l'aperçu du texte extrait sans modifier l'original. |
| « Texte extrait » | Télécharger la transcription ; ne remplace pas l'original. |
| « Original » | Récupérer les octets originaux depuis le stockage privé après vérification de l'intégrité. |
| « Reprendre OCR » | Relancer explicitement l'OCR depuis l'aperçu ; pas de boucle infinie ; nombre de pages et avertissements conservés. |
| « Précédent » | Revenir à la recherche sans supprimer la quarantaine. |
| « Vérifier » | Contrôler les documents cochés et ouvrir le rapport individuel à l'étape 3. Désactivé sans sélection ou pendant traitement. |

**Sortie exigée :** identifiant, dossier, URL demandée/finale, original durable, SHA-256, texte entre 200 et 500 000 caractères selon les limites actuelles, OCR non partiel et nombre total de pages cohérent.

## Étape 3 — Vérification technique et confirmation humaine

**Contrôles :** document et statut de quarantaine ; longueur et intégralité du texte ; absence de page de challenge ; SHA-256 du texte ; original présent, taille et empreinte ; URL, type MIME, provenance et identifiants ; OCR terminé et non partiel.

| Bouton / commande existante | Rôle attendu et résultat |
|---|---|
| « Retirer ce document de la sélection pour le corriger » | Exclure seulement le document invalide, revenir à la quarantaine et réinitialiser la confirmation humaine. |
| « Confirmer le classement documentaire » | Confirmer humainement l'indexation documentaire des documents techniquement valides. N'accorde aucun droit d'entraînement et ne lance pas l'entraînement. |
| « Annuler ma confirmation » | Retirer la confirmation ; l'intégration doit rester bloquée. |
| « Précédent » | Revenir à la quarantaine pour corriger ou relancer l'OCR. |
| « Suivant » | Ouvrir l'étape d'intégration dès qu'un rapport existe, même si des éléments sont invalides ; c'est une navigation, pas une autorisation d'intégrer. |

**Distinctions obligatoires :** intégrité technique ≠ droits ; confirmation de classement ≠ licence ; index de recherche ≠ corpus d'entraînement. Une page publique, un DOI ou une licence détectée automatiquement ne suffit pas à démontrer tous les droits d'entraînement.

## Étape 4 — Intégration au corpus

| Bouton / commande existante | Rôle attendu et résultat |
|---|---|
| Champ « Identifiant du corpus » | Choisir le corpus cible ; valider le format sans écraser un autre corpus. |
| « Précédent » | Revenir au rapport de vérification sans altérer les documents. |
| « Intégrer au corpus » | Demander l'archivage/indexation serveur ; le serveur recontrôle original, texte, empreintes et provenance ; retourner les nombres indexés, déjà présents, préparés à l'entraînement, droits en attente et erreurs. |

**Préconditions :** sélection inchangée depuis le rapport ; tous les documents sélectionnés valides ; confirmation humaine active. Indexation idempotente, provenance et SHA-256 conservés. Les documents sans droits d'entraînement confirmés restent exclus du jeu d'entraînement.

## Étape 5 — Résultat et reprise

| Bouton / commande existante | Rôle attendu et résultat |
|---|---|
| « Ouvrir le lancement BERSA-MICRO » | Ouvrir le workflow GitHub Actions de pré-entraînement. Ce lien n'est pas une preuve que le job a démarré ou réussi. |
| « Ouvrir le site d'origine » | Revenir à la source du document ; action de consultation uniquement. |
| « Revalider ces documents » | Revenir à la quarantaine avec les documents du résultat présélectionnés et relancer les contrôles. |
| « Nouvelle recherche » | Réinitialiser la sélection de travail et revenir à l'étape 1 ; ne supprime ni quarantaine, ni corpus, ni originaux. |

**Libellé à respecter :** le résultat signifie « indexation documentaire terminée », pas « BERSA-LM entraîné ». « Préparé pour entraînement » n'est pas « entraîné ».

## Étapes techniques de modèle — hors du parcours documentaire actuel

Ces fonctions ne sont pas démontrées par les cinq écrans documentaires. Elles doivent être exposées dans un tableau de bord distinct uniquement lorsque les API et ressources réelles existent.

| Commande à prévoir | Rôle | Preuve de réussite |
|---|---|---|
| « Vérifier le corpus d'entraînement » | Recontrôler droits, intégrité, doublons, qualité et partitions. | Rapport signé et motifs d'exclusion. |
| « Construire / vérifier le tokenizer » | Construire/charger la version BERSA à partir des données autorisées. | Version, vocabulaire, empreinte et tests. |
| « Préparer les données » | Générer les lots train/validation/test sans fuite. | Manifestes, empreintes et compteurs. |
| « Démarrer l'entraînement » | Lancer un job sur un calcul distant BERSA disponible. | Job ID, hôte, métriques, checkpoints et statut réel. |
| « Arrêter » / « Reprendre » | Arrêt propre et reprise depuis checkpoint cohérent. | État du job et checkpoint confirmé. |
| « Évaluer le modèle » | Mesurer pertes, qualité, robustesse et respect des sources. | Rapport reproductible et seuils acceptés. |
| « Publier cette version » | Promouvoir une version évaluée. | Model ID, empreinte des poids, rollback. |
| « Vérifier le moteur BERSA » | Vérifier que le runtime privé charge le modèle prévu. | Health check, version chargée et latence. |
| « Tester le chat BERSA-LM » | Envoyer un prompt témoin au vrai runtime. | Réponse, trace de requête et version du modèle. |

Ne pas créer de boutons décoratifs : aucun bouton ne peut fournir à lui seul un GPU, un serveur ou des poids. Le téléphone reste le terminal de pilotage.

## Lacunes et contradictions constatées dans le code actuel

1. Le composant contient des états et fonctions de revue des droits (licence, preuve, décision, portée commerciale et dérivée), mais les boutons correspondants ne sont pas visibles dans le parcours de cinq écrans inspecté. La revue doit être rendue accessible avant toute préparation d'entraînement.
2. L'étape 3 précise que licence/preuve ne sont pas requises pour l'index documentaire. C'est distinct de l'entraînement, mais l'interface doit avertir explicitement que cela n'autorise ni entraînement, ni republication, ni exploitation.
3. L'écran final « Intégration terminée » doit être compris comme indexation documentaire terminée ; l'API indique que l'entraînement n'a pas été lancé.
4. « Ouvrir le lancement BERSA-MICRO » ouvre GitHub Actions ; cela ne prouve pas que l'hôte de calcul existe ou que l'entraînement s'exécute.
5. Les cinq écrans ne prouvent pas tokenizer, entraînement, évaluation, publication ni inférence.
6. Une détection automatique de licence reste un indice à vérifier, pas une décision juridique.

## Conditions de feu vert

- Recherche : résultats pertinents, sources originales ouvrables, erreurs visibles.
- Acquisition : vrai fichier téléchargé ou page explicitement capturée et convertie ; provenance conservée.
- Quarantaine : original, extraction, compte et dossier confirmés.
- Extraction : au moins 200 caractères utiles et OCR complet.
- Intégrité : texte et original vérifiés côté serveur.
- Droits : preuve et décision adaptées à l'usage d'entraînement.
- Indexation : index et provenance confirmés, sans doublon ni fuite utilisateur.
- Entraînement : job réel, métriques et checkpoints enregistrés.
- Inférence : runtime privé BERSA opérationnel et réponse témoin issue du modèle chargé.

**Statut :** cartographie fonctionnelle établie à partir du code ; validation de fonctionnement réel non acquise pour toutes les étapes. Aucun feu vert global n'est accordé sans preuves opérationnelles.
