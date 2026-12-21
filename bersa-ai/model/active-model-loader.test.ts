import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { getBersaModelCheckpointTensors } from "./model-checkpoint";
import { writeBersaQuantizedArtifacts, type BersaArtifactStore } from "./artifact-store";
import { writeBersaTokenizerArtifact } from "./tokenizer-checkpoint";
import { registerBersaModelVersion, validateBersaModelVersion, promoteBersaModelVersion } from "./model-version-registry";
import { loadActiveBersaModel } from "./active-model-loader";
import type { BersaTokenizer } from "./tokenizer";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
}

class ManifestSwapStore extends MemoryStore {
  manifestReads = 0;
  swapAfterNextManifestRead = false;

  override async get(key: string) {
    const value = await super.get(key);
    if (key.endsWith("/manifest.json")) {
      this.manifestReads += 1;
      if (this.swapAfterNextManifestRead && value) {
        this.swapAfterNextManifestRead = false;
        const changed = JSON.parse(new TextDecoder().decode(value));
        changed.createdAt = "2026-12-16T00:00:00.000Z";
        this.values.set(key, new TextEncoder().encode(JSON.stringify(changed)));
      }
    }
    return value;
  }
}

const config: BersaModelConfig = {
  name: "BERSA-LM-TEST",
  architecture: "decoder-only-transformer",
  vocabularySize: 5,
  hiddenSize: 4,
  layerCount: 1,
  attentionHeadCount: 2,
  feedForwardSize: 8,
  maximumSequenceLength: 8,
  tiedTokenEmbeddings: true,
  normalization: "layernorm",
  positionEncoding: "learned",
  parameterDtype: "float32",
};

const tokenizer: BersaTokenizer = {
  tokens: ["<pad>", "<unk>", "<bos>", "<eos>", "a"],
  merges: [],
  unknownTokenId: 1,
  encode: (value) => Array.from(value, (character) => character === "a" ? 4 : 1),
  decode: (ids) => ids.map((id) => id === 4 ? "a" : "�").join(""),
};

describe("active BERSA model loader", () => {
  it("loads the active validated model and its matching tokenizer from owned artifacts", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-v1";
    const initialized = initializeBersaModelWeights(config, { seed: 41 });
    const weights = decodeBersaModelCheckpoint(encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config);
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-version-1",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-version-1", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-version-1");

    const loaded = await loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      // The configured tensor ceiling is intentionally much larger than
      // any tensor in this tiny fixture. Preflight must use the authenticated
      // manifest's actual largest tensor while retaining this hard ceiling.
      availableMemoryBytes: 70 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 64 * 1024 * 1024,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    });
    expect(loaded.versionId).toBe("test-version-1");
    expect(loaded.tokenizer.tokens).toEqual(tokenizer.tokens);
    expect(loaded.runtime.status().loaded).toBe(true);
    const generated = loaded.runtime.generate(loaded.tokenizer.encode("a"), { maxNewTokens: 2, temperature: 0 });
    expect(generated.generatedTokenIds).toHaveLength(2);
    expect(loaded.runtime.status().completedRequests).toBe(1);
  });

  it("validates the exact manifest bytes fingerprinted during active loading", async () => {
    const store = new ManifestSwapStore();
    const prefix = "models/test-manifest-swap";
    const initialized = initializeBersaModelWeights(config, { seed: 47 });
    const weights = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config,
    );
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-manifest-swap",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-manifest-swap", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-manifest-swap");

    // Simulate a mutable object store replacing the manifest immediately after
    // the loader receives the bytes whose registered SHA-256 it verified.
    store.manifestReads = 0;
    store.swapAfterNextManifestRead = true;
    const loaded = await loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    });

    expect(loaded.versionId).toBe("test-manifest-swap");
    expect(store.manifestReads).toBe(1);
  });

  it("refuses to load when the active version has no tokenizer artifact", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-v2";
    const initialized = initializeBersaModelWeights(config, { seed: 42 });
    const weights = decodeBersaModelCheckpoint(encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config);
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-version-2",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-version-2", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-version-2");
    store.values.delete(`${prefix}/tokenizer.json`);

    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("missing its tokenizer artifact");
  });

  it("requires an explicit memory budget before reading model artifacts", async () => {
    const store = new MemoryStore();
    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    } as Parameters<typeof loadActiveBersaModel>[1])).rejects.toThrow(
      "Available memory budget must be a positive safe integer",
    );
    expect(store.values.size).toBe(0);
  });

  it("rejects a structurally valid artifact tensor mapped to the wrong architecture shape", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-architecture-mismatch";
    const initialized = initializeBersaModelWeights(config, { seed: 43 });
    const weights = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config,
    );
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-version-arch",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-version-arch", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-version-arch");

    const manifestBytes = await store.get(`${prefix}/manifest.json`);
    if (!manifestBytes) throw new Error("Test manifest missing.");
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    const embeddings = manifest.tensors.find((tensor: { name: string }) => tensor.name === "token_embeddings");
    embeddings.shape = [1, 20];
    await store.put(`${prefix}/manifest.json`, new TextEncoder().encode(JSON.stringify(manifest)));

    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("manifest fingerprint does not match");
  });
  it("rejects an active version whose stored held-out report is malformed", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-invalid-validation-report";
    const initialized = initializeBersaModelWeights(config, { seed: 44 });
    const weights = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config,
    );
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-invalid-report",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-invalid-report", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-invalid-report");

    const versionKey = "model-versions/test-invalid-report/version.json";
    const versionBytes = await store.get(versionKey);
    if (!versionBytes) throw new Error("Test model version record missing.");
    const version = JSON.parse(new TextDecoder().decode(versionBytes));
    version.validation.languageCoverage = [];
    await store.put(versionKey, new TextEncoder().encode(JSON.stringify(version)));

    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("invalid language coverage");
  });

  it("rejects a tokenizer changed after the active version was registered", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-tokenizer-tamper";
    const initialized = initializeBersaModelWeights(config, { seed: 45 });
    const weights = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config,
    );
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-tokenizer-tamper",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: prefix + "/manifest.json",
    });
    await validateBersaModelVersion(store, "test-tokenizer-tamper", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-tokenizer-tamper");
    await store.put(prefix + "/tokenizer.json", new TextEncoder().encode('{"formatVersion":1,"tokens":["<pad>","<unk>","<bos>","<eos>","b"],"merges":[]}'));
    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("tokenizer fingerprint does not match");
  });

  it("rejects an artifact manifest changed after the active version was registered", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-manifest-tamper";
    const initialized = initializeBersaModelWeights(config, { seed: 46 });
    const weights = decodeBersaModelCheckpoint(
      encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config,
    );
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await writeBersaTokenizerArtifact(store, prefix, tokenizer);
    await registerBersaModelVersion(store, {
      versionId: "test-manifest-tamper",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: prefix + "/manifest.json",
    });
    await validateBersaModelVersion(store, "test-manifest-tamper", {
      passed: true,
      promotionEligible: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 100,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-manifest-tamper");
    const manifestBytes = await store.get(prefix + "/manifest.json");
    if (!manifestBytes) throw new Error("Test manifest missing.");
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    manifest.modelName = "TAMPERED-MODEL";
    await store.put(prefix + "/manifest.json", new TextEncoder().encode(JSON.stringify(manifest)));
    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("manifest fingerprint does not match");
  });

});

