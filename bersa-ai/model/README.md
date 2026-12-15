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

The model specification and parameter counter use only TypeScript and platform primitives. No external model API, hosted inference endpoint, model SDK, or downloaded model weights are required by this specification.

The target model weights, tokenizer vocabulary, training corpus, checkpoints, evaluation sets, and inference implementation are intended to be controlled by BERSA. Third-party open models may be studied as comparisons, but their weights are not part of this from-scratch model definition.

## Public API

Import the native model primitives through `bersa-ai/model/index.ts`. This entry point exports the architecture, tokenizer, dataset builder, initialization, forward inference, reverse-mode training, checkpoint, text-generation, quantization, progressive artifact-storage, artifact-to-model loading and bounded inference-runtime APIs.

## What is implemented

- An explicit, validated architecture configuration and deterministic parameter counter.
- A deterministic BPE tokenizer that can be trained from an explicitly supplied multilingual corpus and align its vocabulary to the configured model size.
- A dataset builder that learns the tokenizer from the training split only, keeps validation/test separate, and creates shifted next-token examples.
- An epoch trainer with deterministic example shuffling, held-out validation loss and perplexity metrics.
- A from-scratch orchestration path from explicitly authorized corpus records through split-safe tokenization, parameter initialization, training epochs and held-out test evaluation.
- Native row-major Float32 tensor primitives, cache-tiled matrix multiplication, LayerNorm, GELU, softmax and causal multi-head attention with online stable softmax (no per-position score/probability arrays).
- A Pre-LayerNorm decoder block with residual connections and feed-forward projections.
- A forward inference pass with token/position embeddings, stacked decoder blocks, tied output projection and deterministic greedy next-token selection.
- Incremental one-token Transformer execution with fixed-size per-layer key/value caches, cached attention and learned-position rebasing for sliding-window generation.
- Autoregressive generation with EOS stopping, greedy decoding, temperature sampling and top-k filtering; decoding uses per-layer fixed-size K/V caches to project only each new token, and rebuilds a rebased sliding cache when the configured context window is full.
- Native mean next-token cross-entropy with stable softmax/log-sum-exp handling and logits gradients.
- Reverse-mode automatic differentiation for matrix multiplication, bias addition, LayerNorm, GELU and causal multi-head attention.
- A differentiable Transformer block and complete differentiable language-model forward path, including tied token embeddings.
- A next-token training step that computes cross-entropy, backpropagates through the model and applies AdamW updates to its trainable tensors.
- AdamW parameter updates with persistent moments, bias correction and global gradient clipping.
- A binary checkpoint codec for named Float32 tensors, shape metadata, model metadata and corruption detection.
- Model-aware checkpoint save/restore for all Transformer parameters, with architecture compatibility checks and restoration into trainable autodiff tensors.
- Zero-copy views of model parameter buffers for artifact export, avoiding an additional full Float32 checkpoint copy before quantization and sharding.
- An artifact-to-model loader that validates the configured architecture and every tensor name/shape, applies explicit INT8 artifact and final Float32 memory ceilings, and builds native matrices/vectors without a second Float32 copy.
- A runtime factory that loads versioned BERSA artifacts and constructs the bounded native inference runtime without calling any AI provider.
- A bounded inference runtime that checks actual Float32 weight memory against a caller-supplied budget, limits context and generated tokens, serializes access to one synchronous runtime instance, reports usage counters and releases its weight reference on unload.
- Portable tokenizer artifacts preserving exact vocabulary IDs and BPE merge order.
- Text generation directly from BERSA-owned model and tokenizer checkpoint artifacts.
- Resumable training checkpoints that preserve AdamW first/second moments, optimizer step and optimizer hyperparameters alongside model weights.
- A resume operation that restores the checkpoint, continues training with the saved optimizer state and emits an updated checkpoint.
- Symmetric per-tensor INT8 quantization and Float32 restoration using TypedArrays only; quantized payload size is approximately one byte per parameter, excluding metadata.
- Unit tests for tensor math including tile-boundary matrix products, longer-sequence attention finiteness, causal masking, final-position logits equivalence, KV-cache equivalence against full-prefix inference, sliding-window generation, decoder gradients, end-to-end model gradients, one-step training, optimizer updates, checkpoint round-trips and quantization error bounds.

## Cloudflare deployment boundary

The existing BERSA application remains the Cloudflare-hosted application. Cloudflare Workers are appropriate for the web/API control plane, request validation, authentication integration, research orchestration and lightweight application logic.

The native model code and INT8 quantizer use standard TypeScript and TypedArrays and do not require Node.js APIs or an external inference provider. However, API compatibility does not imply that the 110M model fits Worker memory or CPU limits. Quantization reduces weight storage from about 424 MiB (Float32) to about 106 MiB (INT8), before scale values, metadata, activations and runtime overhead. It does not make full-model training or reliable 110M inference on a Worker viable.

Therefore:
- Do not load or train BERSA-LM-110M inside the production Worker.
- Do not replace or interrupt the currently deployed BERSA chat path with this untrained model.
- Keep the current Cloudflare application and its existing features operational while model development proceeds separately.
- The model artifact module exposes a provider-neutral get/put storage contract. A Cloudflare R2 adapter can implement this contract later; no production bucket binding or live artifact route is configured by these model-core changes. Store shards under immutable versioned prefixes and publish the manifest only after every shard has been written.
- A future BERSA-controlled inference runtime must be benchmarked independently, then connected through a small, versioned interface. It must not silently introduce Gemini, Supabase, or another hosted AI provider as the model itself.

## What is not yet implemented

The repository does not yet contain trained BERSA weights, a large-scale corpus batching/streaming scheduler, a production artifact endpoint and production R2 bucket binding, a production tokenizer-to-model serving integration, a Worker route that exposes the native runtime, full distributed optimizer-state checkpointing for multi-worker training resume, a production sampling policy or inference server. Basic greedy/temperature/top-k token generation with incremental KV caching is implemented, but conversation-level prompting and production serving are not. The orchestration path is currently a correctness prototype and must not be used to attempt full 110M-parameter training on Cloudflare Workers or memory-limited devices. The generic checkpoint codec and one-sequence training step are implemented, but a complete large-corpus training pipeline and durable resume workflow remain future work. The artifact loader, model assembly and bounded runtime factory are implemented and tested on small model fixtures. A production Worker route, R2 binding, deployment wiring and production-size benchmark remain unimplemented. The forward pass and training step require correctly initialized weight tensors. It is not yet a conversational model and has not learned language.

## Compute reality

111,204,864 float32 weights alone require 444,819,456 bytes (about 424 MiB). Symmetric INT8 weight payloads require approximately 111,204,864 bytes (about 106 MiB), excluding scales and metadata. The initializer estimates roughly 2.35 GiB for weights, gradients, AdamW moments and a basic activation allowance, before other runtime overhead. It therefore uses a default 1 GiB safety ceiling and refuses the full 110M configuration unless a caller explicitly raises that ceiling. This guard is not proof that the machine has enough physical memory. The current pure TypeScript CPU implementation includes cache-tiled matrix multiplication, online attention softmax and incremental KV-cached decoding, but remains a correctness-oriented foundation rather than a benchmarked high-throughput runtime. Cloudflare Workers are not a suitable environment for training this model. A separately controlled training machine is required; inference must be optimized and benchmarked before being hosted on BERSA-controlled infrastructure.

## Training data governance

Only records with explicit training permission and traceable provenance should enter the corpus. Private user documents, chat memories, and uploaded files must never be silently used as training data. Keep training, validation, and test sets separate and preserve source attribution and license conditions.
