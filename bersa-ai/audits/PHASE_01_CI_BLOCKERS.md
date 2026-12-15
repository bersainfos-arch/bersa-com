# Phase 1 — Résultats CI et blocages TypeScript

Date : 2026-12-15  
Branche : `icon-512.png`  
Dernier commit examiné : `a5f33ebc3e57e9be75f01b6e75b33f690f544ae7`

## Corrections de syntaxe déjà enregistrées
- `src/server.ts` : expression régulière du type MIME JSON corrigée.
- `bersa-ai/model/source-candidate-verification.ts` : expressions régulières de lecture des métadonnées corrigées et terminateur de tableau en double supprimé.
- `bersa-ai/model/streaming-durable-training.ts` : expressions régulières de validation du préfixe de checkpoint corrigées.

## Résultat du contrôle automatisé
Le workflow `CI — TypeScript, tests et build` a échoué pendant `bun run typecheck` sur le commit `a5f33ebc3e57e9be75f01b6e75b33f690f544ae7`. Les tests automatisés et le build ont été ignorés à cause de cet échec. Il serait incorrect de déclarer les changements validés.

## Blocages TypeScript détectés

Les diagnostics du compilateur concernent notamment :
- `adafactor-checkpoint.ts` : accès aux propriétés d'un index signature avec la notation point.
- `autograd-transformer-block.ts` : `GradientTape` importé comme type alors qu'il est instancié.
- `checkpoint.ts` : incompatibilité de type générique entre `Uint8Array<ArrayBufferLike>` et `Uint8Array<ArrayBuffer>`.
- `controlled-document-retrieval.ts` : type de contenu potentiellement indéfini.
- `dossier-pdf-extraction.ts` : incompatibilités avec les types PDF.js installés et accès aux métadonnées.
- `dossier-source-discovery.ts` : propriétés optionnelles passées explicitement avec `undefined`.
- `durable-training-runner.ts` et `streaming-durable-training.ts` : accès aux propriétés du journal via la notation point.
- `model/index.ts` : export nommé ambigu `BersaStoredCorpusTrainingOptions`.
- `stored-corpus-admission.ts` : index potentiellement indéfini.
- `stored-corpus-record-stream.test.ts` : résultat de lecture potentiellement nul.
- `stored-corpus-training.ts` : propriété optionnelle `dossierId` passée avec `undefined`.
- `training-session-store.ts` : première clé de checkpoint potentiellement indéfinie.

Ces diagnostics empêchent actuellement d'atteindre les étapes de tests et de build global. Certains touchent les modules d'entraînement et de corpus, et pas seulement le Chat. Ils doivent être corrigés sans affaiblir les contrôles TypeScript ni désactiver `strict`/`exactOptionalPropertyTypes`.

## Statut
- Audit du Chat : terminé pour le périmètre statique.
- Durcissement de la validation des demandes : code modifié, tests ajoutés.
- Phase 1 : **non validée**.
- Prochaine tâche : corriger les diagnostics TypeScript par groupes, relancer la CI, puis seulement exécuter les tests et le build.
- Aucun déploiement de production n'a été lancé.
