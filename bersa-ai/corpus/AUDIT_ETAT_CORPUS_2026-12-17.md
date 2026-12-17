# BERSA-LM — audit du corpus au 17 décembre 2026

**Branche :** `icon-512.png`  
**Projet Supabase :** `bersa-com` (`ccjpusegbsguqczyinuu`)  
**Nature :** constat en lecture seule ; aucune donnée n'a été modifiée.

## 1. État observé dans Supabase

| Indicateur | Valeur |
|---|---:|
| Notices candidates | 262 |
| Dossiers représentés | 10/10 |
| Candidats marqués éligibles à l'entraînement | 0 |
| Décisions dans le registre des droits | 0 |
| Objets dans le bucket privé `bersa-lm-storage` | 0 |
| Versions de modèle | 0 |
| Enregistrements dans le registre de modèles | 0 |

Les 262 notices sont des métadonnées de découverte. Elles ne constituent pas des documents intégraux et ne prouvent aucune autorisation d'entraînement.

## 2. Répartition par dossier

| Dossier | Notices | Extraits de moins de 80 caractères |
|---|---:|---:|
| general | 24 | 10 |
| education | 25 | 11 |
| science | 28 | 8 |
| mathematics | 30 | 11 |
| law-governance | 32 | 12 |
| history-culture | 33 | 18 |
| technology | 22 | 9 |
| economy-development | 24 | 9 |
| health | 23 | 7 |
| environment | 21 | 6 |
| **Total** | **262** | **101** |

## 3. Conséquence

Le prérequis d'entraînement n'est pas satisfait. Aucun entraînement MICRO ou BERSA-LM ne doit être lancé à ce stade. Il manque les textes autorisés, les preuves de droits, les décisions humaines et les lots importés.

## 4. Procédure à suivre

1. Sélectionner les notices dont le document et l'URL canonique peuvent être vérifiés.
2. Examiner le document exact et la licence applicable, y compris les éléments tiers.
3. Faire enregistrer une décision humaine traçable dans le registre append-only.
4. Ne télécharger le texte intégral qu'après décision favorable et dans le cadre des droits vérifiés.
5. Contrôler l'intégrité, la langue, la qualité, les doublons et l'attribution.
6. Importer les lots par le flux opérateur documenté ; le serveur doit relire le registre des droits.
7. Exécuter le préflight corpus et vérifier le nombre réel d'exemples tokenisés : au moins 1 000 par dossier et 10 000 au total.
8. Ne lancer le MICRO que lorsque le préflight réussit et qu'une confirmation humaine est donnée.

## 5. Règles impératives

- Ne pas convertir les extraits de recherche en corpus d'entraînement.
- Ne pas déduire une licence d'une simple présence dans OpenAlex, Crossref, arXiv, Open Library ou un index Open Access.
- Ne pas approuver automatiquement une source.
- Ne pas inventer une preuve, un réviseur, une licence ou une attribution.
- Conserver les textes, lots, manifestes et poids dans le stockage privé ; ne pas les committer dans Git.
- Ne pas remplacer le moteur BERSA actuellement utilisé avant évaluation et activation contrôlée d'un modèle candidat.

## 6. État de réalisation

**Infrastructure et registres :** présents et vérifiés.  
**Corpus intégral juridiquement validé :** non constitué.  
**Exemples d'entraînement :** 0 validé à ce jour.  
**Entraînement réel :** non démarré.

Ce rapport consigne l'état vérifié au 17 décembre 2026. Il devra être actualisé après chaque acquisition et chaque préflight.
