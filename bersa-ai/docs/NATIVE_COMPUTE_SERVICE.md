# BERSA private compute service contract

## Purpose

The Cloudflare application Worker remains the public application gateway. It should not attempt to load the 110M-parameter float32 model. A separate BERSA-controlled compute deployment owns model loading and token generation. The application reaches it through a Cloudflare Service Binding.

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
4. Keep R2 bucket access and model artifact permissions on the compute side. The browser must never receive bucket credentials or model storage secrets.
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


## Cryptographic shard integrity (manifest v2)

New INT8 artifact bundles are written as manifest version 2. Each shard carries both the legacy 32-bit corruption check and a lowercase SHA-256 digest of its exact bytes. The loader verifies the byte length, legacy checksum and SHA-256 digest before accepting each shard; an altered shard is rejected before dequantization. The active-model loader refuses older manifest versions so an unprotected legacy bundle cannot be activated accidentally.

This protects shard payload integrity in transit and at rest. It does not authenticate who published a manifest, prove corpus licensing, validate model quality, or replace access controls and signed release provenance. A separate signed bundle/release attestation remains a future hardening step. SHA-256 regression tests have been added but have not been executed.


## Full bundle consistency gate

Tokenizer publication now also writes `bundle-integrity.json`, binding the exact model manifest bytes and tokenizer bytes to SHA-256 digests and the expected model name. Before loading weights, the active loader validates this record and verifies the manifest digest; before decoding the tokenizer, it verifies the tokenizer digest. The active loader therefore rejects a missing, malformed or mismatched bundle record.

This is a tamper/corruption consistency check, not a digital signature: because the record is stored beside the artifacts, an actor with write access to the whole bucket could replace both the files and their digest record. A future release-signing phase must anchor a signature or trusted digest outside the writable artifact bundle. SHA-256 regression coverage has been added for tokenizer alteration and for a manifest whose digest is deliberately updated so the independent architecture gate is still exercised. Tests remain unexecuted.


## Trusted release signature (ECDSA P-256)

A bundle integrity record alone is not an authenticity guarantee because an actor with write access to the artifact bucket could replace both the artifacts and their hashes. The release-signature module now signs the exact `bundle-integrity.json` bytes with ECDSA P-256 / SHA-256 and writes `bundle-signature.json`.

The private signing key must remain offline in BERSA's controlled release process. It must never be stored in R2, shipped to the browser, or placed in the public application Worker. The active model loader requires a trusted public JWK supplied through trusted deployment configuration/source (the key is not fetched from the artifact bucket) and verifies the signature before loading tokenizer or model weights. The public key must be pinned and rotated through a controlled BERSA release procedure.

Packaging order is: write INT8 model shards and manifest; write tokenizer and bundle integrity record; sign the exact integrity-record bytes with the offline private key; register and validate the version; only then promote it. If any model or tokenizer bytes change, regenerate the integrity record and sign again.

Tests now generate an ephemeral ECDSA key pair, sign a test bundle, and check rejection of a forged signature. This is test scaffolding only; no production signing key or trusted public key has been provisioned. Tests have not been executed.


### Offline key lifecycle

The signing module exposes helpers to generate an ECDSA P-256 key pair in an offline BERSA-controlled environment, export the public JWK for trusted compute configuration, import a PKCS#8 private key for signing, and sign a completed bundle. The private key must be backed up and access-controlled outside the application and R2. Never commit the private key or place it in Worker variables exposed to the public application. Only the public JWK is supplied as `releasePublicKey` to the active model loader.

The compute deployment must pin that public key in trusted configuration. It must not accept a key supplied by a browser request, a model manifest, R2 metadata or the signed bundle itself. Key rotation requires a controlled deployment of the replacement public key and a newly signed model bundle. The trust policy supports multiple pinned public keys, an explicit accepted-key list and a revoked-key list. Signature format v2 binds the stable key ID and exact integrity-record bytes to the signature. During rotation, deploy old and new public keys together and accept both; sign a new bundle with the replacement key; then remove the old key from the accepted list and add its ID to the revoked list. Revocation takes effect only after the updated trusted policy is deployed to the compute service. A policy stored beside the artifacts is not trusted.


### Release key rotation and revocation (signature v2)

The active loader now accepts a `releaseTrustPolicy` supplied by trusted compute configuration. It contains a map of public JWKs keyed by stable IDs, an explicit `acceptedKeyIds` list and a `revokedKeyIds` list. The signed record identifies its key ID, and the signature covers a domain-separated payload containing that ID and the exact integrity-record bytes. Legacy signature format v1 is rejected by the active loader.

Controlled rotation procedure:
1. Generate the replacement key pair in the offline BERSA release environment.
2. Deploy a trust policy containing both old and new public keys, with both IDs accepted and neither revoked.
3. Sign and publish a new model bundle using the replacement private key.
4. Validate the new bundle and promote the new model version.
5. Remove the old ID from accepted keys and add it to revoked keys in trusted compute configuration.
6. Retain the old private key only as required by BERSA's controlled archival policy; never re-enable a compromised key.

The trust policy itself must be version-controlled and deployed through a protected BERSA configuration/release process, not loaded from R2, a model artifact, or a browser request. Revocation cannot take effect until the compute service receives the updated policy. The implementation currently has no remote revocation service or automated key-management vault. Tests cover overlapping-key rotation, rejected keys, and revoked keys; they are authored but have not been executed.


## Signed release audit trail (Phase 22)

`model/release-audit.ts` adds a provider-neutral audit log for BERSA model lifecycle events. Each event records the model, monotonically increasing sequence, lifecycle action, version ID, timestamp, previous event hash and signing key ID. The event hash is SHA-256 over a deterministic, domain-separated representation; ECDSA P-256 signs that hash. Verification checks every event from genesis, chain continuity, event hashes, signatures, accepted keys and revocations.

Supported event labels include version registration, validation, promotion, rollback and revocation. The audit API is exported from the model package. It is deliberately separate from the registry's existing promotion/rollback functions at this stage: callers must explicitly append the corresponding event after the lifecycle operation. Automatic transactional coupling to registry changes is not claimed.

### External checkpoint requirement

The audit checkpoint (sequence and final event hash) is the trust anchor. BERSA must keep the latest checkpoint outside the artifact bucket, in protected deployment/release configuration or another independently controlled store. After appending an event, persist the returned checkpoint externally before the next append. Append refuses a stale checkpoint if the R2 head has advanced. Verification requires the externally trusted checkpoint and rejects a missing, modified, reordered or truncated chain.

R2 alone cannot provide immutable or atomic append-only semantics. The current adapter uses read-then-write and therefore assumes a single controlled writer; concurrent writers require a serialized release coordinator or a storage primitive with conditional writes. A crash after event/head write but before external checkpoint update requires an explicit recovery procedure; do not silently reset the checkpoint. The audit log is tamper-evident relative to the external checkpoint, not independently immutable.

Tests cover a valid multi-event chain, altered event content, mismatched checkpoints, stale append attempts and revoked signing keys. Tests are authored but have not been executed. The audit API is not yet automatically invoked by model registry operations, and no external checkpoint store or release coordinator is configured.


## Inference memory and cancellation guard (Phase 23)

The bounded runtime now estimates the fixed Float32 memory used by one request's KV cache, attention scratch arrays and final vocabulary logits. It exposes both the estimate and configured generation-memory ceiling in runtime status, and refuses construction when the estimate exceeds that ceiling. The optional `maximumGenerationMemoryBytes` runtime setting defaults to `maximumWeightBytes` for compatibility; compute deployments should set a separately measured and deliberately budgeted value. This estimate does not include JavaScript object overhead, transient matrix allocations, garbage-collector headroom or host-level contention; the compute host must reserve additional memory.

The asynchronous token generator now checks cancellation while rebuilding the sliding KV cache and immediately before additional model steps, in addition to its existing checks between tokens and during prompt processing. The runtime continues to enforce one concurrent request, bounded prompt context and maximum generated tokens. Cancellation is cooperative: a synchronous matrix operation already in progress cannot be preempted until it returns.

Regression tests cover the memory estimate, runtime status reporting and fail-closed rejection when the generation memory budget is too small. Existing streaming cancellation tests remain in place. Tests have been authored but have not been executed.


## Conversation isolation and temporary-data boundary (Phase 24)

The chat archive key is now derived through `getChatHistoryStorageKey(ownerId)`. Authenticated account IDs are URL-encoded into distinct localStorage namespaces, avoiding accidental key collisions and preventing one signed-in account from restoring another account's archive on the same browser profile. The legacy key format is preserved for ordinary UUID-style account IDs, so existing signed-in archives remain readable. The unauthenticated `guest` namespace remains device/browser-local and is shared by guest use in that browser; it is not an identity boundary between different people using the same browser.

When the authenticated account namespace changes, the chat page aborts the previous in-flight generation, clears transient composer/loading state, and only then restores the selected namespace. This reduces cross-account UI carry-over. Generation cancellation remains cooperative and does not erase already persisted chat history. Chat persistence continues to exclude generated image payloads.

The existing local knowledge store scopes reads and writes by its `owner` field and checks ownership before deleting an item. Conversation recall is a pure function over the chat list supplied by its caller; the route must continue to supply only the current account's chats. These browser-side controls do not replace server-side authorization. Any future server conversation endpoint must derive the owner from a verified session and must never trust a caller-supplied user ID.

Regression coverage has been added for distinct account storage keys, encoded-key collision resistance, and the preserved guest namespace. Tests are authored but have not been executed. This phase does not add a remote conversation store, cross-device chat synchronization, automatic retention expiry, or server-side deletion; those require an explicit data-retention and authenticated API design.


## Phase 25 — API identity and authorization audit

A source audit of the current Worker routes found an important distinction that must be preserved in the security plan:

- The browser chat page currently builds its conversation from local state and invokes browser-side research; the inspected `sendMessage` flow does not call `/api/bersa-ai/chat` for each user message. The server chat endpoint remains available for the private inference service and is also referenced by the existing health workflow.
- The Worker chat, image, and research handlers currently validate method/origin, apply an in-memory IP-based request window, and validate request bodies, but the inspected handlers do not independently validate a Supabase user session.
- The existing `requireSupabaseAuth` TanStack middleware already verifies bearer JWT claims with Supabase `auth.getClaims` and derives `userId` from the verified token. It is a function middleware and is not automatically applied to the standalone Worker dispatch in `src/server.ts`.
- The existing unauthenticated chat health workflow and tests currently call the Worker chat endpoint without a user token. Enabling mandatory user authentication on that endpoint without updating its operational contract would break those checks.

Therefore no blanket authentication switch was made in this audit step: it would risk breaking the current health workflow and does not, by itself, secure the browser-local conversation store. The safe implementation sequence is:

1. Extract a Worker-compatible bearer-token verifier that reuses the existing Supabase URL and publishable key bindings and validates claims server-side; never trust a body-supplied `userId` or `owner`.
2. Add authenticated, owner-scoped conversation persistence endpoints; derive the owner only from verified claims and apply the same ownership predicate to read, update, and delete operations.
3. Keep a separate narrowly scoped machine-health contract for infrastructure monitoring, with no conversation content and no user data; do not use it to bypass user authorization for chat operations.
4. Update browser callers to send the current access token and handle expired sessions without exposing tokens in logs or response bodies.
5. Add tests for missing, malformed, expired, and valid tokens; cross-account read/update/delete attempts; and health-check behavior.

Current status: this is a verified security gap and implementation plan, not a completed authorization fix. No new secret, external AI provider, or AI inference dependency has been introduced. The existing Supabase identity system is used only as the application's current authentication mechanism; it is not an AI provider. Tests for this audit have not been executed.
