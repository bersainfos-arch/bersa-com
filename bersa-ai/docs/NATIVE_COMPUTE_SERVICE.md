> **MISE À JOUR DE L'ARCHITECTURE — 16 décembre 2026.** La cible GitHub + navigateur mentionnée dans les anciennes sections de ce document est remplacée par un **service de calcul distant indépendant contrôlé par BERSA**. Le téléphone ne télécharge/exécute pas le modèle ; Cloudflare Workers AI et les API IA tierces sont exclus. Cloudflare peut héberger l'application existante mais ne fournit pas l'inférence BERSA-LM. Les sections ci-dessous sont un historique technique de prototypes et de contrats ; elles ne prouvent pas qu'un hôte, des poids entraînés ou une liaison distante existent. Référence de décision : [ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md](./ARCHITECTURE_BERSA_LM_CALCUL_DISTANT.md).

---

> **AVIS DE DÉPRÉCIATION — CE DOCUMENT CONTIENT DES CONTRATS HISTORIQUES.**  
> La cible actuelle confirmée est **GitHub + navigateur utilisateur**. Les passages ci-dessous qui proposent Supabase Storage, R2, un hôte Linux/Node/Bun, un serveur privé, Cloudflare Containers ou une machine dédiée sont des descriptions de prototypes/anciennes options, et ne sont PAS des exigences de l'architecture cible. Ne pas provisionner ces services et ne pas les présenter comme étapes obligatoires. Les composants concernés restent du code historique à isoler puis à retirer du parcours cible après vérification de leurs références. Le modèle final doit charger ses ressources autorisées depuis le dépôt GitHub (dans les limites de GitHub), vérifier manifestes et SHA-256, puis exécuter l'inférence dans le navigateur. Les écritures dans un dépôt privé nécessitent un flux d'autorisation sécurisé côté serveur/Actions ; aucun jeton ne doit être livré au navigateur. Les conversations privées ne doivent jamais être écrites dans le dépôt public.  
> Ce document n'autorise aucun déploiement et ne prouve ni l'existence d'un modèle entraîné, ni la disponibilité d'un moteur d'inférence.

# BERSA private compute service contract

## Purpose

The existing application Worker/serverless runtime remains the public application gateway and execution environment. GitHub stores source code; Supabase Database and Storage persist application data, model artifacts, tokenizer, manifests and checkpoints. No separately administered BERSA physical server is part of the target architecture. The runtime must still be benchmarked against actual CPU, memory, duration and payload limits.

This is an internal BERSA component, not a third-party inference provider. The adapter does not require a public AI API key, Gemini, OpenAI, Supabase AI or a model download in the user's browser.

## Worker-side adapter

`src/service-binding-provider.ts` implements the existing `BersaProvider` contract using a Cloudflare-compatible binding with a `fetch(Request)` method.

The binding must be configured by the Worker environment and passed explicitly to `createBersaServiceBindingProvider`. It does not read global environment state and does not silently fall back to another provider.

### Internal endpoints

The compute service must implement:

- `GET /internal/bersa-ai/health`
  - returns JSON such as `{"ready":true,"model":"BERSA-LM-110M"}` only when a validated active model is loaded;
  - returns `{"ready":false,"model":""}` otherwise.
- `POST /internal/bersa-ai/chat`
  - accepts JSON with `messages`, `maxTokens` and `temperature`;
  - streams Server-Sent Events using the current Chat delta envelope:
    `data: {"choices":[{"delta":{"content":"..."}}]}\n\n`;
  - terminates with `data: [DONE]\n\n`;
  - errors use `data: {"error":"message"}\n\n` followed by the done event.

The adapter validates the request, applies a bounded timeout, forwards cancellation, validates the SSE payload and hides internal service failures. It never includes an inference credential in the request.

## Security requirements for the compute deployment

1. Configure the binding as a private Cloudflare Service Binding from the application Worker to the compute Worker/service.
2. Do not attach a public route or public custom domain to the internal compute service. The protocol marker header is for versioning, not authentication.
3. Do not trust caller-supplied account identity or user IDs. If authorization is required, the application must pass a verified, server-derived identity through a separately specified signed internal contract.
4. Keep Supabase Storage access and model artifact permissions server-side. The browser must never receive a service-role key or privileged storage secret. Use authenticated user access and RLS or a server-only secret held in runtime configuration.
5. Enforce request size, prompt length, token count, concurrency, timeouts and cancellation again on the compute side. The application-side checks are not a substitute.
6. Health must not reveal secrets, bucket names, artifact paths, stack traces or user data.

## Resource boundary

R2 is persistent storage, not compute memory. The 110M float32 weights alone are about 424 MiB. The model loader also needs temporary artifact buffers, tokenizer memory, KV cache, activations and runtime overhead. The compute service must provide and measure a memory budget that covers the actual peak, and it must pass the existing load preflight before publishing readiness.

A Cloudflare Worker should not be treated as a guaranteed host for the full model. The internal compute service needs a runtime with suitable memory and execution limits. The Service Binding adapter only establishes the private transport contract; it does not create that compute capacity.

## Current status

- The application-side Service Binding adapter and unit tests have been added.
- The adapter is exported from `src/provider.ts`.
- The internal compute service endpoints have not yet been implemented.
- No Service Binding is configured in the production Worker.
- No trained BERSA-LM weights or validated active model are available.
- The adapter is not yet wired into `src/server.ts`; the existing chat route is unchanged.
- Tests have been authored but have not been executed.

Do not mark BERSA AI operational until the compute service, active model, binding, server integration, automated tests and end-to-end streaming checks are all complete.


## Compute service implementation added

The private service-side implementation is now present:

- `src/native-compute-handler.ts` implements the internal health and chat endpoints, request-size and payload validation, and the existing SSE response format.
- `src/r2-native-compute-service.ts` composes the handler with the native engine manager and the BERSA R2 artifact loader. Startup is lazy and only accepts a configured, explicit host-memory budget.
- `src/native-compute-handler.test.ts` covers the private protocol marker, readiness, streaming, malformed messages, size limits, methods and unknown paths.

The factory returns a `fetch` handler and its engine manager. A dedicated compute deployment can mount that handler behind a private Service Binding. It is intentionally not wired into the public app Worker or a public HTTP route.

## Remaining deployment prerequisites

A real deployment still requires a BERSA-controlled compute host with sufficient measured memory, an R2 bucket containing a registered active version, its matching tokenizer and passing validation report, plus a private Service Binding from the application Worker. No active trained artifact currently exists in this repository state, so this service cannot yet report ready or generate meaningful model responses.

The implementation and tests have been committed, but no local test suite or end-to-end deployment check has been run.


## Startup validation tests

`src/r2-native-compute-service.test.ts` now verifies that the R2 service refuses to initialize without an explicit memory budget, does not load artifacts at construction time, and reports not-ready when no registered active artifact can be loaded. This test file has been authored but not executed in this environment.


## Existing application chat route connection

The existing `src/server.ts` chat handler now recognizes an optional `env.BERSA_NATIVE_COMPUTE` Service Binding and gives it priority over the legacy private HTTP inference configuration. It passes the same validated conversation, generation limits and abort signal through the existing SSE chat response path.

Compatibility is preserved: if the native binding is not configured, the existing private endpoint path remains available. If the native binding is configured but unavailable, the request fails safely; it does not silently fall back to another AI vendor.

This is source-level route integration only. The Cloudflare Service Binding has not been configured in the deployed Worker, and the separate compute service still needs a suitable host and active trained model before this route can generate native BERSA responses.


## Artifact integrity gate

The model artifact manifest validator now also requires a valid creation timestamp, a positive safe parameter-byte count, at least one tensor, non-empty unique tensor names, positive tensor byte lengths, and non-empty shard lists. Shard keys must be unique across the manifest, offsets must remain contiguous, and checksums must fit the unsigned 32-bit range. These checks run before tensor payload loading. Tests for malformed dates, duplicate shard references and out-of-range checksums have been added; they have not been executed here.


## Model/tokenizer compatibility and memory preflight

The active loader now requires an explicit positive host-memory budget; it refuses before looking up or reading model artifacts when that budget is absent. Once the active manifest and tokenizer are found, it estimates the peak load requirement and checks the declared budget before allocating the model weights. This remains a configured-budget preflight, not an operating-system measurement of free RAM.

Tokenizer decoding now validates the serialized vocabulary layout, Unicode base-symbol entries, merge operand dependencies, merge ordering, duplicate merge pairs, and malformed merge records before constructing the encoder/decoder. The model loader still checks that tokenizer vocabulary size matches the architecture and validates all model tensor shapes and finite values.

Regression tests were added for missing memory budget, malformed tokenizer merge entries, and invalid vocabulary layout. These tests are authored but have not been run.


## Architecture-to-artifact gate

Before loading the tokenizer or allocating model weights, the active loader now compares the INT8 manifest against the selected architecture. It requires the exact expected parameter count, exact tensor count, every expected tensor name, and every tensor shape for embeddings, positional embeddings, normalization, attention and feed-forward layers. Unknown, missing, duplicated or mis-shaped tensors are rejected even when the manifest's own byte lengths and shard checksums are internally consistent.

A regression test changes the token-embedding descriptor to a different shape with the same element count; the artifact remains structurally valid but must fail the architecture gate. Tests have been authored but not executed.

## Phase 26 — Worker-side user identity verification foundation

Added `src/lib/bersa-worker-auth.ts` as a Worker-compatible bearer-token verifier. It obtains the token only from the Authorization header and asks the configured Supabase Auth `/auth/v1/user` endpoint to validate it. The returned user ID is taken only from that authenticated response; the Worker does not decode or trust unverified JWT claims. It uses the existing Supabase URL and publishable/anon key bindings and introduces no service-role key, new secret, or external AI provider.

The helper distinguishes missing credentials, rejected credentials, and unavailable/missing Auth configuration. It fails closed on Auth errors and applies a short request timeout. Unit tests cover missing/malformed credentials, successful validation, rejected tokens, and unavailable configuration.

Important: this commit adds and tests the reusable verification layer only. It is not yet attached to the chat, image, research, or conversation-persistence routes. The existing browser chat currently generates its response locally and calls the public research route separately; route enforcement must therefore be introduced only alongside the corresponding authenticated browser request changes and a separate machine-health contract, so existing user workflows and health checks are not broken. Tests have been authored but not executed.


### Phase 26 follow-up — authenticated image-generation route

The Worker now applies the Phase 26 identity verifier to `POST /api/bersa-ai/image`. Requests without a bearer access token are rejected with HTTP 401; rejected or expired tokens are also rejected, while an unavailable Supabase Auth validation endpoint fails closed with HTTP 503. The route continues to apply its existing origin, rate, prompt-size and payload checks after identity validation.

The BERSA AI browser page now obtains the current Supabase session access token and sends it in the Authorization header when requesting image generation. If there is no active session, the request is stopped in the browser with a sign-in message. No service-role key or new secret is introduced.

Worker tests now cover a verified image request, rejection without a session, invalid prompt handling after authentication, and cleanup of mocked global fetch state. These tests are authored but have not been executed. This change protects the image-generation endpoint only: the public documentary research endpoint remains public, and the chat route remains unchanged because the current browser chat does not call that endpoint. The existing image-generation implementation still uses its pre-existing Cloudflare Workers AI binding; this is separate from the independent BERSA language-model inference path.


## Phase 27 — Conversation persistence and account-isolation assessment

The current application does not yet have a server-side conversation store. The chat history module persists up to 30 conversations in browser localStorage under a per-account key, and the creation library also uses per-account localStorage keys. This is useful for separating normal account views in one browser, but it is not server-enforced authorization, is not synchronized across devices, and can be modified by the browser owner. It must not be described as secure cloud conversation storage.

The current repository tree contains no Supabase migration directory or conversation table in the generated database types, and the Worker environment inspected for this phase exposes no configured D1 binding or conversation-storage binding. Therefore no authenticated read/write/delete conversation API is being enabled yet: implementing one without a real persistent store and row-level ownership enforcement would create a misleading security boundary.

Required implementation sequence before enabling cloud conversation storage:

1. Select and provision the BERSA-controlled persistence backend (Cloudflare D1 is the preferred independent option if an actual D1 database and binding are provisioned; an existing Supabase database is an alternative for application data only, not for AI inference).
2. Add a migration for conversations with immutable owner ID, conversation ID, title, JSON/message payload, creation and update timestamps, bounded payload size, and indexes on owner plus update time.
3. Enforce ownership in every SQL statement using the authenticated `userId` derived by `authenticateBersaWorkerRequest`; never accept owner IDs from request JSON. Use parameterized statements and bounded pagination.
4. Add authenticated list/read/create/update/delete Worker endpoints with strict method, origin, body-size, schema and rate validation. Return 404 for records outside the authenticated owner's scope.
5. Update the browser chat to send the current access token, preserve local history during migration, and reconcile local/cloud state without silently overwriting newer conversations.
6. Test two-account isolation, missing/expired tokens, forged owner IDs, cross-account reads/updates/deletes, oversized payloads, concurrent updates and storage failures before enabling cloud persistence.

### Phase 27 corrective test fixture

The invalid-image-prompt Worker test now supplies the existing Supabase Auth configuration required by the Phase 26 authentication guard. Without that fixture, the request would stop at the missing-auth-configuration check and would not exercise prompt validation. The test remains authored but unexecuted.

No database, D1 binding, schema migration, conversation API, or cloud synchronization has been created or configured in this phase. The BERSA native inference engine remains separate from this storage decision.


### Phase 28 — D1 conversation schema prepared (not provisioned)

A first Cloudflare D1 migration has been added at `migrations/0001_bersa_conversations.sql`. It defines an owner-scoped conversation table with:

- composite primary key `(owner_id, id)`, preventing the same conversation ID from colliding across accounts;
- JSON-valid conversation payload with a 256 KiB per-conversation bound;
- bounded identifiers and title length;
- creation/update timestamps and optimistic-concurrency revision;
- an owner/update-time index for bounded account-scoped listing;
- a trigger preventing owner, ID, and creation-time reassignment.

Security contract for the future Worker repository: every SELECT, UPDATE and DELETE must include both the authenticated `owner_id` and the conversation `id`; INSERT must set owner_id only from the verified Worker identity. A client-supplied owner field must be ignored/rejected. Updates should include the expected revision in the WHERE clause and return a conflict when no row matches.

The migration is a schema artifact only. No D1 database has been provisioned, no `wrangler.jsonc` binding or database ID has been invented, and no cloud API or browser synchronization has been activated. Apply the migration only after the organization creates a D1 database and configures its real binding. A later implementation phase must add and test the repository/API layer before the UI uses cloud persistence.


### Phase 29 — Owner-scoped D1 repository implementation (not activated)

Added `src/lib/bersa-conversation-repository.ts`, a D1 repository abstraction for listing, reading, creating, updating and deleting conversations. Every SQL operation carries the owner ID in its predicate or insert values. Listing uses bounded keyset pagination (maximum 50 rows). Payloads are serialized and byte-limited to the schema's 256 KiB maximum. Updates require an expected revision and increment it atomically; a missing row or stale revision produces a conflict without revealing whether another account owns the record.

The repository accepts the owner ID as a trusted argument. Its future Worker route must obtain that value exclusively from `authenticateBersaWorkerRequest()`; it must never forward an owner ID supplied by the browser. The module does not itself authenticate callers and must not be exposed directly to untrusted request data.

Added `src/lib/bersa-conversation-repository.test.ts` covering owner predicates, trusted owner binding on create, optimistic update predicates, delete isolation, bounded pagination, oversized payload rejection and invalid revision rejection.

This phase intentionally does not add API routes, browser synchronization, or a Wrangler D1 binding. No D1 database ID exists in the repository configuration, so the repository is not instantiated in production. The tests are authored but have not been executed; type-check/build status is unverified.


### Phase 30 — Authenticated conversation Worker API (not yet cloud-enabled)

Added `src/lib/bersa-conversations-api.ts` and routed `/api/bersa-ai/conversations` plus its item paths from the existing Worker in `src/server.ts`.

The API contract is:

- `GET /api/bersa-ai/conversations`: owner-scoped, bounded keyset-paginated list;
- `POST /api/bersa-ai/conversations`: create, with owner identity derived only from verified Supabase Auth;
- `GET /api/bersa-ai/conversations/:id`: read only within the authenticated owner scope;
- `PUT /api/bersa-ai/conversations/:id`: update with expected revision;
- `DELETE /api/bersa-ai/conversations/:id`: owner-scoped delete.

The handler validates HTTP methods and same-origin requests, verifies the bearer session before touching D1, rejects client-supplied `ownerId`/`owner_id`, bounds request bytes, validates pagination input, returns 409 for revision conflicts, and uses no-store/nosniff response headers. A missing D1 binding returns 503; the route does not fall back to local fake storage, Supabase AI, Gemini, or another inference provider.

Added `src/lib/bersa-conversations-api.test.ts` for missing-session rejection, absent D1 binding, cross-origin rejection, forged owner rejection and trusted identity propagation on create. These tests are authored only and have not been executed.

The existing browser chat has not yet been switched to this API. No D1 database or Wrangler binding is configured, so authenticated users will receive a controlled 503 until the organization provisions D1 and configures the real binding. No deployment was performed or checked. The next integration step must preserve local history, send the active access token, and reconcile cloud/local revisions without data loss.


### Phase 31 — Browser synchronization adapter prepared (not activated)

Added `bersa-ai/src/chat-cloud-sync.ts` with browser-side functions to list, create, update and delete cloud conversations. The adapter obtains its bearer token from a caller-supplied current access token, never stores credentials, strips generated image data before persistence, preserves text messages and research metadata, and sends the expected revision on updates. It surfaces HTTP 409/503 errors instead of silently overwriting or pretending synchronization succeeded.

Added `bersa-ai/src/chat-cloud-sync.test.ts` for bearer-header transmission, image-data exclusion, cloud-to-local mapping, optimistic revision submission, missing-session handling and the unconfigured-D1 response.

The existing `src/routes/bersa-ai.tsx` still uses its current per-account localStorage history and has not been switched to this adapter. This is intentional: D1 has not been provisioned, and activating cloud synchronization before a real binding exists would turn a safe local workflow into avoidable errors. The next step is a guarded UI integration that retains local history, only syncs when the authenticated API is available, records cloud revisions, and resolves conflicts without deleting or overwriting local conversations.

Tests are authored but have not been executed. No deployment was performed or checked.


### Phase 32 — Local/cloud reconciliation engine (prepared, UI not activated)

Added `bersa-ai/src/chat-history-sync.ts`. It compares local and cloud conversation timestamps, uploads local-only records, updates older cloud records using their expected revision, downloads newer cloud records, and keeps both sides' records when no deletion is explicitly requested. Per-record revision conflicts are reported and the local copy is retained. A cloud-list failure (including the current unconfigured-D1 503) is surfaced to the caller; local storage is not cleared or replaced.

The cloud adapter now also returns the revision map from the list endpoint, allowing optimistic updates to use the exact revision returned by D1. Added `bersa-ai/src/chat-history-sync.test.ts` for local-only upload, cloud-only download, newer-local update, newer-cloud selection, unconfigured storage and revision conflict behavior.

This phase adds the reconciliation logic and tests only. The Chat page has not yet invoked it: doing so before D1 exists would repeatedly encounter 503 responses, and activating automatic writes without an explicit UI lifecycle guard could race with messages being generated. Local per-account history remains the active source of recovery. Tests are authored but have not been executed; no deployment was performed or checked.


### Phase 33 — Manual synchronization integrated in the Chat UI

The existing `src/routes/bersa-ai.tsx` now imports the reconciliation adapter and exposes an explicit **Synchroniser l'historique** action in the conversation sidebar. It is available only when a signed-in user is present and the local account history has finished loading. The handler obtains the current Supabase Auth access token at click time, verifies that the session user matches the page account, and checks the session again before applying results.

Synchronization is manual and opt-in; it does not run on page load, during generation, or for guest sessions. The local history remains persisted through the existing localStorage mechanism. A failed API call leaves that local history intact and displays a status message. Revision conflicts are reported rather than silently overwritten. The state merge also keeps any local conversation modified while a sync request was in flight. Local image attachments are retained in memory when a newer cloud text version is downloaded; image data itself is not uploaded to D1.

Added a test that checks local image attachment preservation during a cloud download. The UI integration has been committed but not built or browser-tested. D1 is still not provisioned/configured, so the manual action will report the controlled API 503 until the binding exists. No deployment was performed or checked.


### Phase 34 — D1 revision integrity migration

Added `migrations/0002_bersa_conversations_revision_guard.sql`. It replaces the v1 automatic AFTER trigger with a strict BEFORE UPDATE guard aligned with the repository's compare-and-swap statement. A content update must advance the revision by exactly one; metadata-only updates cannot alter the revision. Revision rollback, jumps, content updates without a revision increment, and metadata-only revision tampering are rejected by SQLite.

The migration is additive and must be applied after `0001_bersa_conversations.sql`. It does not provision a D1 database, add a Wrangler binding, or change the existing Worker configuration. The current repository update already increments the revision and updates `updated_at` in the same SQL statement, so no application behavior or API contract was changed.

Validation performed: an isolated local SQLite simulation applied the v1 schema/trigger and the v2 migration, confirmed a repository-style update succeeds, and confirmed the three invalid revision transitions are rejected. This is a local SQL simulation only—not a test against a provisioned Cloudflare D1 database. Automated project tests, build, and deployment were not run.


### Phase 35 — Complete cloud pagination

The cloud adapter no longer reads only the first 50 conversations. `listCloudChats` follows the D1 keyset cursor until the API reports the end of the collection, collecting each page's conversation records and revision numbers before reconciliation begins.

Safety properties:
- every page uses the same authenticated bearer token;
- the cursor is URL-encoded as JSON and sent to the existing owner-scoped API;
- malformed cursors and repeated cursors fail the synchronization instead of returning a misleading partial history;
- a hard ceiling of 1,000 pages prevents unbounded pagination;
- records are deduplicated by conversation ID before mapping;
- no local record is deleted if any page fails, because reconciliation starts only after the complete list succeeds.

Added adapter tests for multi-page retrieval, revision collection and repeated-cursor rejection. Tests are written but have not been executed. This change does not yet synchronize deletion tombstones: local deletion remains local-only until a separate durable tombstone design is implemented, so a cloud copy can reappear on a later sync. D1 remains unprovisioned and no deployment was performed.


### Phase 36 — Durable conversation deletion

Conversation deletion now uses a soft-delete tombstone instead of physically erasing the D1 row.

Implementation:
- Migration `0003_bersa_conversations_soft_delete.sql` adds nullable `deleted_at`.
- The owner-scoped repository DELETE operation records `deleted_at` and advances `updated_at`; it does not erase the conversation row or its payload.
- The existing keyset listing includes active rows and tombstones in the same updated-at timeline, so tombstones are paginated and cannot be missed merely because the history is large.
- Single-conversation GET and optimistic UPDATE exclude deleted rows.
- The browser adapter separates tombstones from active conversations.
- Reconciliation removes stale local copies when the cloud reports a tombstone and does not attempt to recreate those IDs.
- In the signed-in UI, deletion is applied locally only after the authenticated cloud DELETE succeeds. If the session or cloud service is unavailable, the local conversation is retained and an error is shown. Guest deletion remains local to that device.

Data-retention note: soft-deleted payloads remain in D1 for now; this phase prevents resurrection but does not yet implement permanent purge or a user-facing restore workflow. Re-creating the same conversation ID is intentionally blocked by the existing primary key.

Operational note: migration 0003 must be applied to the BERSA-controlled D1 database before this updated repository can run against it. D1 is not provisioned in the current project context, so no migration was applied and no cloud deletion was exercised against a live database. Tests were added/updated but have not been run. No deployment was performed.



#### Phase 36 corrective hardening — account-switch safety

The Chat deletion handler now refuses to run while the displayed history namespace is still loading. For signed-in users it validates the current Auth identity before issuing the cloud soft-delete and validates the identity again after the network request returns, before changing in-memory/local history. This prevents a stale sidebar action from deleting a conversation belonging to a different account after an account switch or from applying a delayed response to the newly loaded account's UI.

If the post-request identity check fails, the UI leaves the local history untouched and reports that the account changed. Guest deletion remains scoped to the loaded guest namespace.

This is a source-level guard. No browser interaction test, project test suite, build, D1 migration application or deployment check was run for this corrective change.


## Phase 37 — Corbeille sécurisée et récupération des conversations

La corbeille exploite les tombstones de la phase 36 sans modifier le moteur de génération BERSA AI.

- Le dépôt D1 expose une liste owner-scoped des conversations supprimées, une restauration qui retire le tombstone et incrémente la révision, et un effacement définitif limité aux lignes déjà supprimées.
- L'API Worker expose la liste authentifiée `GET /api/bersa-ai/conversations/trash`, la restauration `POST /api/bersa-ai/conversations/:id/restore` et l'effacement irréversible `DELETE /api/bersa-ai/conversations/:id/permanent`.
- L'identité propriétaire provient exclusivement de la session vérifiée côté Worker. Les opérations de corbeille n'acceptent aucun identifiant de propriétaire fourni par le navigateur.
- L'interface BERSA AI ajoute une corbeille avec les actions Restaurer et Effacer définitivement. L'effacement définitif demande une confirmation explicite. Les opérations vérifient le compte avant et après les échanges réseau.
- L'historique local crée désormais une copie de sauvegarde avant chaque écriture. Si la donnée principale est corrompue ou si une interruption survient pendant son remplacement, le chargement tente de récupérer la dernière copie valide. Les échecs de quota restent signalés par le mécanisme de retour booléen existant.

Limites opérationnelles à respecter :
- La corbeille synchronisée nécessite que la base Cloudflare D1 BERSA soit provisionnée et que les migrations 0001, 0002 et 0003 soient appliquées. Le dépôt ne crée ni n'invente de base, d'identifiant ou de binding.
- Les comptes invités disposent d'une corbeille locale sur l'appareil courant, avec restauration et effacement définitif explicite. Cette corbeille ne se synchronise pas entre appareils sans compte authentifié.
- La liste de corbeille des comptes authentifiés suit maintenant tous les curseurs de pagination, avec une limite de sécurité contre les boucles.
- Des tests unitaires couvrent maintenant la pagination cloud, la corbeille invitée et la récupération de sauvegarde. Ils ont été ajoutés mais ne sont pas encore exécutés; aucune migration D1 ni aucun déploiement n'a été effectué.



## Storage-neutral compute composition

`src/native-compute-service.ts` now exposes `createBersaNativeComputeService`. It accepts the provider-neutral `BersaArtifactStore` contract rather than requiring an R2 binding. A BERSA-controlled host can therefore supply a local-disk store or another private store without changing the model loader, tokenizer, native runtime, internal HTTP handler or application-side Service Binding protocol.

The existing `createBersaR2NativeComputeService` remains available for an environment that intentionally chooses R2. It is not replaced, and the public application Worker is not changed to load model weights.

The storage-neutral factory still requires an explicit measured host-memory budget and a registered, validated active model version. It loads lazily, refuses readiness when artifacts are absent or validation fails, and does not initialize random weights as a conversational fallback.

This is a reusable compute-service composition layer, not a running server or a production deployment. A host-specific listener, durable artifact store, actual trained weights, resource benchmark and private network binding are still required before the Chat can generate model responses.


### Private filesystem storage adapter

`src/file-artifact-store.ts` now implements the same artifact-store contract for a BERSA-controlled compute machine. It confines keys to a configured root directory, rejects absolute/traversal/empty path segments, returns `null` for missing artifacts, writes with restrictive file permissions and publishes each file through a same-volume atomic rename. Tests cover binary round-trips, missing objects, traversal rejection and replacement.

The storage root must be owned by the BERSA service account and not writable by untrusted users. This adapter supplies durable local artifact access; it does not provision the machine, create trained weights or expose a network listener. The compute host must still be deployed and connected through a separately secured private transport.

## Contract hardening — validation CI

The internal health endpoint now returns HTTP 503 unless the native provider is healthy and the active version ID is valid. JSON content types are case-insensitive and may include MIME parameters. Null/array payloads, non-JSON bodies, malformed messages, invalid generation parameters and oversized requests are rejected before engine startup.

The default request body limit is 256,000 bytes to support bounded multi-message context. The handler's requested-token ceiling is aligned to 4,096 with the application Service Binding adapter; the loaded runtime's own `maximumNewTokens` remains the effective cap. This is a request ceiling, not a promise that the model can emit 4,096 tokens.

The native compute service tests and all existing project checks passed on commit `978b556ea22cc9a4f69cd660690d128d7c0bb73a`, CI run `49610921805` (TypeScript, automated tests, conversation tests, BERSA-LM/training tests, production build and final workflow checks).

The host, private network binding, trained weights and active model are still external deployment prerequisites. No production deployment was performed.

## Infrastructure option assessed — Cloudflare Containers

A possible deployment route, compatible with the existing Worker gateway, is a **separate compute Worker** that manages a Cloudflare Container through a Durable Object. The existing BERSA application Worker could call that compute Worker through its existing Service Binding provider. The container would run the BERSA native HTTP handler; the application Worker would remain the public gateway.

Current Cloudflare documentation states:
- Containers require a Workers Paid plan.
- Published instance types range from 256 MiB to 12 GiB RAM, up to 4 vCPU and 20 GB disk.
- A Container is accessed through its Durable Object; the DO starts it and forwards requests to its port.
- Container disk is ephemeral by default; persistent model artifacts require an external store such as R2 or a supported persistent mount.

Official documentation:
- https://developers.cloudflare.com/containers/
- https://developers.cloudflare.com/containers/platform/limits/
- https://developers.cloudflare.com/containers/api/durable-object-container/
- https://developers.cloudflare.com/containers/platform/pricing/

**Important limits for BERSA:** the documented instance resources are CPU, memory and disk; no GPU instance option is listed in the current published instance types. This may be suitable for an inference proof of concept, but training the model from scratch on CPU must be benchmarked and is not assumed to be practical. A 1 GiB instance must not be declared sufficient until real peak-memory telemetry passes on the actual model and workload.

**Decision not yet made:** no Containers configuration, Durable Object binding, Dockerfile, Service Binding, R2 bucket name or deployment was added. The existing `wrangler.jsonc` remains unchanged. This option requires confirmation that the BERSA Cloudflare account has Workers Paid access and approval of the resource/cost profile. If not, a separate BERSA-controlled Linux host is required.

### Host memory configuration guard

The R2-backed compute service now validates that `availableMemoryBytes` is a positive safe integer, matching the storage-neutral service. Missing, zero, negative, fractional, or non-finite values are rejected before service construction. Tests cover missing, zero and NaN budgets.

Full CI passed on commit `1953bd6c36e8b1d270ce661b4f11800ea4aa4b4d`, run `49611353736`: TypeScript, automated tests, conversation tests, BERSA-LM/training tests, production build and final workflow checks.

This is only configuration validation. It does not measure the actual host's available RAM or prove that the 1 GiB target is achievable.


## Default deployment: BERSA-owned local Linux host (no paid subscription)

The default target is a BERSA-controlled computer or Linux server that already exists and can be operated without a recurring hosting subscription. Run the native compute handler with the free Node.js or Bun runtime, keep model artifacts and checkpoints on a protected local filesystem, and expose the handler only on a private interface/network. The application Worker remains the public gateway; it must not load the full model itself. A secure tunnel or private network path may be used only if it does not introduce a mandatory paid service. Do not expose the compute handler directly to the public Internet.

R2 and Cloudflare Containers are optional integrations, not prerequisites. No paid Cloudflare plan, hosted GPU, commercial inference API, paid model endpoint or paid storage is part of the default architecture. The repository still needs a local filesystem implementation of `BersaArtifactStore`, with path confinement, atomic writes, permissions, integrity verification and restart/recovery tests, before this host mode can be called ready. The existing R2 adapter remains optional and must not be treated as the only storage path.

This removes subscription dependency, not the need for physical compute resources. If no BERSA-controlled computer/server is available, the native model cannot run yet. No code or configuration can manufacture CPU, RAM, disk, electricity or network access.

## Offline-first behavior

Local model inference and local application features should work without Internet once their assets are installed. Google, Wikipedia, official websites and social networks are optional research connectors. A connector failure must produce a clear source/research warning and must not disable local chat or local document editing. External sources must be linked and identified; the model must not fabricate a successful lookup when offline.


## Local filesystem artifact store — implementation validated

`../model/filesystem-artifact-store.ts` provides a BERSA-owned Node.js/Bun disk adapter for `BersaArtifactStore`. It requires an absolute root, rejects unsafe keys and symbolic links in the artifact tree, uses restrictive directory/file modes, writes through exclusive temporary files and atomically renames completed bytes into place. It returns independent byte copies. It is deliberately not exported from the shared model barrel, preventing accidental `node:fs` inclusion in Worker/browser bundles. Tests cover persistence, replacement, missing keys, path traversal and symbolic-link rejection.

CI succeeded on commit `02a39ad5d522cdc7dbdcd0a582d4139e5d177d92` (run `49612952248`): TypeScript, automated tests, BERSA conversation tests, BERSA model/training tests, production build and final checks all passed. This validates the adapter and repository build only. The adapter is not yet wired into the native engine manager or installed on an actual BERSA host.


## Local-disk native compute composition — validated

`../src/filesystem-native-compute-service.ts` is the explicit Node.js/Bun host entry point. It composes `createBersaFilesystemArtifactStore` with the existing storage-neutral `createBersaNativeComputeService`, retains lazy model loading and all active-version, integrity and memory-budget gates, and exposes the same private `fetch`/SSE contract. It does not require R2, a Cloudflare binding, a hosted AI API or a paid subscription. Tests verify lazy startup, not-ready behavior with no active artifact, and rejection of an invalid memory budget.

CI succeeded on commit `95247f012f169239179644834da5f2ef220875b3` (run `49613276902): TypeScript, automated tests, BERSA conversation tests, BERSA model/training tests, production build and final checks all passed. The service has not been installed or started on a real Linux host, and no trained model artifact is available yet.


## Target storage: Supabase Storage (not local disk)

The code repository is the source of truth for implementation; Supabase is the persistent data layer. `../model/supabase-artifact-store.ts` implements the `BersaArtifactStore` contract over a Supabase Storage bucket, with a configurable prefix, binary download/upload, upsert, missing-object handling and path traversal rejection. `../src/supabase-native-compute-service.ts` composes it with the existing native service. A server-authorized bucket client must be injected by the runtime. Never embed a service-role key in GitHub source or browser bundles; use RLS/user-scoped access or a server-side secret. Model weights/checkpoints are binary data and belong in Supabase Storage, not Git commits.

No physical BERSA server is required by this design. The app's existing serverless runtime performs execution. This is not unlimited compute: before enabling full inference/training, benchmark actual CPU time, memory, request duration, artifact transfer sizes and free-tier quotas. If the runtime cannot sustain the operation, split the work into bounded resumable jobs and use client-side WebGPU/WebAssembly only as an optional compute path where supported; do not silently add paid infrastructure.


## Mise à jour de pilotage — décision GitHub + navigateur (15 décembre 2026)

Cette décision remplace les propositions historiques de ce document qui exigent un hôte Linux/Node/Bun, un système de fichiers serveur, R2, Supabase Storage ou Cloudflare Containers :

- GitHub est la source de vérité du code et des ressources techniques versionnées compatibles avec ses limites ; le lecteur navigateur GitHub demeure en lecture seule et vérifie les tailles/chemins, tandis que le chargeur vérifie les SHA-256.
- BERSA-LM doit s'exécuter sur l'appareil de l'utilisateur dans le navigateur : WebGPU en priorité, puis WASM/JavaScript si l'appareil le permet.
- Aucun serveur physique, service d'inférence tiers, stockage R2/Supabase, ni disque local serveur ne constitue un prérequis de la cible.
- GitHub Actions peut exécuter des tâches ponctuelles dans les limites de quotas ; il ne remplace pas un moteur d'inférence permanent et ne garantit pas une capacité GPU ou un entraînement complet.
- Le dépôt actuellement public ne doit contenir aucune conversation, donnée personnelle ou document confidentiel. Les écritures dans un dépôt privé ne sont pas disponibles depuis le navigateur sans un flux d'autorisation sûr ; aucun jeton ne doit être exposé côté client.
- Les modules R2, Supabase Storage, filesystem et service privé sont des prototypes historiques. Ils ne doivent pas être activés comme chemin obligatoire. Leur retrait du graphe de dépendances fera l'objet d'une modification séparée, après vérification des imports et tests.
- La présence du code natif ne prouve pas l'existence de poids entraînés. L'inférence réelle, la mémoire et la compatibilité doivent être mesurées sur appareils réels.

**Statut de ce document : référence historique pour les contrats de service privé ; non applicable comme procédure de déploiement de la cible actuelle.** Pour la décision en vigueur, suivre docs/ARCHITECTURE_GITHUB_BROWSER.md.
