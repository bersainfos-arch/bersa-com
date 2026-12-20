# BERSA-LM — entraînement par flux

Le module `training-stream-runner.ts` expose `runBersaStreamingBatches` et
`resumeBersaStreamingBatches`. Ces fonctions acceptent des fabriques de
sources réitérables plutôt que des tableaux contenant tout le corpus.

## Contrat des sources

- Chaque appel à `readTrainingExamples()` doit produire exactement le même
  corpus, dans le même ordre, pendant toute une session.
- Chaque appel à `readValidationExamples()` doit produire exactement le même
  jeu de validation.
- Les fabriques doivent relire une source durable (par exemple un fichier JSONL
  segmenté ou un ensemble d'objets R2) et ne doivent pas matérialiser tout le
  corpus en mémoire.
- Le runner par flux conserve l'ordre fourni. Pour entrelacer les groupes
  dossier/langue sans charger tout le corpus, utiliser
  `streamBersaBalancedExamples` (`stream-balanced-sampling.ts`) avec une
  fabrique asynchrone réitérable par groupe. L'ordonnanceur parcourt les groupes
  dans un ordre stable et émet au plus un exemple par groupe actif à chaque tour.
  Chaque document est émis une seule fois : les petits groupes ne sont ni
  dupliqués ni artificiellement suréchantillonnés. Le producteur reste chargé
  de définir les groupes et de vérifier leur couverture réelle.
- Le trainer de production consomme directement chaque exemple du flux
  d'entraînement, exactement une fois par époque. Il ne prélève pas un
  échantillon limité et ne fixe aucun plafond global au nombre de documents ou
  d'exemples. La mémoire consacrée au corpus reste bornée : un seul exemple et
  ses tenseurs de calcul sont traités à la fois. Le flux doit être réitérable
  et identique à chaque époque ; les partitions validation et test restent
  séparées et ne participent jamais à l'optimisation.
- L'utilitaire `sampleBalancedBersaExamplesFromAsyncStream` reste disponible
  pour des diagnostics ou des expériences d'échantillonnage explicites, mais
  il n'est plus utilisé par le chemin d'entraînement complet.
- Aucun registre de droits, contrôle de licence ou preuve juridique n'est
  consulté dans le parcours d'entraînement depuis le corpus persistant.
  Les contrôles portent sur l'intégrité des lots, la provenance descriptive,
  la complétude, la langue, les doublons et les partitions.
- Chaque lot JSONL publié porte une empreinte SHA-256 des octets exacts. Les
  lecteurs de production vérifient cette empreinte avant de parser le lot. Un
  lot historique sans empreinte reste lisible pour diagnostic, mais ne peut pas
  être admis à l'entraînement. Le code refuse de lui attribuer rétroactivement
  une empreinte non attestée : il faut reconstituer une nouvelle génération à
  partir des sources examinées et des preuves de droits vérifiables.
- Le lot courant est conservé en mémoire. Les métriques globales, par langue
  et par dossier de validation sont agrégées en un seul parcours, sans conserver
  les exemples ni les activations entre deux évaluations.

## Exemple d'intégration

```ts
const readTrainingExamples = () => streamTrainingJsonl(trainingObjectKeys);
const readValidationExamples = () => streamValidationJsonl(validationObjectKeys);

const result = await runBersaStreamingBatches(
  artifactStore,
  readTrainingExamples,
  readValidationExamples,
  modelConfig,
  initializedWeights,
  {
    sessionId: "bersa-lm-fr-001",
    modelName: "BERSA-LM-110M",
    batchSize: 8,
    statusAfterRun: "paused",
  },
);
```

Les fonctions `streamTrainingJsonl` et `streamValidationJsonl` ci-dessus
illustrent des adaptateurs à fournir : elles ne sont pas créées implicitement
par le runner.

## Empreinte et reprise

L'empreinte de session prend en compte la configuration, la taille des lots,
la graine déclarée, les identifiants, langues, dossiers et séquences de tokens
des deux sources. Une reprise avec une empreinte différente est refusée.
L'empreinte utilise deux voies de hachage 32 bits combinées (contrôle de
cohérence, pas preuve cryptographique).

Le stockage doit garantir la persistance des checkpoints et des manifestes.
L'adaptateur R2 existe séparément, mais son raccordement à un bucket réel,
les autorisations et les routes de lancement restent à configurer.

## Limites connues

Ce runner réduit la mémoire consacrée aux exemples, mais ne réduit pas à lui
seul la mémoire des poids, gradients et états AdamW du modèle. Le modèle
BERSA-LM-110M complet reste trop lourd pour un entraînement fiable dans un
Cloudflare Worker standard. Aucun corpus réel ni poids entraînés ne sont
fournis par ce module.
