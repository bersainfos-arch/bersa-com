# Publication des artefacts BERSA-LM sur GitHub

Ce document fixe le contrat de publication des poids et du tokenizer BERSA-LM. Il ne signifie pas qu'un modèle entraîné est déjà disponible.

## 1. Source de vérité et limites

- Dépôt cible : `bersainfos-arch/bersa-com`.
- Branche de travail actuelle : `icon-512.png`.
- Le navigateur lit les fichiers publics via `raw.githubusercontent.com`.
- Le navigateur ne reçoit aucun jeton GitHub et ne peut pas écrire dans le dépôt.
- Les données privées, conversations, documents d'utilisateurs et secrets ne doivent jamais être publiés avec les poids.
- Le lecteur navigateur accepte des objets de 32 MiB par défaut et ne permet jamais de configurer plus de 64 MiB.
- L'écrivain d'artefacts limite chaque shard à 16 MiB. La cible de publication retenue est **4 MiB par shard**, pour conserver une marge.
- GitHub n'est pas un stockage d'inférence dynamique : les fichiers publiés sont versionnés et immuables. Les mises à jour produisent une nouvelle version.

## 2. Arborescence de publication

Pour le modèle `BERSA-LM-110M`, chaque version candidate doit avoir un préfixe unique :

```text
bersa-ai/model/artifacts/BERSA-LM-110M/<version>/
  manifest.json
  tokenizer.json
  tensors/
    <nom-du-tenseur>/
      000000.i8
      000001.i8
      ...

model-versions/
  <versionId>/
    version.json
  active/
    BERSA-LM-110M.json
```

Les chemins `model-versions/<versionId>/version.json` et `model-versions/active/BERSA-LM-110M.json` sont définis par `model-version-registry.ts`. Le pointeur actif est publié uniquement par une promotion explicite après validation.

## 3. Contrat du manifeste

Le manifeste doit utiliser le format `BERSA-INT8-ARTIFACT`, version 2. Chaque tenseur doit déclarer :

- son nom et sa forme ;
- son échelle de quantification INT8 ;
- sa longueur totale ;
- une liste de shards contigus, sans chevauchement ni trou ;
- pour chaque shard : clé relative au préfixe, offset, longueur, checksum et SHA-256.

Le chargeur vérifie le format, la forme des tenseurs par rapport à `BERSA_110M_CONFIG`, le nombre de paramètres, la taille et les empreintes SHA-256. Le manifeste est écrit en dernier par `writeBersaQuantizedArtifacts`, afin qu'un préfixe incomplet ne soit pas découvert comme artefact publié.

Le tokenizer est enregistré séparément dans `tokenizer.json`. Son SHA-256 est enregistré dans la version et contrôlé avant chargement.

## 4. Ordre obligatoire de publication

1. Terminer un entraînement réel et conserver le checkpoint source.
2. Exporter les tenseurs correspondant exactement à `BERSA_110M_CONFIG`.
3. Quantifier et écrire les shards INT8, avec `shardBytes: 4 * 1024 * 1024`.
4. Écrire le tokenizer correspondant exactement au vocabulaire du modèle.
5. Relire le manifeste et vérifier tous les shards avec `verifyBersaArtifactShards`.
6. Calculer les empreintes SHA-256 du manifeste et du tokenizer.
7. Publier un enregistrement de version au statut candidat.
8. Effectuer une évaluation tenue à l'écart de l'entraînement, avec exemples, perte, perplexité, couverture linguistique et couverture documentaire réelles.
9. Promouvoir uniquement si le rapport passe les critères et si le chargeur de bout en bout fonctionne.
10. Tester le téléchargement depuis le navigateur et mesurer la mémoire ainsi que le temps de génération sur les appareils ciblés.

Aucune étape ne doit fabriquer des valeurs de validation. Un checkpoint initialisé aléatoirement n'est pas un modèle entraîné et ne doit jamais être promu.

## 5. Publication GitHub et permissions

Le lecteur navigateur est strictement en lecture seule. La publication doit se faire depuis un environnement explicitement autorisé (par exemple un processus local de mainteneur ou une tâche GitHub Actions avec permissions de dépôt limitées à son exécution). Ne jamais placer un PAT ou un jeton de dépôt dans le code client, les variables exposées au navigateur, le manifeste ou les journaux.

Les gros poids doivent être découpés en fichiers de 4 MiB ; ne pas tenter de publier un fichier monolithique de centaines de mégaoctets. Les shards et versions déjà référencés ne doivent pas être écrasés. Toute correction produit un nouvel identifiant de version.

## 6. Vérifications automatiques existantes

Commandes prévues depuis la racine du dépôt :

```bash
bun run test:bersa-model
bun run test:bersa-core
bun run typecheck
bun run lint
bun run build
```

Le présent travail ajoute des cas de test pour vérifier que le lecteur interrompt le téléchargement dès que la taille reçue dépasse la limite, même si l'en-tête `Content-Length` est absent, et qu'une erreur HTTP autre que 404 n'est pas traitée comme un fichier absent.

Ces tests ont été ajoutés au dépôt mais ne sont pas déclarés exécutés dans cette session.

## 7. État de disponibilité

Au moment de la rédaction, aucun checkpoint entraîné, manifeste de production, tokenizer versionné ni pointeur actif validé n'a été identifié dans la branche. La publication de poids et la promotion restent donc bloquées jusqu'à la disponibilité d'un vrai modèle et d'un rapport d'évaluation reproductible.


## 8. Exporteur de version candidate

Le module `model/candidate-export.ts` expose maintenant `exportBersaCandidateArtifacts`. Il reçoit un checkpoint entraîné, les octets du tokenizer, la configuration exacte et un préfixe de version inédit. Avant toute écriture, il contrôle le checkpoint contre l'architecture et décode le tokenizer, puis vérifie que la taille du vocabulaire correspond à la configuration.

L'exporteur écrit le tokenizer, écrit les fragments INT8 et le manifeste en dernier, puis relit et vérifie chaque fragment. Il refuse un préfixe contenant déjà un manifeste ou un tokenizer. Il renvoie les clés du manifeste et du tokenizer ainsi que le manifeste vérifié.

**Limite de sécurité importante :** cette opération ne crée pas un enregistrement de version, ne fournit pas un rapport d'évaluation et n'active pas le modèle. L'enregistrement candidat, l'évaluation tenue à l'écart et la promotion restent des opérations distinctes. Un checkpoint initialisé aléatoirement ne doit jamais être présenté comme entraîné.


## 9. Test d'intégration entraînement → artefacts

Le test `model/candidate-export.integration.test.ts` relie le pipeline d'entraînement natif à l'exporteur : il prépare un corpus synthétique explicitement autorisé, entraîne une architecture minuscule dédiée aux tests, évalue le jeu de test, sérialise checkpoint et tokenizer, exporte les shards et vérifie le manifeste.

Ce test est une preuve d'intégration logicielle sur une architecture jouet, **pas** un entraînement du modèle BERSA-LM 110M et **pas** une validation scientifique de qualité. Les données synthétiques du test ne constituent pas un corpus de production.


## Mise à jour de vérification CI — 15 décembre 2026

Les tests du dépôt relatifs au modèle et à l'entraînement ont été exécutés avec succès dans le workflow CI `49638192247`, sur le commit `3643f78e7a8712ba0ec85f4d4e0a4cff6abf8828`. TypeScript, tests automatisés, tests conversationnels, tests BERSA-LM/entraînement et build de production sont réussis.

Cette CI valide le code et les fixtures, y compris les tests d'intégration sur architecture jouet. Elle ne publie aucun artefact de production et ne prouve pas l'entraînement du modèle 110M.

Le contrôle du dépôt sur la branche `icon-512.png` ne trouve toujours aucun dossier d'artefacts publié, aucun tokenizer final, aucun checkpoint 110M, ni aucun pointeur actif. Le lecteur navigateur reste donc correctement en échec fermé tant qu'une version réelle, intégralement vérifiée et évaluée, n'est pas publiée.
