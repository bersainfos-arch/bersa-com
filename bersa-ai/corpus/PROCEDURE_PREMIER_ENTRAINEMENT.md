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

## 10. Contrat d'exécution vérifié dans le code

Cette section fixe les paramètres réellement attendus par les fonctions serveur ; elle évite de lancer un entraînement avec un exemple incomplet.

### Import JSONL

Le point d'entrée est `ingestBersaDossierJsonlToPrivateFilesystem(dossierId, chunks, options)`, dans `model/filesystem-dossier-jsonl-ingestion.server.ts`. `chunks` doit être un `AsyncIterable<string>` (fragments UTF-8 décodés progressivement), et `options` doit notamment fournir :

- `storage: { prefix, corpusId }` : espace de stockage neuf et stable pour cette importation ;
- `recordsPerBatch` : taille bornée des lots ;
- `maxTotalRecords` et `maxLineCharacters` : limites de lecture ;
- `requireSourceUrl: true` : conserver l'exigence de provenance ;
- `maximumCharactersPerRecord` : limite de taille des textes.

Le parseur accepte aussi des options de format JSONL définies dans `dossier-jsonl.ts`. Chaque ligne non vide doit être un enregistrement valide. L'import renvoie un manifeste, le nombre de lots, les enregistrements acceptés/rejetés et les doublons. **Ne pas considérer le nombre de lignes lues comme le nombre de textes admis** : contrôler le rapport et le manifeste.

### Entraînement et publication du candidat

Le point d'entrée complet est `trainAndRegisterBersaCandidateOnMeasuredPrivateHost(options)`, dans `model/filesystem-stored-corpus-training.server.ts`. Il attend notamment :

- `storage: { prefix, corpusId }` identique à celui de l'import ;
- les seuils d'admission du corpus (minimums entraînement/validation/test, et langues/dossiers exigés) ;
- `training: { epochs, maximumTrainingExamplesPerEpoch, checkpointPrefix }`, avec un préfixe de checkpoint neuf ;
- `requiredDiskBytes` et `maximumTokenizerBytes`, bornes positives et prudentes ;
- `candidate: { versionId, artifactPrefix }`, identifiants sûrs et jamais utilisés auparavant.

Le profil du modèle n'est pas fourni par l'appelant : le système mesure la RAM libre, le disque et les ressources du processus sur l'hôte, puis choisit le plus grand profil qui satisfait les contrôles. Si aucun profil ne passe, l'opération s'arrête avant l'initialisation des poids. Le corpus doit réussir l'admission et la revalidation des droits avant les époques ; les checkpoints sont persistés, puis le rapport et les artefacts du candidat sont enregistrés. La fonction renvoie `activationRequired: true` : **elle n'active jamais le modèle**.

### Contrôles avant toute exécution

1. Confirmer que l'importation concerne un corpus dédié, approuvé et non déjà utilisé ; ne jamais réutiliser le même `corpusId` pour une nouvelle importation.
2. Comparer les totaux acceptés/rejetés avec les sources et examiner chaque rejet.
3. Vérifier que les partitions train, validation et test contiennent chacune des exemples suffisants et non dupliqués ; le code refuse les fuites entre partitions.
4. Vérifier la mesure réelle de l'hôte, le volume persistant et les réserves disque/mémoire.
5. Utiliser un `versionId`, un `artifactPrefix` et un `checkpointPrefix` neufs.
6. Après entraînement, examiner le rapport et les métriques par langue/dossier, puis faire une revue indépendante. L'enregistrement d'un candidat n'est pas une activation.

Les wrappers sont serveur uniquement. Ils dépendent du registre de droits PostgreSQL, du répertoire privé `BERSA_MODEL_ARTIFACTS_DIR` et des secrets du processus Node/Bun. Ils ne sont pas appelables depuis le navigateur, GitHub Pages, ni directement depuis le téléphone sans hôte compatible. Une CI GitHub ne doit pas être utilisée comme hôte persistant de production.

## 11. Précision indispensable : validation préalable de chaque source

L'inspection du parseur et du registre de droits confirme un prérequis supplémentaire : **un fichier JSONL ne peut pas s'autoriser lui-même à entrer dans le corpus**.

Chaque ligne doit être un objet JSON comportant au minimum :

- `id`, `title`, `text`, `language` ;
- `authorization` et `includeInTraining: true` ;
- `sourceUrl`, qui doit être une URL HTTP(S) traçable ;
- `candidateId`, soit une empreinte SHA-256 de la chaîne `dossierId + "\n" + URL canonique`.

La source correspondante doit déjà avoir fait l'objet d'une décision humaine dans le registre PostgreSQL BERSA. Cette décision doit confirmer l'autorisation de reproduction pour l'entraînement, l'usage commercial et les œuvres dérivées. Le pipeline récupère lui-même cette décision depuis le registre serveur ; le JSONL ne peut pas fournir ou remplacer la preuve. Une URL publique, une licence supposée ou la simple mention `public-domain` dans le fichier ne suffisent pas.

Exemple de structure indicative (valeurs fictives, non admissibles à l'entraînement) :

```json
{"id":"exemple-001","title":"Titre de démonstration","text":"Texte de démonstration suffisamment long pour illustrer le format, sans constituer une source réelle.","language":"fr","authorization":"cc-by","includeInTraining":true,"sourceUrl":"https://example.org/document","candidateId":"<64 caractères hexadécimaux SHA-256 calculés par le pipeline>","attribution":"Attribution exacte exigée par la licence"}
```

Ne pas copier cet exemple comme corpus : `example.org` et l'empreinte fictive ne constituent pas une approbation. Avant de préparer le JSONL, la source doit être enregistrée et approuvée dans le registre de droits. Les catégories `unknown`, `restricted` et `user-authorized` ne permettent pas de contourner cette vérification ; le pipeline actuel refuse notamment les consentements utilisateur dont la preuve n'est pas conservée et vérifiable dans le registre.

## 12. Préparation Supabase : ordre des migrations et sécurité

Le code du premier entraînement dépend de plusieurs objets PostgreSQL distincts. Avant de déclarer le registre opérationnel, vérifier dans l'historique Supabase que les migrations suivantes ont été appliquées avec succès, dans l'ordre :

1. `0021_bersa_ai_transactional_model_registry.sql` : registre des versions candidates, validation et pointeur du modèle actif ;
2. `0022_bersa_ai_transactional_source_registry.sql` : registre des candidats sources (métadonnées de provenance, pas le texte intégral) ;
3. `0023_bersa_ai_source_rights_review_ledger.sql` : journal append-only des décisions humaines de droits.

La migration 0023 référence la table créée par 0022. Ne pas appliquer uniquement 0023. Ne pas supposer que ces migrations sont déjà installées : leur état doit être contrôlé dans Supabase. **Aucune migration n'est appliquée par cette procédure.**

Après application autorisée et vérifiée, contrôler que :
- les tables ont RLS activé et n'accordent aucun accès direct à `anon` ou `authenticated` ;
- les fonctions RPC sont exécutables uniquement par `service_role` ;
- la clé `SUPABASE_SERVICE_ROLE_KEY` reste exclusivement côté serveur ;
- les fonctions de revue enregistrent une nouvelle décision au lieu de modifier l'historique ; une décision de révocation ou de rejet doit remplacer l'approbation comme dernière décision applicable ;
- un candidat source doit exister dans `bersa_ai_source_candidates` avant qu'une revue de droits puisse être enregistrée.

Le registre de droits ne stocke pas le contenu intégral du corpus. Il conserve les références, les preuves et les décisions nécessaires à l'admission. Les textes approuvés sont ensuite traités par le pipeline privé et son stockage d'artefacts.

**Contrôle bloquant actuel :** tant que l'application des migrations 0021–0023 et la présence des RPC ne sont pas confirmées dans le projet Supabase réel, l'importation réelle doit rester arrêtée. La présence des fichiers SQL dans GitHub ne prouve pas leur exécution sur la base.

## 12. Diagnostic exécutable de l'hôte privé

Le dépôt fournit maintenant un diagnostic en lecture seule :

```bash
export BERSA_MODEL_ARTIFACTS_DIR="/chemin/absolu/vers/le-volume-prive-bersa"
export BERSA_PREFLIGHT_REQUIRED_DISK_BYTES="1073741824"
export BERSA_PREFLIGHT_MAX_TOKENIZER_BYTES="67108864"
bun run bersa:host:preflight
```

Les deux tailles ci-dessus sont des exemples de seuils de diagnostic, pas des mesures de l'appareil ni une autorisation de lancer l'entraînement. L'opérateur doit les ajuster à partir du corpus, des checkpoints, des artefacts et de la réserve réellement nécessaires. Le répertoire doit déjà exister, être un vrai répertoire (pas un lien symbolique), et être lisible/inscriptible par le processus.

Le rapport mesure la mémoire disponible, la limite cgroup si présente, le disque libre et les cœurs CPU. Il indique le plus grand profil qui passe les contrôles mémoire/disque et rappelle que les performances ne sont pas benchmarkées. Le code de sortie vaut 2 si aucun profil ne passe. Cette commande ne lit pas le corpus, ne crée pas de fichiers, ne touche pas au registre, ne démarre pas l'entraînement et ne configure pas de serveur.

**Résultat attendu avant tout entraînement :** exécuter cette commande sur le véritable hôte privé BERSA, conserver le rapport de capacité, puis réaliser un benchmark de débit et de stabilité sur le profil MICRO. Ne pas utiliser les valeurs d'exemple comme preuve de capacité.
