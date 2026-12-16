# BERSA-LM-110M — architecture contract

## Target

A BERSA-controlled decoder-only Transformer with a target of 111,204,864 trainable parameters (approximately 111.20 million), using a 32,000-token vocabulary and a 2,048-token context window.

| Component | Configuration |
|---|---:|
| Transformer blocks | 12 |
| Hidden dimension | 768 |
| Attention heads | 12 |
| Feed-forward dimension | 3,072 |
| Vocabulary | 32,000 |
| Context window | 2,048 |
| Embeddings | Tied token/output embeddings |
| Weight format target | Float32; optional symmetric INT8 quantization |

## Independence contract

The model specification and parameter counter use only TypeScript and platform primitives. No external model API, hosted inference endpoint, model SDK, or downloaded model weights are required by this from-scratch model definition.

The target model weights, tokenizer vocabulary, training corpus, checkpoints, evaluation sets, and inference implementation are intended to be controlled by BERSA. Third-party open models may be studied as comparisons, but their weights are not part of this from-scratch model definition.

## Public API

Import native model primitives through `bersa-ai/model/index.ts`. This entry point exports architecture, tokenizer, dataset, initialization, forward inference, reverse-mode training, checkpoints, text generation, quantization, artifact storage, runtime, corpus admission, source review and streaming-training APIs.

## Implemented foundations

- Validated decoder-only architecture configuration and deterministic parameter counter.
- Deterministic BPE tokenizer training and portable tokenizer checkpoints.
- Dataset construction with tokenizer training on the training split only and separate validation/test splits.
- Native Float32 tensor operations, causal attention, decoder blocks and forward inference.
- Reverse-mode autodiff, next-token cross-entropy, AdamW, gradient clipping and deterministic epoch training.
- From-scratch corpus-to-training orchestration for explicitly authorized records.
- Binary model and training checkpoints, including AdamW moments, optimizer step and optimizer hyperparameters.
- Durable epoch checkpoints, journal publication and restoration/resumption from the latest validated checkpoint.
- Bounded two-pass stratified epoch sampling by dossier and language, with explicit failure when the configured cap cannot represent every observed group.
- Current rights-ledger revalidation before each epoch in the server-exposed persisted-corpus training and resume paths.
- Single-pass overall, per-language and per-dossier held-out validation metrics persisted in the epoch journal and directly consumable by the promotion quality gate.
- SHA-256 checksums over exact persisted corpus-batch bytes, verified by admission and every training-stream read; legacy batches without trusted checksums are blocked and must be re-ingested from reviewed sources rather than retroactively blessed.
- Greedy and temperature/top-k autoregressive token generation with KV caching.
- INT8 quantization, artifact validation/loading, bounded inference runtime and storage adapters, including private filesystem storage for a BERSA-controlled Node/Bun host.
- Source discovery, metadata inspection, document extraction, human-rights review, approved-record admission and corpus streaming components. These components do not themselves prove that any external source grants training rights.
- Test-only end-to-end smoke coverage now exercises synthetic fixture preparation, training, held-out evaluation, durable checkpoint restoration, optimizer-state continuation and native token generation.

## Phase 1 — verified test boundary

Commit `514ff70253551bf35328b05407230dc933f9b32d` passed the repository CI on branch `icon-512.png`:
- TypeScript verification: success.
- Automated tests, including conversation, model training and image-engine tests: success.
- Production build: success.
- Engine-independence verification: success.
- Production memory migration: skipped; no production migration was applied.

This proves that the small synthetic test fixture can traverse the tested code path. It does **not** prove that the 110M model has been trained, that a real scientific corpus exists, that conversational quality is achieved, or that production inference is available. Synthetic fixtures are test-only and must never be admitted to the real corpus.

## Cloudflare deployment boundary

The existing BERSA application remains the Cloudflare-hosted application. Cloudflare Workers may host the web/API control plane, authentication integration, request validation and lightweight orchestration. They are not the BERSA model-training or inference engine.

Do not load or train BERSA-LM-110M inside the production Worker. Do not replace or interrupt the current BERSA chat path with untrained weights. A future BERSA-controlled runtime must be benchmarked independently and connected through a versioned private interface. It must not silently introduce Gemini, ChatGPT, Claude, Workers AI or another hosted AI provider as the model itself.

The artifact module exposes a provider-neutral get/put storage contract, a private filesystem adapter for a BERSA-owned host, a Supabase Storage adapter and an optional R2 adapter. The filesystem adapter enforces restrictive permissions, immutable artifact writes, atomic registry updates and path/symlink checks. No production filesystem root, storage bucket, live artifact endpoint or production runtime route is configured by this model-core work. Publish immutable model versions only after all artifacts and manifests have been verified.

## What remains before a real BERSA-LM release

- A reviewed, rights-cleared, deduplicated, traceable multilingual scientific corpus.
- A finalized tokenizer vocabulary trained only on admitted training data.
- A real compute host with verified RAM, CPU/GPU, disk, runtime duration and cost/availability. The code now measures host free RAM and remaining cgroup v1/v2 memory immediately before model loading, but no host has yet been provisioned or benchmarked.
- A measured training benchmark and resource plan for the target architecture.
- Actual training runs on approved data, with held-out evaluation and durable recovery.
- Conversation-level prompt format, safety behavior, quality evaluation and regression benchmarks.
- A production BERSA-controlled inference host, tokenizer-to-model serving integration, observability and operational security.
- A staged integration with the existing BERSA application, preserving all current features and user-data isolation.

## Compute reality

111,204,864 Float32 weights alone require 444,819,456 bytes (about 424 MiB). INT8 weight payloads require approximately 106 MiB, excluding scales, metadata, activations and runtime overhead. The initializer estimates roughly 2.35 GiB for weights, gradients, AdamW moments and a basic activation allowance before other overhead. Its default 1 GiB safety ceiling is a guard, not proof of available physical memory.

The current pure TypeScript CPU implementation is a correctness-oriented foundation, not a benchmarked high-throughput training runtime. Cloudflare Workers and ordinary phones are not suitable environments for full 110M training. A separately controlled training machine is required; no such resource is currently confirmed.

## Training data governance

Only records with explicit training permission and traceable provenance may enter the corpus. Public accessibility, search-result appearance, or a declared license detected in HTML is not by itself sufficient legal approval. Private user documents, chat memories and uploaded files must never be silently used as training data. Preserve source attribution, license terms, jurisdictional review and separate train/validation/test partitions.
