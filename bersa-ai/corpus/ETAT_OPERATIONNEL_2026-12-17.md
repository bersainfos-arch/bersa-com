# État opérationnel BERSA-LM — 17 décembre 2026

## Modifications techniques enregistrées

Branche : `icon-512.png`

Dernier commit contrôlé : `219d75765bda800c29392fafbe328f24f9f42b0c`

Le laboratoire technique déjà présent dans BERSA AI a été amélioré sans remplacer l'application :
- distinction explicite entre session absente, compte connecté mais non autorisé, et service indisponible ;
- affichage de l'identifiant Supabase du compte connecté lorsqu'il manque l'autorisation opérateur ;
- bouton de copie de cet identifiant ;
- instructions pour renseigner la variable Worker `BERSA_TRAINING_OPERATOR_USER_IDS` ;
- réinitialisation de la sélection des sources lorsque le dossier change, afin d'éviter d'envoyer un identifiant de candidat avec le mauvais dossier.

Accès dans l'application : BERSA AI → menu → Tests techniques.

## Vérifications CI et production

- CI du commit : réussie — https://github.com/bersainfos-arch/bersa-com/actions/runs/49982258288
- Surveillance de production : réussie — https://github.com/bersainfos-arch/bersa-com/actions/runs/49982258289
- Le contrôle de production vérifie les routes de conversation, de recherche, de revue des sources et d'import du corpus.
- La génération réelle du modèle privé n'est pas déclarée réussie : le contrôle précédent indiquait que le serveur privé n'était pas configuré, et le test de génération a été ignoré lorsque cette configuration manquait.

## État Supabase vérifié

Projet : `bersa-com` (`ccjpusegbsguqczyinuu`), état `ACTIVE_HEALTHY`.

| Élément | État |
|---|---:|
| Candidats de sources découverts | 262 |
| Candidats éligibles à l'entraînement | 0 |
| Décisions de revue juridique | 0 |
| Objets dans `bersa-lm-storage` | 0 |
| Versions de modèle enregistrées | 0 |

Aucune source n'a été approuvée automatiquement. Les notices bibliographiques ne constituent pas des textes intégraux ni une preuve de droits.

## Vérification juridique d'un candidat OpenStax

Le candidat de catalogue OpenStax présent dans le dossier mathématiques est une page de catalogue, pas un livre identifié ni un fichier de texte intégral. La politique officielle OpenStax indique que ses manuels sont en règle générale sous CC BY-NC-SA 4.0 et interdit l'usage commercial sans autorisation distincte :
- https://help.openstax.org/s/article/Openstax-textbook-licensing-and-customization
- https://help.openstax.org/s/article/Commercial-use-under-the-Creative-Commons-License

Conséquence : ne pas importer ce candidat dans le corpus commercial BERSA-LM sans autorisation commerciale écrite adaptée au titre concerné.

Pour arXiv, la licence de métadonnées CC0 ne s'étend pas automatiquement au texte intégral des articles. La licence de chaque article et de chaque version doit être vérifiée individuellement :
- https://github.com/arXiv/arxiv-docs/blob/develop/source/help/license/index.md

## Étapes bloquantes avant entraînement

1. Déployer la dernière version du dépôt sur le Worker de production si le déploiement GitHub→Cloudflare n'est pas automatique.
2. Ouvrir BERSA AI → Tests techniques, se connecter au compte opérateur voulu et copier son identifiant.
3. Ajouter cet identifiant dans la variable texte du Worker `BERSA_TRAINING_OPERATOR_USER_IDS`, puis redéployer le Worker.
4. Recharger le laboratoire et vérifier que l'accès opérateur est accordé.
5. Examiner les licences et preuves de chaque source exacte ; enregistrer les décisions humaines réelles dans le registre append-only.
6. Acquérir les textes intégraux autorisés, les préparer en JSONL, puis les importer dans le stockage privé.
7. Atteindre les seuils de préparation : au moins 1 000 exemples par dossier et 10 000 au total, avec séparation train/validation/test et contrôle des droits.
8. Lancer le pilote MICRO seulement après réussite du préflight et confirmation des droits.
9. Mesurer la qualité, la latence et la stabilité ; ensuite seulement planifier le modèle cible BERSA-LM-110M et son hébergement.
10. N'activer aucun modèle candidat automatiquement en production.

## Limites et précautions

Le contrôle de capacité du runner GitHub a montré que le profil BERSA-LM-110M passe les vérifications mémoire et disque sur le runner temporaire, mais il n'a pas validé les performances soutenues CPU/GPU. Ce résultat n'est ni un entraînement réalisé ni une preuve que l'environnement de production est prêt.

Les avertissements de sécurité Supabase concernant certaines fonctions SECURITY DEFINER déjà présentes dans le projet ont été relevés. Ils n'ont pas été modifiés dans cette étape afin de ne pas changer les droits des fonctions existantes sans audit fonctionnel dédié.
