import { describe, expect, it } from "vitest";
import type { BersaModelConfig } from "./architecture";
import { initializeBersaModelWeights } from "./initialize";
import { decodeBersaModelCheckpoint, encodeDifferentiableBersaModelCheckpoint } from "./model-checkpoint";
import { getBersaModelCheckpointTensors } from "./model-checkpoint";
import { computeBersaSha256, writeBersaQuantizedArtifacts, type BersaArtifactStore } from "./artifact-store";
import { writeBersaTokenizerArtifact } from "./tokenizer-checkpoint";
import { signBersaModelBundle } from "./bundle-signature";
import { registerBersaModelVersion, validateBersaModelVersion, promoteBersaModelVersion } from "./model-version-registry";
import { loadActiveBersaModel } from "./active-model-loader";
import type { BersaTokenizer } from "./tokenizer";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: Uint8Array) { this.values.set(key, value.slice()); }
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

const releaseKeysPromise = globalThis.crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
) as Promise<CryptoKeyPair>;

async function trustedReleasePublicKey(): Promise<import("./bundle-signature").BersaReleaseTrustPolicy> {
  return {
    keys: { "bersa-release-test-2026": await globalThis.crypto.subtle.exportKey("jwk", (await releaseKeysPromise).publicKey) },
    acceptedKeyIds: ["bersa-release-test-2026"],
    revokedKeyIds: [],
  };
}

async function signTestBundle(store: BersaArtifactStore, prefix: string): Promise<void> {
  await signBersaModelBundle(store, prefix, (await releaseKeysPromise).privateKey, "bersa-release-test-2026");
}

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
    await signTestBundle(store, prefix);
    await registerBersaModelVersion(store, {
      versionId: "test-version-1",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-version-1", {
      passed: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 12,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-version-1");

    const loaded = await loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      releaseTrustPolicy: await trustedReleasePublicKey(),
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    });
    expect(loaded.versionId).toBe("test-version-1");
    expect(loaded.tokenizer.tokens).toEqual(tokenizer.tokens);
    expect(loaded.runtime.status().loaded).toBe(true);

    const signatureBytes = await store.get(`${prefix}/bundle-signature.json`);
    if (!signatureBytes) throw new Error("Test release signature missing.");
    const signatureRecord = JSON.parse(new TextDecoder().decode(signatureBytes));
    signatureRecord.signatureHex = "00".repeat(64);
    await store.put(`${prefix}/bundle-signature.json`, new TextEncoder().encode(JSON.stringify(signatureRecord)));
    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      releaseTrustPolicy: await trustedReleasePublicKey(),
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("release signature verification failed");
    await signTestBundle(store, prefix);

    const tokenizerBytes = await store.get(`${prefix}/tokenizer.json`);
    if (!tokenizerBytes) throw new Error("Test tokenizer missing.");
    tokenizerBytes[0] = tokenizerBytes[0]! ^ 0x01;
    await store.put(`${prefix}/tokenizer.json`, tokenizerBytes);
    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      releaseTrustPolicy: await trustedReleasePublicKey(),
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("tokenizer SHA-256 verification failed");
  });

  it("refuses to load when the active version has no tokenizer artifact", async () => {
    const store = new MemoryStore();
    const prefix = "models/test-v2";
    const initialized = initializeBersaModelWeights(config, { seed: 42 });
    const weights = decodeBersaModelCheckpoint(encodeDifferentiableBersaModelCheckpoint(config, initialized.weights), config);
    await writeBersaQuantizedArtifacts(store, getBersaModelCheckpointTensors(weights), {
      prefix, modelName: config.name, shardBytes: 1024,
    });
    await registerBersaModelVersion(store, {
      versionId: "test-version-2",
      modelName: config.name,
      artifactPrefix: prefix,
      artifactManifestKey: `${prefix}/manifest.json`,
    });
    await validateBersaModelVersion(store, "test-version-2", {
      passed: true,
      evaluatedAt: new Date().toISOString(),
      validationExamples: 12,
      validationLoss: 1.2,
      validationPerplexity: Math.exp(1.2),
      languageCoverage: ["fr"],
      dossierCoverage: ["general"],
    });
    await promoteBersaModelVersion(store, "test-version-2");

    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      releaseTrustPolicy: await trustedReleasePublicKey(),
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("missing its signed release record");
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
      evaluatedAt: new Date().toISOString(),
      validationExamples: 12,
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
    const changedManifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
    await store.put(`${prefix}/manifest.json`, changedManifestBytes);
    const integrityBytes = await store.get(`${prefix}/bundle-integrity.json`);
    if (!integrityBytes) throw new Error("Test bundle integrity record missing.");
    const integrity = JSON.parse(new TextDecoder().decode(integrityBytes));
    integrity.manifestSha256 = await computeBersaSha256(changedManifestBytes);
    await store.put(`${prefix}/bundle-integrity.json`, new TextEncoder().encode(JSON.stringify(integrity)));
    await signTestBundle(store, prefix);

    await expect(loadActiveBersaModel(store, {
      modelName: config.name,
      config,
      releaseTrustPolicy: await trustedReleasePublicKey(),
      availableMemoryBytes: 128 * 1024 * 1024,
      artifacts: {
        maximumArtifactBytes: 1_000_000,
        maximumTensorArtifactBytes: 1_000_000,
        maximumFloat32WeightBytes: 1_000_000,
      },
      runtime: { maximumWeightBytes: 1_000_000, maximumNewTokens: 4 },
    })).rejects.toThrow("does not match its architecture");
  });
});

