# Audit de chargement mémoire BERSA-LM — 15 décembre 2026

## Périmètre

Lecture statique des composants suivants sur la branche `icon-512.png` :
- `bersa-ai/model/architecture.ts`
- `bersa-ai/model/artifact-store.ts`
- `bersa-ai/model/artifact-model-loader.ts`
- `bersa-ai/model/load-memory-budget.ts`
- `bersa-ai/model/runtime-factory.ts`
- `bersa-ai/model/runtime.ts`

Cet audit n'est ni un benchmark sur un hôte réel, ni une preuve de chargement d'un modèle entraîné.

## Calcul de la taille du modèle configuré

La configuration `BERSA_110M_CONFIG` décrit 111 204 864 paramètres.

- Poids Float32 résidents : 111 204 864 × 4 = **444 819 456 octets**, soit environ **424,3 MiB**.
- Artefacts quantifiés INT8 : environ **106,1 MiB** pour les valeurs, hors manifeste et tokenizer.
- Ces valeurs sont des tailles théoriques calculées à partir de l'architecture, pas des mesures de mémoire résidente du processus.

## Ce que le chargeur contrôle déjà

- Le nombre de paramètres et les formes des tenseurs doivent correspondre à l'architecture.
- Le chargeur refuse les tenseurs non finis ou inattendus.
- Les poids Float32 finaux ont un plafond explicite.
- Les fragments INT8 et le tokenizer sont vérifiés par SHA-256.
- Le manifeste doit correspondre à l'empreinte enregistrée dans la version active.
- Le précontrôle mémoire additionne les poids Float32, deux fois la limite du plus grand tenseur INT8, le tokenizer et une réserve runtime.
- Le runtime vérifie les dimensions, les limites de poids et les limites de génération.

## Limites de preuve et travaux requis

Le calcul actuel est un **précontrôle**, pas une mesure du pic mémoire réel. Il ne mesure pas le RSS/heap du processus ni la mémoire libre réellement disponible sur la machine. La réserve runtime est configurable et ne constitue pas une mesure des activations, des buffers temporaires, du cache de contexte, des logits, de la mémoire du système ou des autres services de l'hôte.

Le chargeur assemble l'ensemble des poids Float32 en mémoire pour le runtime. Il ne permet donc pas de conclure que l'entraînement complet peut tenir dans 1 Gio. Le budget d'inférence et le budget d'entraînement sont deux sujets différents.

Avant de déclarer la contrainte de 1 Gio satisfaite :
1. définir précisément si 1 Gio s'applique au processus BERSA seul ou à l'hôte entier ;
2. exécuter un benchmark sur l'hôte cible avec le vrai tokenizer et un vrai artefact entraîné ;
3. mesurer le pic RSS/heap pendant chargement, génération au contexte cible, annulation et déchargement ;
4. enregistrer les tailles de tenseur, la réserve et les mesures réelles dans un rapport reproductible ;
5. tester sous charge et après plusieurs cycles de chargement/déchargement.

Aucune valeur de mémoire maximale n'est garantie par cet audit.

## Compatibilité du format d'artefact

Le manifeste courant est en version 2 et exige un SHA-256 par fragment. Le lecteur refuse explicitement les manifestes version 1. Cela renforce l'intégrité, mais rend les anciens artefacts v1 incompatibles avec le lecteur actuel. Avant toute activation d'un artefact existant, inventorier les versions enregistrées et, si nécessaire, effectuer une conversion contrôlée vers v2 avec nouvelle inscription et nouvelle empreinte. Ne pas modifier ni supprimer silencieusement les anciens artefacts.

## Validation CI associée

Sur le commit `532b2462d7545f08f701bffff414d80900fc3cfc`, le workflow principal `CI — TypeScript, tests et build` (run `49604549468`) a terminé avec succès :
- vérification TypeScript ;
- tests automatisés ;
- tests du cœur conversationnel ;
- tests du modèle et de l'entraînement ;
- build de production ;
- étapes de configuration et migrations du workflow.

Cette réussite confirme les contrôles automatisés du dépôt sur ce commit. Elle ne prouve ni un déploiement, ni l'existence de poids entraînés, ni le fonctionnement d'un hôte privé, ni le respect réel d'un plafond de 1 Gio.


## Addendum — mémoire d'inférence et génération gloutonne

Le runtime utilise un cache KV de taille fixe correspondant à la fenêtre maximale, même si le prompt est plus court. Pour la configuration BERSA-LM-110M :
- cache clés + valeurs : 2 × 12 couches × 2 048 positions × 768 dimensions × 4 octets = **150 994 944 octets (144 Mio)** ;
- buffers scores + probabilités d'attention : 2 × 12 × 2 048 × 4 = **196 608 octets** ;
- vecteur logits : 32 000 × 4 = **128 000 octets**.

Un précontrôle distinct a été ajouté dans `bersa-ai/model/inference-memory-budget.ts`, avec tests dans `inference-memory-budget.test.ts`. Il additionne ces buffers connus et une réserve runtime fournie par l'exploitant. La réserve doit être calibrée par mesure ; elle ne prouve pas à elle seule le pic RSS réel.

L'estimateur de chargement précédent ne couvrait pas ce cache d'inférence. Les deux budgets sont désormais séparés : chargement des poids d'une part, buffers de génération d'autre part.

Optimisation ajoutée dans `bersa-ai/model/generation.ts` : en décodage glouton (température zéro), la sélection du prochain token parcourt directement le vecteur logits au lieu de créer puis trier un tableau de tous les identifiants du vocabulaire à chaque token. Le chemin d'échantillonnage température/top-k reste distinct.

**Limite restante :** les activations temporaires des opérations matricielles, les allocations internes du runtime JavaScript, les structures de sortie et la mémoire de l'hôte doivent encore être mesurées sur l'infrastructure cible. Aucun benchmark RSS n'a été exécuté ici.


## Addendum 2 — allocations transitoires du forward pass

L'inspection de `transformer-block.ts`, `tensor.ts`, `model.ts` et `generation.ts` précise les limites du précontrôle :

- Le cache KV et les deux buffers d'attention par couche sont alloués à la taille maximale du contexte.
- Le préremplissage du prompt utilise `causalSelfAttention` avec un accumulateur Float64 de taille égale à la dimension d'une tête et une matrice de sortie séquence × dimension cachée ; il ne matérialise pas une matrice complète séquence × séquence de scores.
- Chaque passage de couche crée toutefois plusieurs matrices intermédiaires : normalisation, projections Q/K/V, sortie d'attention, résidus, expansion GELU et contraction MLP.
- Le décodage unitaire crée également des matrices temporaires par token et une nouvelle matrice de logits.
- Le code JavaScript ne force pas la libération immédiate de ces objets : le ramasse-miettes peut conserver temporairement les buffers devenus inaccessibles.

Par conséquent, l'estimateur `inference-memory-budget.ts` ne comptabilise que les buffers persistants connus (cache KV, scratch d'attention, vecteur logits) plus une réserve opérateur. Il **ne représente pas le pic mémoire total** et ne doit pas être utilisé comme garantie de conformité à 1 Gio.

La prochaine validation technique doit instrumenter le processus réel (RSS/heap et mémoire externe des ArrayBuffer) sur l'hôte cible, au cours du préremplissage, de plusieurs tokens générés, du contexte maximal, d'une annulation et d'un cycle unload/reload. Il faut aussi tester la pression mémoire avec plusieurs requêtes successives, même si le runtime limite la concurrence à une seule.


## Addendum 3 — instrumentation mémoire fournie par l'hôte

Ajout de `bersa-ai/model/memory-telemetry.ts` et de ses tests. Le moniteur conserve séparément les maxima RSS, heap, mémoire externe et ArrayBuffer. Les champs ArrayBuffer et external sont volontairement distincts : sur Node/Bun, les ArrayBuffer sont déjà inclus dans la mémoire externe et ne doivent pas être additionnés.

Le runtime accepte désormais un échantillonneur facultatif `sampleMemory` fourni par l'hôte et expose ses relevés dans `status().memoryTelemetry`. Les points d'échantillonnage sont : chargement des poids, début/fin d'une génération et chaque token émis dans le chemin streaming. Les erreurs de télémétrie sont comptées sans interrompre la génération.

Limites explicites :
- aucun échantillonneur réel de processus n'est encore raccordé au service de calcul BERSA ;
- la génération synchrone ne fournit que des mesures avant/après, pas un relevé par token ;
- le streaming ne mesure qu'aux frontières de token, et peut manquer un pic transitoire à l'intérieur d'une couche ;
- seule une mesure RSS/heap/external/ArrayBuffer sur l'hôte cible avec le vrai modèle chargé permettra de conclure sur la limite de 1 Gio.

Les tests utilisent des valeurs synthétiques pour vérifier le suivi des maxima et la robustesse ; elles ne constituent pas une mesure de consommation réelle.


### Addendum 4 — adaptateur Node/Bun et raccordement restant

Un adaptateur `createBersaNodeMemorySampler` convertit désormais les champs de `process.memoryUsage()` en relevés BERSA. Le futur hôte Node/Bun pourra le transmettre à `BersaModelRuntime` via `runtime.sampleMemory`, avec les étiquettes de phase reçues par le callback.

Exemple d'intégration côté hôte (à effectuer dans le service privé, pas dans le Worker Cloudflare) :

```ts
const sampleMemory = createBersaNodeMemorySampler(() => process.memoryUsage());
const runtimeOptions = {
  maximumWeightBytes: configuredWeightLimit,
  maximumNewTokens: configuredTokenLimit,
  sampleMemory,
};
```

Cet exemple décrit le raccordement prévu ; il ne signifie pas qu'un hôte Node/Bun est déjà configuré. Le champ `availableMemoryBytes` du chargeur reste une valeur fournie par l'opérateur : le code vérifie sa forme et calcule le précontrôle, mais ne prouve pas lui-même que cette valeur correspond à la mémoire réellement libre. Il faudra comparer les relevés du processus et les limites du conteneur/serveur avant de valider 1 Gio.

### Addendum 5 — distinction entre budget configuré et mémoire mesurée

La revue de composition du service a confirmé que `createBersaNativeComputeService` reçoit `availableMemoryBytes` comme une valeur fournie par l'exploitant. Le service vérifie qu'il s'agit d'un entier positif sûr, mais ne lit pas lui-même la mémoire libre de l'hôte et ne compare pas automatiquement cette valeur à une limite de conteneur. Le message d'erreur a été corrigé pour parler d'un **budget explicite/configuré**, et non d'un budget prétendument mesuré.

L'adaptateur `createBersaNodeMemorySampler` reste à raccorder par le processus Node/Bun qui hébergera réellement l'inférence, en le transmettant dans `model.runtime.sampleMemory`. Le Worker Cloudflare ne doit pas être présenté comme ce serveur de calcul. Tant que ce raccordement et un benchmark réel ne sont pas exécutés, le plafond de 1 Gio demeure non démontré.

### Addendum 6 — précontrôle basé sur la taille réelle des tenseurs

Le chargeur lit désormais le manifeste authentifié, calcule la taille du plus grand tenseur réellement présent et utilise cette taille pour estimer le chevauchement mémoire du chargement. La limite maximale configurée par l'exploitant reste appliquée séparément : tout tenseur qui la dépasse est refusé avant le chargement.

Cette modification évite de compter systématiquement deux fois une limite administrative très supérieure à la taille réelle des tenseurs. Un test utilise volontairement une limite configurée de 64 Mio, un manifeste dont les tenseurs sont beaucoup plus petits et un budget de 70 Mio : le chargement doit réussir sur la base des dimensions réellement publiées, tout en conservant la limite de 64 Mio.

Il s'agit d'une estimation plus précise du **chargement des poids**, pas d'une preuve que la génération complète tient dans 1 Gio. Le tokenizer, la réserve runtime et les allocations transitoires restent comptés ou à mesurer selon les limites décrites ci-dessus.


### Addendum 7 — cohérence entre empreinte du manifeste et chargement des tenseurs

Une revue du chemin de chargement a identifié une fenêtre de type *time-of-check/time-of-use* : le chargeur actif vérifiait l'empreinte SHA-256 d'un manifeste, puis un composant en aval relisait le même objet depuis le stockage. Dans un stockage mutable, les octets relus pouvaient différer de ceux qui venaient d'être authentifiés.

Correction appliquée :
- ajout de `decodeBersaArtifactManifest(bytes)`, qui valide directement les octets fournis ;
- le chargeur actif transmet maintenant au runtime les mêmes octets de manifeste après vérification SHA-256 ;
- le lecteur progressif des tenseurs utilise ces octets validés et ne relit pas le manifeste ;
- le chemin générique conserve la lecture habituelle du manifeste lorsqu'aucun octet pré-authentifié n'est fourni ;
- un test simule le remplacement du manifeste immédiatement après sa première lecture et vérifie qu'un seul accès au manifeste est effectué pendant le chargement actif.

Commits de correction : `a758bb8f74cbc6f8e05f2b2821f272cd0f95ff16`, `f67f73288148d9f4fa734ed19ef1d3f9e26e9af5`, `e713a40930ba229e4c79f6241a9be9e4cf8cac7e`, `0aa18dc4c94955f6c0c0140b9bb42181730e68fa`, `3ab2e943ceb06b1b4ae456968e0cacb6e66a0eba`, avec test dédié dans `af2b4996d1cb39685a1404007ba859590d5fe093`.

**État de validation :** le premier passage CI sur le commit de test `af2b4996d1cb39685a1404007ba859590d5fe093` a échoué à TypeScript à cause d'une ancienne référence de type à `readBersaArtifactManifest` après le renommage du décodeur. Cette référence a été corrigée dans `f5ef56b6fa1f4b277909980dff4aa340a8195869`. Au moment de cette mise à jour, aucun résultat CI n'est encore disponible pour ce commit correctif : la suite complète et le build restent à confirmer. Aucun déploiement n'a été lancé.


### Addendum 8 — inscription et activation d'une version complète et intègre

La revue du registre des versions a révélé un écart : les empreintes du manifeste et du tokenizer étaient facultatives dans le type et l'inscription pouvait accepter un manifeste sans tokenizer, alors que le chargeur actif exigeait les deux empreintes. L'inscription pouvait donc créer une version candidate vouée à échouer au chargement. En outre, la promotion vérifiait seulement l'existence du manifeste, pas la conservation de ses octets ni celle du tokenizer après inscription.

Corrections apportées :
- les empreintes SHA-256 du manifeste et du tokenizer sont maintenant obligatoires dans les enregistrements de version ;
- l'inscription refuse un manifeste invalide, un nom de modèle différent, une clé de manifeste étrangère au préfixe ou un tokenizer absent/vide ;
- la promotion et le rollback recalculent les empreintes du manifeste et du tokenizer et refusent toute modification postérieure à l'inscription ;
- les tests du registre utilisent maintenant des fixtures de manifeste v2 structurellement valides et couvrent les artefacts incomplets, les références incohérentes et les altérations après inscription.

Commits : `8a56f82c1251eee875fa8713fd1a00a1351e1df1`, `18253b914af6c0f9b52f4b1e614c51072fad6c0e`, `35e91479f1239b44d7802dcbb2ff63cd598ee7b4`, `153b3a9a2359afc71b43415bf53d7d068e25bade`, `2b08d72bc1e49f63a1f4c7261e02fcc056046840`, `64ee0ef254135afdc240e62f23f58e22da2c9148`.

**Validation :** la CI du commit `f5ef56b6fa1f4b277909980dff4aa340a8195869` a réussi, mais aucune exécution CI n'est encore rapportée pour cette nouvelle série de changements du registre. Ne pas considérer l'étape comme validée avant le passage TypeScript, tests, tests conversationnels, tests BERSA-LM et build.


### Addendum 9 — résultats intermédiaires et correction des tests du registre

Les premières exécutions CI de la nouvelle règle d'inscription ont détecté deux problèmes :
- une expression régulière de normalisation de préfixe mal échappée, corrigée ;
- un ancien test du chargeur actif qui tentait d'inscrire une version sans tokenizer, alors que le nouveau contrat exige ce fichier à l'inscription. Le test fournit maintenant le tokenizer pour l'inscription, puis le retire afin de vérifier que le chargeur refuse bien son absence au moment de l'inférence.

Le test dédié à l'inscription et à l'intégrité d'activation a également été complété. Commit du correctif de test : `20e4c72e4bc063318952eb3e2a20712db0cee114`.

**CI de validation :** exécution `49607970884` (commit `20e4c72e4bc063318952eb3e2a20712db0cee114`) :
- TypeScript : réussi ;
- tests automatisés : réussis ;
- tests du cœur conversationnel : réussis ;
- tests du modèle et de l'entraînement : réussis ;
- build de production : encore en cours lors de la rédaction de cet addendum.

L'étape ne sera déclarée entièrement validée qu'après la fin réussie du build et des étapes restantes du workflow. Aucun déploiement applicatif n'a été demandé.


### Addendum 10 — vérification cryptographique des fragments de tenseurs

Une dernière lacune du cycle d'activation a été corrigée : l'inscription et la promotion vérifiaient le manifeste et le tokenizer, mais pouvaient encore accepter un manifeste valide qui pointait vers un fragment INT8 absent ou modifié. Le chargeur aurait alors échoué seulement au moment du chargement réel.

Ajout de `verifyBersaArtifactShards` :
- parcourt les fragments déclarés sans assembler les tenseurs et sans allouer les matrices Float32 ;
- vérifie leur présence, leur longueur, leur checksum et leur SHA-256 ;
- vérifie que les clés restent sous le préfixe du modèle ;
- est appelé à l'inscription de la version candidate et avant promotion/rollback.

Les tests couvrent un fragment manquant avant inscription et un fragment modifié après inscription. Le fixture de test utilise maintenant un fragment réellement stocké avec son checksum et son SHA-256 calculés.

Commits : `2f45b6b81497b7bb7f0c8ef969e4d33babf08952`, `54dac384f3808657f4f5e6514922582e1a896b64`, `d639eac243a800b73ed083299f841c702dde555c`.

**Validation :** CI réussie sur le commit `20e4c72e4bc063318952eb3e2a20712db0cee114` (run `49607970884`), avant cet addendum. La nouvelle vérification des fragments et ses tests attendent leur propre CI ; ne pas encore déclarer cette dernière extension validée.
