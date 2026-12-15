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

## What is implemented

- An explicit, validated architecture configuration and deterministic parameter counter.
- Native row-major Float32 tensor primitives, matrix multiplication, LayerNorm, GELU, softmax and causal multi-head attention.
- A Pre-LayerNorm decoder block with residual connections and feed-forward projections.
- A forward inference pass with token/position embeddings, stacked decoder blocks, tied output projection and deterministic greedy next-token selection.
- Native mean next-token cross-entropy with stable softmax/log-sum-exp handling and logits gradients.
- AdamW parameter updates with persistent moments, bias correction and global gradient clipping.
- A binary checkpoint codec for named Float32 tensors, shape metadata, model metadata and corruption detection.
- Unit tests for tensor math, causal masking, decoder residual behavior, forward inference, loss, optimizer updates and checkpoint round-trips.

## What is not yet implemented

The repository does not yet contain trained BERSA weights, automatic differentiation or a backward pass through the Transformer, a complete training loop, a model-specific checkpoint loader, tokenizer-to-model integration, sampling strategies, or a production inference server. The generic checkpoint codec is implemented, but mapping every model parameter to and from that format remains future work. The forward pass only runs when valid weight tensors are supplied. The loss and optimizer primitives are not yet connected to Transformer parameter gradients. It is not yet a conversational model and has not learned language.

## Compute reality

111,204,864 float32 weights alone require about 444.8 MB (about 424 MiB) before gradients, optimizer state, activations, temporary tensors, and runtime overhead. The current pure TypeScript CPU implementation is a correctness-oriented foundation, not an optimized high-throughput runtime. Full training needs substantially more memory and compute. Cloudflare Workers are not a suitable environment for training this model. A separately controlled training machine is required; inference can later be optimized and hosted on BERSA-controlled infrastructure.

## Training data governance

Only records with explicit training permission and traceable provenance should enter the corpus. Private user documents, chat memories, and uploaded files must never be silently used as training data. Keep training, validation, and test sets separate and preserve source attribution and license conditions.
