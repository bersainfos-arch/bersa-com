# Premier entraînement BERSA-LM — procédure opératoire

**Branche de travail :** `icon-512.png`  
**État :** prêt côté procédure ; aucun corpus réel ni hôte de calcul n'est actuellement confirmé.

Ce document distingue le pilote technique du véritable entraînement scientifique. Une CI verte ne constitue pas un entraînement réel.

## 1. Préparer les données

L'entrée attendue est un flux JSONL UTF-8, un objet JSON par ligne. Champs minimaux :

```json
{
  "id": "identifiant-stable-du-document",
  "title": "Titre exact",
  "text": "Texte dont la réutilisation pour entraîner le modèle est autorisée",
  "language": "fr",
  "authorization": "cc-by",
  "includeInTraining": true,
  "attribution": "Auteur, titre et source",
  "sourceUrl": "https://exemple.org/document",
  "candidateId": "SHA-256 du dossier suivi d'un saut de ligne et de l'URL canonique"
}
```

Ce bloc est un schéma illustratif, pas une source approuvée. Ne pas le charger tel quel.

Dossiers admis : `general`, `education`, `science`, `mathematics`, `law-governance`, `history-culture`, `technology`, `economy-development`, `health`, `environment`.

## 2. Conditions de droit — blocage obligatoire

Avant l'import, chaque source doit être inscrite au registre PostgreSQL de revue humaine. La décision doit confirmer la licence exacte, l'attribution, le droit d'entraînement, l'usage commercial et les adaptations/œuvres dérivées. L'URL publique ou le téléchargement gratuit ne valent pas autorisation.

Le champ `candidateId` est le SHA-256 hexadécimal de :

```text
<dossierId>\n<URL canonique>
```

L'URL canonique suit la normalisation du module `reviewed-corpus-preparation.ts` : HTTP(S) public, sans identifiants, fragment ni paramètres de suivi, hôte en minuscules, paramètres triés.

Les documents personnels, conversations privées, mémoires, thèses ou fichiers d'utilisateurs sont exclus sans autorisation explicite et vérifiable couvrant précisément l'entraînement. Les licences inconnues, NC ou ND restent exclues tant que l'analyse juridique ne confirme pas les droits requis.

## 3. Import et admission

Le point d'entrée serveur `ingestBersaDossierJsonlToPrivateFilesystem` :
- lit le JSONL en flux ;
- consulte le registre de droits de confiance côté serveur ;
- rejette les enregistrements incomplets ou non autorisés ;
- élimine les doublons ;
- écrit des lots avec empreintes dans le stockage privé.

Le chemin d'entraînement `trainBersaAdaptivelyOnMeasuredPrivateHost` :
- relit et audite le manifeste et les lots ;
- revalide les décisions de droits avant chaque époque ;
- mesure la RAM, le disque et les ressources réelles de l'hôte ;
- sélectionne le profil le plus grand qui passe le prévol ;
- sépare les partitions entraînement, validation et test ;
- conserve les checkpoints et produit un rapport de candidat.

Aucun paramètre de capacité ne doit être inventé ou copié depuis un autre appareil. La mesure doit être effectuée sur l'hôte qui exécutera réellement l'entraînement.

## 4. Pilote MICRO

Le pilote doit utiliser un corpus réduit mais réel, autorisé et représentatif des langues/dossiers ciblés. Il doit vérifier :
1. admission et empreintes des données ;
2. prévol matériel réussi sur l'hôte ;
3. au moins une époque achevée et checkpoint durable ;
4. reprise après interruption ;
5. métriques de validation et test tenu à l'écart ;
6. rapport de candidat avec empreinte du corpus ;
7. revue humaine indépendante avant toute promotion.

BERSA-MICRO est une architecture expérimentale créée de zéro. Sa réussite ne prouve pas qu'elle possède les connaissances, la qualité ou les performances d'un assistant généraliste.

## 5. Conditions matérielles et secrets

L'hôte doit être un processus Node/Bun contrôlé par BERSA, avec un volume privé persistant, une RAM mesurée suffisante, un espace disque libre suffisant et un accès sécurisé au registre Supabase.

Variables serveur nécessaires selon les composants :
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` — secret serveur uniquement, jamais dans le navigateur ou une variable `VITE_*`
- `BERSA_MODEL_ARTIFACTS_DIR`
- `BERSA_NATIVE_COMPUTE_INTERNAL_TOKEN` — secret fort d'au moins 32 caractères

GitHub conserve le code ; Supabase peut conserver les métadonnées et artefacts selon les quotas ; ni l'un ni l'autre ne fournit automatiquement la puissance de calcul. Un téléphone Android et son espace disque ne remplacent pas un hôte de calcul compatible.

## 6. Arrêt sûr et publication

En cas d'échec de prévol, de droit révoqué, de manifeste modifié, de stockage insuffisant ou de mémoire insuffisante : arrêter sans initialiser ou poursuivre le modèle.

Un entraînement réussi crée seulement un candidat immuable. L'activation est une décision distincte, après revue du rapport, vérification des artefacts et tests d'inférence. Ne jamais activer automatiquement un candidat.

## État de départ

Au moment de la rédaction :
- pipeline logiciel et tests synthétiques présents ;
- pas de corpus réel déclaré approuvé ;
- pas d'hôte privé de calcul confirmé ;
- pas de poids issus d'un entraînement réel ;
- pas de version BERSA-LM réelle active.

**Le premier entraînement réel ne peut commencer qu'après réception d'un corpus autorisé et disponibilité d'un hôte dont les ressources ont été mesurées.**
