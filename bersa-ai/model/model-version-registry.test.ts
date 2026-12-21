import { describe, expect, it } from "vitest";
import type { BersaArtifactStore } from "./artifact-store";
import type { BersaModelRegistryControlPlane } from "./model-version-registry";
import {
  getActiveBersaModelVersion,
  getBersaModelVersionRecord,
  promoteBersaModelVersion,
  registerBersaModelVersion,
  reconcileBersaModelVersionRegistry,
  rollbackBersaModelVersion,
  validateBersaModelVersion,
} from "./model-version-registry";

class MemoryStore implements BersaArtifactStore {
  readonly values = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> {
    return this.values.get(key)?.slice() ?? null;
  }
  async put(key: string, value: Uint8Array, _metadata?: Readonly<Record<string, string>>): Promise<void> {
    this.values.set(key, value.slice());
  }
}

class FailingPointerStore extends MemoryStore {
  failPointerWrites = false;

  override async put(key: string, value: Uint8Array, metadata?: Readonly<Record<string, string>>): Promise<void> {
    if (this.failPointerWrites && key.startsWith("model-versions/active/")) {
      throw new Error("simulated active pointer write failure");
    }
    await super.put(key, value, metadata);
  }
}

class FailingArchiveStore extends MemoryStore {
  failArchiveWrites = false;

  override async put(key: string, value: Uint8Array, metadata?: Readonly<Record<string, string>>): Promise<void> {
    if (this.failArchiveWrites && key.endsWith("/version.json")) {
      const record = JSON.parse(new TextDecoder().decode(value));
      if (record.status === "archived") throw new Error("simulated archive write failure");
    }
    await super.put(key, value, metadata);
  }
}

const report = {
  passed: true,
  promotionEligible: true,
  evaluatedAt: "2026-12-15T12:00:00.000Z",
  validationExamples: 100,
  validationLoss: 1.1,
  validationPerplexity: 3.0,
  languageCoverage: ["fr", "ln"],
  dossierCoverage: ["education", "science"],
};

async function publishTestArtifacts(store: MemoryStore, versionId: string, modelName = "BERSA-LM-110M") {
  const prefix = `artifacts/${versionId}`;
  const shardKey = `${prefix}/tensors/weight/000000.i8`;
  const shardBytes = new Uint8Array([0]);
  let shardChecksum = 0x811c9dc5;
  for (const byte of shardBytes) {
    shardChecksum ^= byte;
    shardChecksum = Math.imul(shardChecksum, 0x01000193);
  }
  shardChecksum >>>= 0;
  const shardSha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", shardBytes.slice().buffer)))
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const manifest = {
    format: "BERSA-INT8-ARTIFACT",
    version: 2,
    modelName,
    createdAt: "2026-12-15T12:00:00.000Z",
    totalParameterCount: 1,
    tensors: [{
      name: "weight",
      shape: [1],
      scale: 1,
      byteLength: 1,
      shards: [{
        key: shardKey,
        offset: 0,
        byteLength: 1,
        checksum: shardChecksum,
        sha256: shardSha256,
      }],
    }],
  };
  await store.put(shardKey, shardBytes);
  await store.put(`${prefix}/manifest.json`, new TextEncoder().encode(JSON.stringify(manifest)));
  await store.put(`${prefix}/tokenizer.json`, new TextEncoder().encode("{}"));
  return { prefix, artifactManifestKey: `${prefix}/manifest.json` };
}

async function candidate(store: MemoryStore, versionId: string) {
  const artifacts = await publishTestArtifacts(store, versionId);
  await registerBersaModelVersion(store, {
    versionId,
    modelName: "BERSA-LM-110M",
    artifactPrefix: artifacts.prefix,
    artifactManifestKey: artifacts.artifactManifestKey,
  });
  await validateBersaModelVersion(store, versionId, report);
}

describe("BERSA model version registry", () => {
  it("reads an immutable candidate record without validating or activating it", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "candidate-read-only");
    await registerBersaModelVersion(store, {
      versionId: "candidate-read-only",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    const version = await getBersaModelVersionRecord(store, "candidate-read-only");
    expect(version.status).toBe("candidate");
    expect(version.validation).toBeNull();
    expect(await getActiveBersaModelVersion(store, "BERSA-LM-110M")).toBeNull();
  });

  it("accepts real non-empty validation evidence without arbitrary sample or perplexity cutoffs", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "quality-diagnostics");
    await registerBersaModelVersion(store, {
      versionId: "quality-diagnostics",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    const validated = await validateBersaModelVersion(store, "quality-diagnostics", {
      ...report,
      validationExamples: 1,
      validationPerplexity: 308.08,
    });
    expect(validated.status).toBe("validated");
    expect(validated.validation?.validationPerplexity).toBe(308.08);
  });

  it("re-evaluates an inactive validated version without changing its activation state", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "revalidate-inactive");
    await registerBersaModelVersion(store, {
      versionId: "revalidate-inactive",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    await validateBersaModelVersion(store, "revalidate-inactive", {
      ...report,
      promotionEligible: false,
      notes: "Integrity validated; quality policy not configured.",
    });
    const revalidated = await validateBersaModelVersion(store, "revalidate-inactive", {
      ...report,
      promotionEligible: true,
      notes: "All configured held-out quality gates passed.",
    });
    expect(revalidated.status).toBe("validated");
    expect(revalidated.validation?.promotionEligible).toBe(true);
    expect(await getActiveBersaModelVersion(store, "BERSA-LM-110M")).toBeNull();
  });

  it("still rejects empty validation evidence", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "empty-validation");
    await registerBersaModelVersion(store, {
      versionId: "empty-validation",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    await expect(validateBersaModelVersion(store, "empty-validation", {
      ...report,
      validationExamples: 0,
    })).rejects.toThrow("real validation examples");
    expect((await getBersaModelVersionRecord(store, "empty-validation")).status).toBe("candidate");
  });

  it("requires a passing validation report before promotion", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "candidate-001");
    await registerBersaModelVersion(store, {
      versionId: "candidate-001", modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    await expect(promoteBersaModelVersion(store, "candidate-001")).rejects.toThrow("Only a validated");
    await expect(validateBersaModelVersion(store, "candidate-001", {
      ...report, passed: false,
    })).rejects.toThrow("passing report");
  });

  it("does not promote a candidate without explicit quality approval", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "integrity-only");
    await registerBersaModelVersion(store, {
      versionId: "integrity-only", modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix, artifactManifestKey: artifacts.artifactManifestKey,
    });
    await validateBersaModelVersion(store, "integrity-only", {
      ...report, promotionEligible: false,
      notes: "Integrity and reproducibility only; quality policy not applied.",
    });
    await expect(promoteBersaModelVersion(store, "integrity-only"))
      .rejects.toThrow("explicit passing model-quality gate");
  });

  it("promotes validated versions and preserves the previous version", async () => {
    const store = new MemoryStore();
    await candidate(store, "version-001");
    await candidate(store, "version-002");
    await promoteBersaModelVersion(store, "version-001", "2026-12-15T12:10:00.000Z");
    await promoteBersaModelVersion(store, "version-002", "2026-12-15T12:20:00.000Z");
    const active = await getActiveBersaModelVersion(store, "BERSA-LM-110M");
    expect(active?.pointer.versionId).toBe("version-002");
    expect(active?.version.status).toBe("active");
    const previous = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/version-001/version.json"))!,
    ));
    expect(previous.status).toBe("archived");
  });

  it("rolls back to a previously validated version", async () => {
    const store = new MemoryStore();
    await candidate(store, "version-101");
    await candidate(store, "version-102");
    await promoteBersaModelVersion(store, "version-101");
    await promoteBersaModelVersion(store, "version-102");
    const pointer = await rollbackBersaModelVersion(store, "BERSA-LM-110M", "version-101");
    expect(pointer.versionId).toBe("version-101");
    expect(pointer.reason).toBe("rollback");
    expect((await getActiveBersaModelVersion(store, "BERSA-LM-110M"))?.version.versionId).toBe("version-101");
  });

  it("does not allow rollback to bypass the model-quality gate", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "rollback-integrity-only");
    await registerBersaModelVersion(store, {
      versionId: "rollback-integrity-only", modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix, artifactManifestKey: artifacts.artifactManifestKey,
    });
    await validateBersaModelVersion(store, "rollback-integrity-only", {
      ...report, promotionEligible: false,
      notes: "Integrity and reproducibility only; quality policy not applied.",
    });
    await expect(rollbackBersaModelVersion(store, "BERSA-LM-110M", "rollback-integrity-only"))
      .rejects.toThrow("explicit passing model-quality approval");
  });

  it("rejects malformed validation evidence, including duplicate coverage", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "version-301");
    await registerBersaModelVersion(store, {
      versionId: "version-301", modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    });
    await expect(validateBersaModelVersion(store, "version-301", {
      ...report, languageCoverage: ["fr", "fr"],
    })).rejects.toThrow("duplicate language coverage");
    await expect(validateBersaModelVersion(store, "version-301", {
      ...report, evaluatedAt: "not-a-date",
    })).rejects.toThrow("valid timestamp");
  });

  it("reconciles a promotion whose pointer committed but previous archival failed", async () => {
    const store = new FailingArchiveStore();
    await candidate(store, "reconcile-101");
    await candidate(store, "reconcile-102");
    await promoteBersaModelVersion(store, "reconcile-101");
    store.failArchiveWrites = true;

    await expect(promoteBersaModelVersion(store, "reconcile-102"))
      .rejects.toThrow("Promotion committed");

    const committed = await getActiveBersaModelVersion(store, "BERSA-LM-110M");
    expect(committed?.pointer.versionId).toBe("reconcile-102");
    const previousBefore = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/reconcile-101/version.json"))!,
    ));
    expect(previousBefore.status).toBe("active");

    store.failArchiveWrites = false;
    const repaired = await reconcileBersaModelVersionRegistry(store, "BERSA-LM-110M");
    expect(repaired?.version.versionId).toBe("reconcile-102");
    const previousAfter = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/reconcile-101/version.json"))!,
    ));
    expect(previousAfter.status).toBe("archived");
  });

  it("reconciles a rollback whose pointer committed but previous archival failed", async () => {
    const store = new FailingArchiveStore();
    await candidate(store, "rollback-reconcile-101");
    await candidate(store, "rollback-reconcile-102");
    await promoteBersaModelVersion(store, "rollback-reconcile-101");
    await promoteBersaModelVersion(store, "rollback-reconcile-102");
    store.failArchiveWrites = true;

    await expect(rollbackBersaModelVersion(
      store, "BERSA-LM-110M", "rollback-reconcile-101",
    )).rejects.toThrow("Rollback committed");

    const committed = await getActiveBersaModelVersion(store, "BERSA-LM-110M");
    expect(committed?.pointer.versionId).toBe("rollback-reconcile-101");
    store.failArchiveWrites = false;
    await reconcileBersaModelVersionRegistry(store, "BERSA-LM-110M");

    const previous = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/rollback-reconcile-102/version.json"))!,
    ));
    expect(previous.status).toBe("archived");
  });

  it("restores the candidate status when promotion cannot persist the active pointer", async () => {
    const store = new FailingPointerStore();
    await candidate(store, "pointer-failure");
    store.failPointerWrites = true;

    await expect(promoteBersaModelVersion(store, "pointer-failure"))
      .rejects.toThrow("simulated active pointer write failure");

    const record = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/pointer-failure/version.json"))!,
    ));
    expect(record.status).toBe("validated");
    expect(await store.get("model-versions/active/BERSA-LM-110M.json")).toBeNull();
  });

  it("restores the rollback target status when pointer persistence fails", async () => {
    const store = new FailingPointerStore();
    await candidate(store, "rollback-safe-101");
    await candidate(store, "rollback-safe-102");
    await promoteBersaModelVersion(store, "rollback-safe-101");
    await promoteBersaModelVersion(store, "rollback-safe-102");
    store.failPointerWrites = true;

    await expect(rollbackBersaModelVersion(store, "BERSA-LM-110M", "rollback-safe-101"))
      .rejects.toThrow("simulated active pointer write failure");

    const active = await getActiveBersaModelVersion(store, "BERSA-LM-110M");
    expect(active?.pointer.versionId).toBe("rollback-safe-102");
    const target = JSON.parse(new TextDecoder().decode(
      (await store.get("model-versions/rollback-safe-101/version.json"))!,
    ));
    expect(target.status).toBe("archived");
  });

  it("refuses promotion when the published artifact manifest has disappeared", async () => {
    const store = new MemoryStore();
    await candidate(store, "version-302");
    store.values.delete("artifacts/version-302/manifest.json");
    await expect(promoteBersaModelVersion(store, "version-302"))
      .rejects.toThrow("artifact manifest is missing");
  });

  it("refuses registration or promotion when a tensor shard is missing or modified", async () => {
    const missingStore = new MemoryStore();
    const missing = await publishTestArtifacts(missingStore, "missing-shard");
    missingStore.values.delete(`${missing.prefix}/tensors/weight/000000.i8`);
    await expect(registerBersaModelVersion(missingStore, {
      versionId: "missing-shard",
      modelName: "BERSA-LM-110M",
      artifactPrefix: missing.prefix,
      artifactManifestKey: missing.artifactManifestKey,
    })).rejects.toThrow("Missing or corrupted BERSA artifact shard");

    const changedStore = new MemoryStore();
    await candidate(changedStore, "changed-shard");
    changedStore.values.set(
      "artifacts/changed-shard/tensors/weight/000000.i8",
      new Uint8Array([1]),
    );
    await expect(promoteBersaModelVersion(changedStore, "changed-shard"))
      .rejects.toThrow("Missing or corrupted BERSA artifact shard");
  });

  it("refuses promotion if the registered manifest or tokenizer changes", async () => {
    const manifestStore = new MemoryStore();
    await candidate(manifestStore, "changed-manifest");
    const manifestKey = "artifacts/changed-manifest/manifest.json";
    manifestStore.values.set(manifestKey, new TextEncoder().encode("{}"));
    await expect(promoteBersaModelVersion(manifestStore, "changed-manifest"))
      .rejects.toThrow("manifest changed after registration");

    const tokenizerStore = new MemoryStore();
    await candidate(tokenizerStore, "changed-tokenizer");
    tokenizerStore.values.set(
      "artifacts/changed-tokenizer/tokenizer.json",
      new TextEncoder().encode("{\"tokens\":[]}"),
    );
    await expect(promoteBersaModelVersion(tokenizerStore, "changed-tokenizer"))
      .rejects.toThrow("tokenizer artifact is missing or changed");
  });

  it("pins the candidate training report and refuses promotion after it changes", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "report-pinned");
    const reportKey = `${artifacts.prefix}/training-report.json`;
    await store.put(reportKey, new TextEncoder().encode(JSON.stringify({
      format: "BERSA-CANDIDATE-TRAINING-REPORT",
      evaluationStatus: "requires-independent-review",
      heldOutTest: { examples: 12, tokens: 100, loss: 1.2, perplexity: 3.3 },
    })));
    await registerBersaModelVersion(store, {
      versionId: "report-pinned",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
      trainingReportKey: reportKey,
    });
    await validateBersaModelVersion(store, "report-pinned", report);
    await store.put(reportKey, new TextEncoder().encode("{\"tampered\":true}"));
    await expect(promoteBersaModelVersion(store, "report-pinned"))
      .rejects.toThrow("candidate training report is missing or changed");
  });

  it("refuses registration when the tokenizer artifact is missing", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "missing-tokenizer");
    store.values.delete(`${artifacts.prefix}/tokenizer.json`);
    await expect(registerBersaModelVersion(store, {
      versionId: "missing-tokenizer",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    })).rejects.toThrow("tokenizer artifact must exist");
  });

  it("refuses a manifest for a different model or an unrelated manifest key", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "wrong-model", "OTHER-MODEL");
    await expect(registerBersaModelVersion(store, {
      versionId: "wrong-model",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    })).rejects.toThrow("model name does not match");

    const matching = await publishTestArtifacts(store, "wrong-key");
    await expect(registerBersaModelVersion(store, {
      versionId: "wrong-key",
      modelName: "BERSA-LM-110M",
      artifactPrefix: matching.prefix,
      artifactManifestKey: "artifacts/another-version/manifest.json",
    })).rejects.toThrow("manifest key must match");
  });


  it("uses PostgreSQL for registration, validation and atomic promotion when a control plane is supplied", async () => {
    const store = new MemoryStore();
    const artifacts = await publishTestArtifacts(store, "postgres-version-001");
    const calls: unknown[][] = [];
    const controlPlane: BersaModelRegistryControlPlane = {
      async getActive() { return null; },
      async getRevision(modelName) {
        calls.push(["getRevision", modelName]);
        return 12;
      },
      async registerVersion(record) { calls.push(["registerVersion", record.versionId]); },
      async validateVersion(modelName, versionId) { calls.push(["validateVersion", modelName, versionId]); },
      async transitionActive(modelName, versionId, expectedRevision, reason) {
        calls.push(["transitionActive", modelName, versionId, expectedRevision, reason]);
        return {
          format: "BERSA-ACTIVE-MODEL",
          schemaVersion: 1,
          modelName,
          versionId,
          changedAt: "2026-12-15T12:30:00.000Z",
          reason,
          revision: expectedRevision + 1,
        };
      },
    };

    await registerBersaModelVersion(store, {
      versionId: "postgres-version-001",
      modelName: "BERSA-LM-110M",
      artifactPrefix: artifacts.prefix,
      artifactManifestKey: artifacts.artifactManifestKey,
    }, controlPlane);
    await validateBersaModelVersion(store, "postgres-version-001", report, controlPlane);
    const pointer = await promoteBersaModelVersion(
      store, "postgres-version-001", "2026-12-15T12:30:00.000Z", controlPlane,
    );

    expect(pointer.versionId).toBe("postgres-version-001");
    expect(calls).toEqual([
      ["registerVersion", "postgres-version-001"],
      ["validateVersion", "BERSA-LM-110M", "postgres-version-001"],
      ["getRevision", "BERSA-LM-110M"],
      ["transitionActive", "BERSA-LM-110M", "postgres-version-001", 12, "promotion"],
    ]);
    expect(await store.get("model-versions/active/BERSA-LM-110M.json")).toBeNull();
  });

  it("does not allow a version ID to be reused", async () => {
    const store = new MemoryStore();
    await candidate(store, "version-201");
    await expect(registerBersaModelVersion(store, {
      versionId: "version-201", modelName: "BERSA-LM-110M",
      artifactPrefix: "artifacts/version-201",
      artifactManifestKey: "artifacts/version-201/manifest.json",
    })).rejects.toThrow("cannot be reused");
  });
});
