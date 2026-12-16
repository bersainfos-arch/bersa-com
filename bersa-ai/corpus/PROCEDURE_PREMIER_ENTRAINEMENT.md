# BERSA-LM — procédure opératoire du premier entraînement réel

Branche : `icon-512.png`.

## Principe

GitHub héberge les scripts et les instructions. GitHub Actions peut exécuter les tâches sur un runner temporaire. Les poids, checkpoints, manifestes et rapports doivent être écrits dans un stockage privé durable avant la fin du job : le disque du runner hébergé est éphémère.

Un préflight n'est pas un entraînement. Une estimation de mémoire ne prouve ni le débit pratique ni la qualité du modèle.

## Ordre obligatoire

1. Lancer `.github/workflows/bersa-corpus-discovery.yml`. Ce workflow ne collecte que des métadonnées Crossref. L'artefact `bersa-crossref-rights-pending` est une liste de candidats, jamais un corpus.
2. Pour chaque publication, un réviseur humain vérifie le texte intégral, la licence applicable, les droits de reproduction, d'adaptation, d'extraction et d'entraînement, les usages commerciaux éventuels et la juridiction. Une URL de licence dans Crossref n'est qu'un indice.
3. Inscrire chaque décision dans le registre privé PostgreSQL/Supabase des droits BERSA : preuve consultable, réviseur, date, dossier, autorisation et confirmations requises. Aucune approbation automatique par métadonnées.
4. Préparer uniquement les textes approuvés. Conserver URL source canonique, attribution, langue, dossier et référence de décision. Calculer les empreintes SHA-256 et créer le manifeste persistant.
5. Exécuter l'audit d'admission. Chaque lot doit être intègre et ses preuves doivent correspondre au registre actuel, sans révocation.
6. Mesurer mémoire, CPU, disque et tokenizer sur la machine qui exécutera effectivement l'entraînement.
7. Appeler exclusivement le chemin serveur contrôlé `trainAndRegisterBersaCandidateOnMeasuredPrivateHost`. Il refait les contrôles de droits, entraîne sur train, contrôle validation/test, exporte les checkpoints et enregistre un candidat immuable inactif.
8. Soumettre le rapport à une évaluation indépendante. Promotion et activation restent des décisions distinctes.

## Configuration de l'hôte privé

Le service existant attend notamment :

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (serveur uniquement)
- `BERSA_MODEL_ARTIFACTS_DIR` (volume privé persistant)
- `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` (secret aléatoire d'au moins 32 caractères)
- `BERSA_AI_BASE_URL` et `BERSA_AI_INTERNAL_TOKEN` si le raccordement applicatif est activé.

Ne jamais committer ces secrets, les placer dans `VITE_*`, les écrire dans les logs ou les publier dans les artefacts. Ne pas donner une clé service-role à un runner public ou non maîtrisé.

## Limites du runner GitHub hébergé

Le préflight CI précédent a mesuré un runner temporaire avec 4 cœurs et environ 15,6 Go de mémoire libre à cet instant. Il a estimé que le profil 110M passait les contrôles mémoire/disque, mais le débit CPU/GPU n'était pas mesuré. Le dossier `runner.temp` disparaît à la fin du job : ce n'est pas un serveur permanent ni un stockage de modèles.

Pour un entraînement réel, utiliser un hôte privé contrôlé avec volume persistant et réseau privé vers Supabase. Un runner temporaire ne peut être envisagé qu'avec accès de courte durée, export sécurisé des artefacts vers le stockage privé et validation préalable des limites de durée, mémoire et coût.

## Conditions d'arrêt

Échouer sans initialiser les poids si le corpus n'est pas admis, si une preuve manque ou a changé, si un droit est révoqué, si l'empreinte ne correspond pas, si les ressources sont insuffisantes ou si le stockage persistant manque.

Aucun document personnel, chat privé ou mémoire utilisateur n'est utilisé sans consentement explicite et preuve conservée.

## État au 16 décembre 2026

- Le test BERSA-MICRO synthétique a démontré le chemin d'entraînement sur deux exemples artificiels.
- Crossref ne fournit ici que des métadonnées et des candidats en attente de validation.
- Aucun corpus scientifique réel n'est confirmé comme admis.
- Aucun entraînement sur corpus scientifique réel n'est confirmé comme exécuté.
- La CI du commit courant doit être verte avant de considérer les changements validés.
