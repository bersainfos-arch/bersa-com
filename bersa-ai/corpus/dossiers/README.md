# Corpus documentaire BERSA-LM — organisation des dix dossiers

Cette arborescence décrit les dix domaines requis pour constituer le corpus. Les fichiers README de chaque dossier précisent les thèmes, les contrôles et l'identifiant technique attendu par le pipeline.

| Dossier | Identifiant technique | Cible minimale |
|---|---|---:|
| 01 Général et raisonnement | `general` | 1 000 exemples d'entraînement |
| 02 Éducation | `education` | 1 000 |
| 03 Sciences | `science` | 1 000 |
| 04 Mathématiques | `mathematics` | 1 000 |
| 05 Droit et gouvernance | `law-governance` | 1 000 |
| 06 Histoire et cultures | `history-culture` | 1 000 |
| 07 Technologies et numérique | `technology` | 1 000 |
| 08 Économie et développement | `economy-development` | 1 000 |
| 09 Santé | `health` | 1 000 |
| 10 Environnement et agriculture | `environment` | 1 000 |
| **Total** | | **10 000** |

## Où placer chaque élément

- **GitHub** : code, instructions, schémas, critères de qualité et documentation de collecte. Cette arborescence est la documentation de préparation.
- **Supabase PostgreSQL** : notices de sources, décisions humaines de droits et registre de revue.
- **Supabase Storage** : textes documentaires techniquement validés, lots JSONL, manifestes, empreintes et résultats d'entraînement dans le bucket privé existant `bersa-lm-storage` (par défaut ; `BERSA_AI_STORAGE_BUCKET` peut le remplacer).

Ne pas déposer les textes intégraux, les données privées, les poids ou les checkpoints dans GitHub. Le modèle de fiche `MODELE_FICHE_SOURCE.md` doit être rempli et vérifié avant toute admission.

## Important : ce qui n'est pas encore constitué

La création de cette arborescence ne signifie pas que 10 000 exemples existent déjà. Les 1 000 exemples par dossier doivent être **calculés à partir de documents réels, vérifiés, traçables et admis** par le pipeline BERSA. Les textes artificiels de remplissage, références inventées et licences supposées sont exclus. Les candidats découverts sur le Web restent en attente jusqu'à une décision humaine enregistrée dans Supabase.

## Prochaine séquence technique

1. Vérifier/appliquer explicitement les migrations Supabase nécessaires et le bucket privé.
2. Découvrir des sources candidates pour chaque dossier.
3. Examiner humainement les droits, l'exactitude et la pertinence de chaque source.
4. Extraire/préparer les textes approuvés et importer les lots JSONL sous un même identifiant de corpus.
5. Exécuter le préflight qui compte réellement les exemples générés par dossier.
6. Lancer seulement ensuite le pilote BERSA-MICRO, puis évaluer ses résultats.

## Guide de constitution réelle du corpus

Consulter [le guide opérateur des sources et de l'import JSONL](../GUIDE_OPERATEUR_SOURCES_ET_IMPORT.md) avant toute collecte, revue de droits ou import vers Supabase.
