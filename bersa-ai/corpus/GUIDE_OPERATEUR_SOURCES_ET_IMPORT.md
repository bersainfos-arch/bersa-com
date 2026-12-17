# BERSA-LM — guide opérateur pour constituer et importer les sources

Ce guide décrit le chemin réellement implémenté dans la branche `icon-512.png`. Il ne remplace pas la revue humaine et ne lance aucun entraînement.

## 1. Découvrir les sources candidates

Le script `bersa-ai/scripts/discover-all-dossiers-to-supabase.ts` utilise les profils de recherche des dix dossiers et synchronise des notices candidates dans Supabase PostgreSQL.

Il enregistre uniquement :
- titre, URL canonique, fournisseur et extrait court ;
- identifiant SHA-256 du candidat ;
- dates de découverte et nombre de redécouvertes ;
- statut de candidat non évalué.

Il ne télécharge pas le texte intégral et n'autorise aucune source à l'entraînement. Les résultats doivent rester en attente tant qu'une personne n'a pas consulté le document et sa preuve de droits.

Commande du dépôt : `bun run bersa:corpus:discover-all-supabase`. Elle exige les secrets Supabase côté serveur et peut être lancée depuis un environnement de calcul autorisé. Le workflow correspondant doit être déclenché manuellement si l'on passe par GitHub Actions.

## 2. Examiner une notice

Pour chaque dossier, l'interface opérateur interroge `GET /api/bersa-corpus-review?dossierId=<ID>&limit=100`. Elle nécessite :
- une session Supabase valide ;
- un UUID utilisateur inscrit dans `BERSA_TRAINING_OPERATOR_USER_IDS` sur le Worker ;
- les migrations du registre de sources et du registre append-only des droits déjà appliquées.

Pour chaque candidat :
1. ouvrir l'URL canonique et vérifier que le document existe et correspond au titre ;
2. lire le texte intégral, pas seulement l'extrait du moteur de recherche ;
3. retrouver la licence exacte ou l'autorisation écrite et conserver son URL de preuve ;
4. vérifier séparément reproduction/extraction, adaptation, entraînement, attribution, usage commercial, droits dérivés et restrictions territoriales ;
5. vérifier le contenu scientifique, la date, les auteurs, les références et les éventuelles corrections ;
6. enregistrer une décision `approved`, `rejected` ou `revoked` avec l'identifiant de candidat exact.

Une décision approuvée exige une autorisation reconnue et les confirmations d'usage commercial et dérivé. Le réviseur est identifié par l'UUID de sa session : ne jamais renseigner un faux réviseur. Une licence qui autorise la lecture ou le téléchargement ne suffit pas à prouver tous les usages requis.

## 3. Extraction et quarantaine des documents intégraux

Après l'examen humain et uniquement si la dernière décision est `approved`, le Laboratoire technique permet de conserver le contenu original vérifié dans la quarantaine privée BERSA.

- Sélectionner le candidat exact et ouvrir son URL originale.
- Vérifier que le document consulté correspond au candidat et à la preuve de droits enregistrée.
- Copier le contenu HTML, XML scientifique (JATS/TEI) ou texte brut réellement obtenu depuis la source autorisée.
- Dans le panneau « Document intégral — quarantaine privée », choisir le format, coller le contenu et lancer « Extraire et conserver en quarantaine ».
- Limite actuelle : 2 Mio de contenu source par requête ; l'extraction texte est plafonnée à 500 000 caractères.
- Le serveur revérifie la décision de droits, le candidat, l'URL HTTPS et l'accès opérateur ; il calcule une empreinte SHA-256 et écrit le texte dans le bucket privé `bersa-lm-storage`.
- Le registre PostgreSQL conserve les métadonnées et le chemin de stockage. Le texte reste en quarantaine et `trainingEligible=false`.

Cette fonction ne télécharge pas automatiquement les pages Web et ne traite pas encore les PDF binaires. Les PDF nécessitent un flux d'import binaire dédié. La quarantaine ne vaut pas admission au dataset et ne déclenche jamais l'entraînement. Si une décision est révoquée, le document doit être exclu de toute admission ultérieure.

## 4. Format JSONL exigé à l'import

Un fichier JSONL contient un objet JSON par ligne non vide. Champs attendus :

| Champ | Type | Règle |
|---|---|---|
| `id` | chaîne | Identifiant unique, stable, au plus 200 caractères |
| `title` | chaîne | Titre fidèle, au plus 300 caractères |
| `text` | chaîne | Texte intégral ou extrait autorisé, minimum 40 caractères après normalisation |
| `language` | chaîne | Code, par exemple `fr` ou `en` |
| `authorization` | chaîne | `public-domain`, `cc0`, `cc-by`, `cc-by-sa` ou `explicit-permission` |
| `includeInTraining` | booléen | Doit être explicitement `true` |
| `sourceUrl` | chaîne | URL canonique de la source réellement examinée |
| `candidateId` | chaîne | SHA-256 exact du candidat enregistré dans le registre |
| `attribution` | chaîne | Auteur/organisme, titre et attribution exigée |

Le client ne transmet pas de champ `rightsReview` : le serveur le relit dans le registre PostgreSQL. N'essayez pas de fabriquer cette preuve dans le JSONL.

### Calcul de l'identifiant candidat

Le registre calcule le candidat avec les octets UTF-8 de :

```text
<dossierId>\n<URL canonique>
```

puis SHA-256 en hexadécimal minuscule sur 64 caractères. L'URL est normalisée (fragment retiré, paramètres de suivi supprimés, hôte en minuscules, paramètres triés). Utiliser le `candidateId` retourné par le registre plutôt que le recalculer à la main.

### Exemple de structure — non importable tant que les valeurs sont des placeholders

```json
{
  "id": "source-identifiant-interne-unique",
  "title": "Titre exact du document vérifié",
  "text": "Texte réellement extrait du document, après contrôle de qualité et dans les limites de l'autorisation.",
  "language": "fr",
  "authorization": "cc-by",
  "includeInTraining": true,
  "sourceUrl": "https://exemple.org/document",
  "candidateId": "REMPLACER_PAR_LE_SHA256_RETOURNE_PAR_LE_REGISTRE",
  "attribution": "Auteur ou organisme, titre, année, attribution imposée"
}
```

Ne jamais envoyer cet exemple tel quel : l'URL, l'identifiant et le texte sont illustratifs.

## 5. Import dans le stockage privé Supabase

L'import se fait depuis le Laboratoire technique BERSA avec une session opérateur autorisée :
- endpoint : `POST /api/bersa-corpus-import` ;
- identifiant de dossier : l'un des dix identifiants techniques listés dans `README.md` ;
- identifiant de corpus : le même identifiant stable pour les dix dossiers d'une même génération ;
- taille : 5 Mio maximum par requête ;
- lignes non vides : 1 000 maximum par requête ;
- le serveur re-vérifie chaque décision de droits avant persistance.

Le bucket privé est sélectionné par `BERSA_AI_STORAGE_BUCKET` (valeur attendue : `bersa-lm-storage`). Le texte et les manifestes sont écrits dans Supabase Storage sous le préfixe logique `corpora/<corpusId>/...`. Les décisions et notices restent dans PostgreSQL.

Le rapport d'import distingue les lignes traitées, les acceptations, les rejets, les doublons et les lots. Seuls les documents acceptés comptent pour la préparation du dataset.

## 6. Préflight et entraînement

Une fois les dix dossiers importés, lancer le workflow manuel `.github/workflows/bersa-corpus-readiness.yml` avec l'identifiant exact du corpus. Le contrôle doit :
- lire le manifeste et les lots du bucket privé ;
- revalider les droits actuels de chaque source ;
- vérifier les dix dossiers et le français requis ;
- préparer le tokenizer MICRO et compter les exemples de prédiction du prochain token réellement générés ;
- exiger au moins 1 000 exemples d'entraînement par dossier, soit 10 000 au total.

Ce préflight est en lecture seule : aucun poids n'est alloué et aucun entraînement n'est démarré. Si une seule condition échoue, corriger les sources/imports puis relancer le contrôle. Le workflow MICRO n'est déclenché qu'après un préflight réussi et une confirmation humaine.

## 7. Limites et sécurité

- Ne pas mettre les textes, JSONL, secrets, données personnelles, poids ou checkpoints dans GitHub.
- Ne pas approuver automatiquement les candidats découverts.
- Ne pas inventer de licence, de preuve, de reviewer, d'auteur, de date ou de source.
- Ne pas confondre 10 000 lignes JSONL, 10 000 documents et 10 000 exemples de prédiction du prochain token.
- L'import ne démarre jamais l'entraînement ; le préflight non plus.
