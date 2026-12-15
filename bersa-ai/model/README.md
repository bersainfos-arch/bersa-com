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

- An explicit, validated architecture configuration.
- A deterministic parameter-count calculation.
- Tests ensuring the configuration exceeds 100 million parameters.
- Float32 weight-storage estimate.

## What is not yet implemented

This folder does not contain trained weights, a neural-network forward pass, backpropagation, an optimizer, a checkpoint loader, or a serving runtime. The parameter count is an architectural target, not evidence that the model has been trained or can already generate useful text.

## Compute reality

111,204,864 float32 weights alone require about 444.8 MB (about 424 MiB) before gradients, optimizer state, activations, temporary tensors, and runtime overhead. Full training needs substantially more memory and compute. Cloudflare Workers are not a suitable environment for training this model. A separately controlled training machine is required; inference can later be optimized and hosted on BERSA-controlled infrastructure.

## Training data governance

Only records with explicit training permission and traceable provenance should enter the corpus. Private user documents, chat memories, and uploaded files must never be silently used as training data. Keep training, validation, and test sets separate and preserve source attribution and license conditions.
