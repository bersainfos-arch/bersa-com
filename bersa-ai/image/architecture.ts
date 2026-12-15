/**
 * BERSA Image — native architecture contract.
 *
 * This is a specification and validator only. It does not allocate weights,
 * train a model, run diffusion, or claim that image generation is available.
 * No external model weights or inference provider are part of this contract.
 */

export interface BersaImageConfig {
  readonly name: string;
  readonly architecture: "latent-diffusion";
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly vaeDownsampleFactor: number;
  readonly latentChannels: number;
  readonly unetBaseChannels: number;
  readonly unetChannelMultipliers: readonly number[];
  readonly textVocabularySize: number;
  readonly textHiddenSize: number;
  readonly textLayerCount: number;
  readonly textAttentionHeadCount: number;
  readonly textMaximumSequenceLength: number;
  readonly diffusionTrainingSteps: number;
  readonly noisePrediction: "epsilon";
  readonly scheduler: "cosine";
  readonly classifierFreeGuidance: boolean;
  readonly weightsOrigin: "trained-by-bersa";
}

export const BERSA_IMAGE_BASE_CONFIG: BersaImageConfig = Object.freeze({
  name: "BERSA-IMAGE-BASE-V1",
  architecture: "latent-diffusion",
  imageWidth: 512,
  imageHeight: 512,
  vaeDownsampleFactor: 8,
  latentChannels: 4,
  unetBaseChannels: 128,
  unetChannelMultipliers: Object.freeze([1, 2, 4, 4]),
  textVocabularySize: 32_000,
  textHiddenSize: 512,
  textLayerCount: 8,
  textAttentionHeadCount: 8,
  textMaximumSequenceLength: 128,
  diffusionTrainingSteps: 1_000,
  noisePrediction: "epsilon",
  scheduler: "cosine",
  classifierFreeGuidance: true,
  weightsOrigin: "trained-by-bersa",
});

function positiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer.`);
  }
}

export function validateBersaImageConfig(config: BersaImageConfig): void {
  for (const [name, value] of Object.entries({
    imageWidth: config.imageWidth,
    imageHeight: config.imageHeight,
    vaeDownsampleFactor: config.vaeDownsampleFactor,
    latentChannels: config.latentChannels,
    unetBaseChannels: config.unetBaseChannels,
    textVocabularySize: config.textVocabularySize,
    textHiddenSize: config.textHiddenSize,
    textLayerCount: config.textLayerCount,
    textAttentionHeadCount: config.textAttentionHeadCount,
    textMaximumSequenceLength: config.textMaximumSequenceLength,
    diffusionTrainingSteps: config.diffusionTrainingSteps,
  })) positiveInteger(name, value);

  if (config.architecture !== "latent-diffusion") {
    throw new Error("Unsupported BERSA Image architecture.");
  }
  if (config.imageWidth % config.vaeDownsampleFactor !== 0 ||
      config.imageHeight % config.vaeDownsampleFactor !== 0) {
    throw new Error("Image dimensions must be divisible by vaeDownsampleFactor.");
  }
  if (config.textHiddenSize % config.textAttentionHeadCount !== 0) {
    throw new Error("textHiddenSize must be divisible by textAttentionHeadCount.");
  }
  if (config.unetChannelMultipliers.length === 0 ||
      config.unetChannelMultipliers.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
    throw new Error("unetChannelMultipliers must contain positive integers.");
  }
  if (config.noisePrediction !== "epsilon" || config.scheduler !== "cosine") {
    throw new Error("Unsupported BERSA Image diffusion training contract.");
  }
  if (config.weightsOrigin !== "trained-by-bersa") {
    throw new Error("BERSA Image weights must be trained and versioned by BERSA.");
  }
}

export function getBersaImageLatentShape(config: BersaImageConfig): readonly [number, number, number] {
  validateBersaImageConfig(config);
  return [
    config.latentChannels,
    config.imageHeight / config.vaeDownsampleFactor,
    config.imageWidth / config.vaeDownsampleFactor,
  ] as const;
}
