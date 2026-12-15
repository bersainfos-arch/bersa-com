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
| Weight format target | Float32 |

## Independence contract

The model specification and parameter counter use only TypeScript and platform primitives. No external model API, hosted inference endpoint, model SDK, or downloaded model weights are required by this specification.

The target model weights, tokenizer vocabulary, training corpus, checkpoints, evaluation sets, and inference implementation are intended to be controlled by BERSA. Third-party open models may be studied as comparisons, but their weights are not part of this from-scratch model definition.

## Public API

Import the native model primitives through `bersa-ai/model/index.ts`. This entry point exports the architecture, tokenizer, dataset builder, initialization, forward inference, reverse-mode training, checkpoint and text-generation APIs.

## What is implemented

- An explicit, validated architecture configuration and deterministic parameter counter.
- A deterministic BPE tokenizer that can be trained from an explicitly supplied multilingual corpus and align its vocabulary to the configured model size.
- A dataset builder that learns the tokenizer from the training split only, keeps validation/test separate, and creates shifted next-token examples.
- An epoch trainer with deterministic example shuffling, AdamW updates, held-out validation loss and perplexity metrics.
- A from-scratch orchestration path from explicitly authorized corpus records through split-safe tokenization, parameter initialization, training epochs and held-out test evaluation.
- Native row-major Float32 tensor primitives, matrix multiplication, LayerNorm, GELU, softmax and causal multi-head attention.
- A Pre-LayerNorm decoder block with residual connections and feed-forward projections.
- A forward inference pass with token/position embeddings, stacked decoder blocks, tied output projection and deterministic greedy next-token selection.
- Autoregressive generation with EOS stopping, greedy decoding, temperature sampling and top-k filtering.
- Native mean next-token cross-entropy with stable softmax/log-sum-exp handling and logits gradients.
- Reverse-mode automatic differentiation for matrix multiplication, bias addition, LayerNorm, GELU and causal multi-head attention.
- A differentiable Transformer block and complete differentiable language-model forward path, including tied token embeddings.
- A next-token training step that computes cross-entropy, backpropagates through the model and applies AdamW updates to its trainable tensors.
- AdamW parameter updates with persistent moments, bias correction and global gradient clipping.
- A binary checkpoint codec for named Float32 tensors, shape metadata, model metadata and corruption detection.
- Model-aware checkpoint save/restore for all Transformer parameters, with architecture compatibility checks and restoration into trainable autodiff tensors.
- Portable tokenizer artifacts preserving exact vocabulary IDs and BPE merge order.
- Text generation directly from BERSA-owned model and tokenizer checkpoint artifacts.
- Resumable training checkpoints that preserve AdamW first/second moments, optimizer step and optimizer hyperparameters alongside model weights.
- A resume operation that restores the checkpoint, continues training with the saved optimizer state and emits an updated checkpoint.
- Unit tests for tensor math, causal masking, decoder gradients, end-to-end model gradients, one-step training, optimizer updates and checkpoint round-trips.

## What is not yet implemented

The repository does not yet contain trained BERSA weights, a large-scale corpus batching/streaming scheduler, a production tokenizer-to-model serving integration, full distributed optimizer-state checkpointing for multi-worker training resume, a production sampling policy and inference server. Basic greedy/temperature/top-k token generation is implemented, but conversation-level prompting and production serving are not. The orchestration path is currently a correctness prototype and must not be used to attempt full 110M-parameter training on Cloudflare Workers or memory-limited devices. The generic checkpoint codec and one-sequence training step are implemented, but a complete large-corpus training pipeline and durable resume workflow remain future work. The forward pass and training step require correctly initialized weight tensors. It is not yet a conversational model and has not learned language.

## Compute reality

111,204,864 float32 weights alone require 444,819,456 bytes (about 424 MiB). The initializer estimates roughly 2.35 GiB for weights, gradients, AdamW moments and a basic activation allowance, before other runtime overhead. It therefore uses a default 1 GiB safety ceiling and refuses the full 110M configuration unless a caller explicitly raises that ceiling. This guard is not proof that the machine has enough physical memory. The current pure TypeScript CPU implementation is a correctness-oriented foundation, not an optimized high-throughput runtime. Cloudflare Workers are not a suitable environment for training this model. A separately controlled training machine is required; inference can later be optimized and hosted on BERSA-controlled infrastructure.

## Training data governance

Only records with explicit training permission and traceable provenance should enter the corpus. Private user documents, chat memories, and uploaded files must never be silently used as training data. Keep training, validation, and test sets separate and preserve source attribution and license conditions.
