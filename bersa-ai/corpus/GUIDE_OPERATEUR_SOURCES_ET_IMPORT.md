# BERSA-LM — guide opérateur pour rechercher, conserver et importer les documents

Ce guide décrit le flux technique de la branche `icon-512.png`. La recherche et la conservation ne lancent jamais l'entraînement. L'admission repose sur la provenance vérifiable, l'intégrité des fichiers, la qualité de l'extraction et l'absence de doublons. Une revue juridique ou une preuve de licence n'est pas un contrôle technique bloquant dans ce flux ; l'opérateur reste responsable de n'utiliser que des contenus dont l'utilisation par BERSA est légalement permise. Les éventuelles informations d'autorisation sont conservées comme métadonnées facultatives.

## 1. Rechercher et ouvrir une source

Dans le Laboratoire BERSA, effectuer la recherche documentaire, puis ouvrir le résultat. Le lecteur affiche le site d'origine et ses liens de fichiers. Les boutons de téléchargement et d'enregistrement conservent les fichiers disponibles. Une source externe qui ne peut pas être ouverte ou téléchargée n'est pas considérée comme un document acquis.

Les notices de recherche servent à identifier les sources. Elles ne constituent pas le texte d'entraînement.

## 2. Conserver le document en quarantaine

Le point d'entrée serveur est `POST /api/bersa-corpus-document-quarantine`. L'accès est réservé à une session opérateur BERSA authentifiée.

- Conserver le document original dans le bucket privé `bersa-lm-storage`.
- Extraire le texte et les métadonnées disponibles : titre, auteurs, date, DOI, résumé, format, nombre de pages connu, mots, paragraphes et caractères.
- Conserver l'URL demandée et l'URL finale, le type MIME, la méthode d'extraction, l'empreinte SHA-256, la taille source et les avertissements.
- Garder le document en quarantaine jusqu'à la vérification technique.
- Les pages de CAPTCHA, de vérification humaine, d'accès refusé et de connexion ne sont pas des documents.
- Un texte vide, trop court, corrompu, tronqué ou issu d'un OCR partiel ne devient pas éligible par simple clic.

La validation technique est déclenchée par `POST /api/bersa-corpus-document-quarantine?action=validate`. Elle vérifie le document et son original, les empreintes, les chemins de stockage et les seuils d'extraction. Une preuve de licence ou une décision juridique n'est pas exigée par cette fonction.

## 3. Préparer le fichier JSONL

Un fichier JSONL contient un objet JSON par ligne non vide. Chaque enregistrement doit correspondre exactement à un document privé de la quarantaine.

Champs requis :
- `id` : identifiant stable et unique ;
- `title` : titre du document ;
- `text` : texte exact extrait et conservé en quarantaine ;
- `language` : langue, par exemple `fr` ou `en` ;
- `sourceUrl` : URL HTTPS canonique réellement enregistrée ;
- `candidateId` : empreinte SHA-256 du candidat ;
- `quarantineDocumentId` : UUID du document de quarantaine ;
- `attribution` : auteur ou organisme et référence bibliographique, lorsque disponibles.

Champs facultatifs : `authorization`, `includeInTraining`, `rightsReview`, `publicationDate`, `doi`, `abstract`, `format`, `pageCount`, `wordCount`, `paragraphCount`, `metadataText`, `warnings`. Les champs d'autorisation hérités peuvent être conservés pour la traçabilité ; ils ne constituent pas une condition d'admission.

Le serveur compare l'identifiant du document, le candidat, le dossier, l'URL et le texte JSONL avec le document privé stocké. Il relit le contenu de Supabase Storage et recalcule SHA-256. Un texte modifié ou une URL qui ne correspond pas à la source enregistrée est rejeté.

## 4. Importer dans Supabase

L'import s'effectue depuis le Laboratoire BERSA via `POST /api/bersa-corpus-import`.

- Session Supabase valide et compte opérateur autorisé.
- Un des dix dossiers techniques connus.
- Identifiant de corpus stable et commun aux dossiers de la même génération.
- 5 Mio maximum par requête, 1 000 lignes non vides maximum.
- Chaque document doit déjà être techniquement validé dans la quarantaine privée.
- Les lots, manifestes et empreintes sont enregistrés dans Supabase Storage privé sous `corpora/<corpusId>/...`.
- Le rapport distingue les documents acceptés, rejetés, déjà présents et les doublons.
- L'import ne démarre jamais l'entraînement.

Les documents ne doivent pas être ajoutés manuellement une seconde fois lorsqu'ils sont déjà conservés dans la quarantaine. Utiliser l'identifiant du document et le même `corpusId` pour reprendre une génération interrompue.

## 5. Préflight et premier entraînement

Le workflow manuel `.github/workflows/bersa-corpus-readiness.yml` contrôle le corpus persistant sans allouer les poids du modèle. Il vérifie notamment :
- l'intégrité du manifeste et de chaque lot ;
- la provenance, la cohérence des dossiers et les langues requises ;
- les partitions train, validation et test ;
- la préparation du tokenizer MICRO ;
- le nombre réel d'exemples de prédiction du prochain token générés par dossier.

Le pilote BERSA-MICRO exige actuellement au moins 1 000 exemples d'entraînement par dossier, soit 10 000 au total, en plus des partitions de validation et de test. Un corpus de quelques documents peut donc être correctement importé sans être encore suffisant pour entraîner le modèle.

Le workflow `.github/workflows/bersa-supabase-micro-training.yml` est manuel. Il utilise un runner temporaire et écrit le corpus, les checkpoints, le tokenizer, les poids et les rapports dans le stockage privé Supabase. Il n'active pas automatiquement le modèle candidat.

## 6. Contrôles et sécurité

- Ne jamais enregistrer les secrets Supabase dans GitHub, le navigateur ou un fichier JSONL.
- Ne jamais marquer un document éligible si son original ou son texte ne peut pas être vérifié.
- Ne jamais transformer une page de protection, un extrait de moteur de recherche ou un résumé très court en document intégral.
- Ne jamais compter les lignes JSONL comme des documents ni les documents comme des exemples d'entraînement.
- Les conversations privées, les fichiers personnels et les travaux d'utilisateurs restent exclus sauf consentement explicite et traitement approprié.
- Les informations d'auteur, de source et d'attribution disponibles doivent être conservées. L'absence d'un champ facultatif ne doit pas conduire à inventer une donnée.
