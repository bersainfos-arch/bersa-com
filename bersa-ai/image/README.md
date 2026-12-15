# BERSA Image — architecture foundation

## Objective

Create a BERSA-owned text-to-image model and toolchain. The target is a latent-diffusion system that produces 512×512 images from prompts. The architecture contract is implemented in `architecture.ts`; it is a validated specification, not an executable generator.

## Initial architecture contract

- Latent diffusion with a 4-channel latent grid at 64×64 for a 512×512 output.
- BERSA-owned VAE, text tokenizer/encoder and conditional U-Net components.
- Text vocabulary target: 32,000 tokens; text encoder target: 8 layers, hidden size 512, 8 attention heads and 128-token context.
- U-Net base width 128 with channel multipliers [1, 2, 4, 4].
- 1,000-step cosine diffusion schedule with epsilon prediction and classifier-free guidance.
- Weight provenance is explicitly restricted to weights trained by BERSA. The contract does not load third-party model weights.

## Independence and safety rules

1. No Cloudflare Workers AI, Gemini, OpenAI, Stability, Replicate, or other hosted image-generation provider may silently become the generator.
2. Cloudflare may remain the application/control plane; it is not the image model.
3. Every training image must have documented provenance and explicit permission for model training. Publicly reachable does not mean public-domain or training-authorized.
4. Private user images, conversations and uploaded documents are excluded unless the user gives separate, explicit training permission.
5. Store immutable model versions with tokenizer/VAE/U-Net configuration, training-data manifest, evaluation report and checksums.
6. Do not expose a generation action as available until BERSA-owned weights are trained, loaded by a BERSA-controlled inference runtime and pass real image-generation tests.

## Current implementation status

Implemented:
- A typed architecture contract and configuration validator.
- Latent-shape derivation for the target output size.
- Unit tests for dimension compatibility and invalid configurations.

Not implemented:
- VAE encoder/decoder weights.
- BERSA text tokenizer and text encoder trained for image conditioning.
- U-Net/DiT tensor implementation and training loop.
- Licensed training corpus, captions and deduplication pipeline.
- Trained weights, checkpoint registry, sampler, inference runtime or production deployment.

**Therefore BERSA Image is not yet capable of generating images.** The current server route is only a secure future adapter and fails closed until a genuine private BERSA image engine is connected.

## Compute reality

Training a useful diffusion model from scratch requires a large, well-curated image-caption corpus and substantial accelerator time. The present project has no dedicated GPU host or training budget, so this architecture contract is deliberately not presented as a running model. The next engineering stage is the provenance-aware corpus ingestion and review pipeline, followed by small-scale experiments on suitable compute before any production claim.


## Corpus provenance gate

The metadata-only admission gate in `corpus-admission.ts` checks HTTPS source references, SHA-256 identity, creator and rights-holder metadata, license/permission evidence, explicit model-training scope, privacy classification and required attribution. It excludes sensitive material and blocks user uploads or personal content unless separate explicit training consent is recorded.

A passing candidate is **not automatically admitted**: every candidate still requires human rights review. The module does not download images, infer ownership, decide whether a license is legally sufficient, or grant permission. Duplicate SHA-256 digests are reported among eligible candidates so repeated assets can be removed before training.


## Registre de validation humaine

`corpus-registry.ts` ajoute une étape distincte après le contrôle automatique : chaque candidat reste `pending` jusqu'à une décision explicite d'un réviseur identifié, avec motif et horodatage. Un candidat non éligible ne peut pas être approuvé. Seuls les candidats approuvés peuvent être sélectionnés pour un futur manifeste d'entraînement, et les empreintes identiques sont bloquées.

Ce registre est actuellement une logique TypeScript en mémoire : il ne constitue pas encore un stockage persistant, une interface de revue, ni un manifeste signé. Ces éléments restent à construire avant toute constitution effective du corpus.


## Journal d'audit chaîné

`corpus-ledger.ts` sérialise les enregistrements et décisions sous forme d'événements ordonnés, chacun lié cryptographiquement au précédent par SHA-256. Le vérificateur détecte les modifications, suppressions, réordonnancements et ruptures de chaîne. Il s'agit d'un format de journal vérifiable, pas encore d'une base persistante : aucun stockage distant ni migration de production n'a été ajouté. Le futur adaptateur de stockage devra conserver les événements sans les réécrire et vérifier la chaîne à la lecture.


## Manifeste versionné du corpus

`corpus-manifest.ts` produit un manifeste `BERSA-IMAGE-CORPUS-MANIFEST-V1` à partir des seules entrées explicitement approuvées. Il conserve les identifiants, empreintes SHA-256, sources, légendes, créateurs, titulaires de droits, licences, preuves, attributions et informations de revue. Le manifeste est trié de manière déterministe et porte sa propre empreinte SHA-256, vérifiable avant une future tâche d'entraînement.

Le manifeste ne télécharge pas les images et ne prouve pas à lui seul la validité juridique des licences. Il ne constitue pas encore un corpus binaire, un stockage durable ou un outil de téléchargement.


Le vérificateur du manifeste traite désormais le document comme une entrée non fiable : il contrôle la structure des enregistrements, les champs obligatoires, les URL HTTPS, les empreintes, les attributions, les dates, l'ordre des identifiants et l'unicité des contenus. Les documents malformés sont rejetés sans faire échouer le processus appelant.


## Contrat de stockage du journal

`corpus-store.ts` définit le contrat minimal d'un futur stockage durable : lecture d'un instantané versionné et ajout atomique conditionné par la dernière empreinte connue (contrôle anti-écrasement concurrent). Aucune opération de modification ou suppression n'est exposée. L'implémentation en mémoire sert uniquement de référence et de test ; elle ne persiste rien après l'arrêt du processus et ne doit pas être utilisée comme stockage de production. Un adaptateur durable devra implémenter la comparaison et l'ajout dans une même transaction, puis réussir les mêmes tests de conformité.


Le vérificateur du journal traite également les événements relus depuis un stockage comme des données non fiables. Il refuse les objets malformés, les types d'événements ou statuts incohérents, les décisions sans réviseur, les dates invalides, les séquences incorrectes et les empreintes ou liens de chaîne incorrects, sans propager d'exception.
