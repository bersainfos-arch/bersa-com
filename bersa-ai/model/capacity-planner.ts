/**
 * Selects the largest supported BERSA-LM training profile that fits measured
 * host memory and disk. This is a planning gate, not a benchmark or training run.
 */
import {
  BERSA_110M_CONFIG,
  countBersaParameters,
  type BersaModelConfig,
} from "./architecture";
import {
  assessBersaComputeHost,
  type BersaComputeHostMeasurements,
  type BersaComputeHostPreflight,
} from "./compute-host-preflight";

export interface BersaCapacityCandidate {
  readonly config: BersaModelConfig;
  readonly maximumTensorArtifactBytes: number;
}

export interface BersaCapacityPlan {
  readonly selected: BersaCapacityCandidate | null;
  readonly selectedParameterCount: number | null;
  readonly selectedParameterLabel: string | null;
  readonly assessment: BersaComputeHostPreflight | null;
  readonly rejected: readonly {
    readonly name: string;
    readonly parameterCount: number;
    readonly blockers: readonly string[];
  }[];
  readonly reason: string;
}

/**
 * Capacity tiers share the same language coverage and context contract.
 * Scaling changes model width/depth/feed-forward capacity, not the features
 * exposed by the BERSA application or the tokenizer/context envelope.
 */
export const BERSA_CAPACITY_CANDIDATES: readonly BersaCapacityCandidate[] = Object.freeze([
  {
    config: {
      name: "BERSA-MICRO",
      architecture: "decoder-only-transformer",
      vocabularySize: BERSA_110M_CONFIG.vocabularySize,
      hiddenSize: 32,
      layerCount: 2,
      attentionHeadCount: 2,
      feedForwardSize: 128,
      maximumSequenceLength: BERSA_110M_CONFIG.maximumSequenceLength,
      tiedTokenEmbeddings: true,
      normalization: "layernorm",
      positionEncoding: "learned",
      parameterDtype: "float32",
    },
    maximumTensorArtifactBytes: 8 * 1024 * 1024,
  },
  {
    config: {
      name: "BERSA-NANO",
      architecture: "decoder-only-transformer",
      vocabularySize: BERSA_110M_CONFIG.vocabularySize,
      hiddenSize: 64,
      layerCount: 2,
      attentionHeadCount: 4,
      feedForwardSize: 256,
      maximumSequenceLength: BERSA_110M_CONFIG.maximumSequenceLength,
      tiedTokenEmbeddings: true,
      normalization: "layernorm",
      positionEncoding: "learned",
      parameterDtype: "float32",
    },
    maximumTensorArtifactBytes: 16 * 1024 * 1024,
  },
  {
    config: {
      name: "BERSA-SMALL",
      architecture: "decoder-only-transformer",
      vocabularySize: BERSA_110M_CONFIG.vocabularySize,
      hiddenSize: 128,
      layerCount: 4,
      attentionHeadCount: 4,
      feedForwardSize: 512,
      maximumSequenceLength: BERSA_110M_CONFIG.maximumSequenceLength,
      tiedTokenEmbeddings: true,
      normalization: "layernorm",
      positionEncoding: "learned",
      parameterDtype: "float32",
    },
    maximumTensorArtifactBytes: 32 * 1024 * 1024,
  },
  {
    config: {
      name: "BERSA-BASE",
      architecture: "decoder-only-transformer",
      vocabularySize: BERSA_110M_CONFIG.vocabularySize,
      hiddenSize: 256,
      layerCount: 4,
      attentionHeadCount: 8,
      feedForwardSize: 768,
      maximumSequenceLength: BERSA_110M_CONFIG.maximumSequenceLength,
      tiedTokenEmbeddings: true,
      normalization: "layernorm",
      positionEncoding: "learned",
      parameterDtype: "float32",
    },
    maximumTensorArtifactBytes: 64 * 1024 * 1024,
  },
  {
    config: {
      name: "BERSA-PLUS",
      architecture: "decoder-only-transformer",
      vocabularySize: BERSA_110M_CONFIG.vocabularySize,
      hiddenSize: 256,
      layerCount: 8,
      attentionHeadCount: 8,
      feedForwardSize: 1_024,
      maximumSequenceLength: BERSA_110M_CONFIG.maximumSequenceLength,
      tiedTokenEmbeddings: true,
      normalization: "layernorm",
      positionEncoding: "learned",
      parameterDtype: "float32",
    },
    maximumTensorArtifactBytes: 128 * 1024 * 1024,
  },
  {
    config: BERSA_110M_CONFIG,
    maximumTensorArtifactBytes: 512 * 1024 * 1024,
  },
]);

export function planBersaModelCapacity(options: {
  readonly measurements: BersaComputeHostMeasurements;
  readonly requiredDiskBytes: number;
  readonly maximumTokenizerBytes: number;
  readonly runtimeReserveBytes?: number;
  /** When set, assess exactly this tier and never silently fall back to a larger/smaller one. */
  readonly requestedModelName?: string;
}): BersaCapacityPlan {
  const rejected: Array<{ name: string; parameterCount: number; blockers: readonly string[] }> = [];
  let selected: BersaCapacityCandidate | null = null;
  let assessment: BersaComputeHostPreflight | null = null;
  const candidates = options.requestedModelName
    ? BERSA_CAPACITY_CANDIDATES.filter((candidate) => candidate.config.name === options.requestedModelName)
    : BERSA_CAPACITY_CANDIDATES;
  if (options.requestedModelName && candidates.length === 0) {
    throw new Error(`Unsupported BERSA capacity profile: ${options.requestedModelName}.`);
  }

  for (const candidate of candidates) {
    const result = assessBersaComputeHost({
      config: candidate.config,
      measurements: {
        ...options.measurements,
        requiredDiskBytes: options.requiredDiskBytes,
      },
      maximumTensorArtifactBytes: candidate.maximumTensorArtifactBytes,
      tokenizerBytes: options.maximumTokenizerBytes,
      ...(options.runtimeReserveBytes !== undefined
        ? { runtimeReserveBytes: options.runtimeReserveBytes } : {}),
    });
    const parameterCount = countBersaParameters(candidate.config).total;
    if (result.canTrain && result.canLoadModel) {
      selected = candidate;
      assessment = result;
    } else {
      rejected.push({
        name: candidate.config.name,
        parameterCount,
        blockers: result.blockers,
      });
    }
  }

  if (!selected || !assessment) {
    return {
      selected: null,
      selectedParameterCount: null,
      selectedParameterLabel: null,
      assessment: null,
      rejected,
      reason: "Aucun profil ne respecte simultanément les mesures réelles de mémoire et de stockage. Aucun entraînement ne doit démarrer.",
    };
  }

  const count = countBersaParameters(selected.config).total;
  return {
    selected,
    selectedParameterCount: count,
    selectedParameterLabel: `${(count / 1_000_000).toFixed(2)} millions de paramètres`,
    assessment,
    rejected,
    reason: `${selected.config.name} est le plus grand profil candidat qui passe les contrôles mémoire et stockage. Les performances CPU/GPU restent à mesurer et la qualité doit être évaluée avant toute mise en service.`,
  };
}
