import { describe, expect, it } from "vitest";
import { corpusFingerprint, prepareTrainingCorpus, type CorpusInputRecord } from "../src/corpus-preparation";
import type { BersaArtifactStore } from "./artifact-store";
import { appendBersaCorpusRejectionDiagnostics, appendBersaPreparedCorpusBatch, markBersaCorpusRecordsRemoved } from "./corpus-batch-store";
import { assertBersaStoredCorpusAdmitted, assessBersaStoredCorpusAdmission } from "./stored-corpus-admission";
import { BERSA_TRAINING_DOSSIERS } from "./training-dossiers";
import { BERSA_MAX_DOCUMENT_CHARACTERS } from "./document-limits";

function memoryStore(): BersaArtifactStore {
  const values = new Map<string, Uint8Array>();
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => { values.set(key, value.slice()); },
  };
}
function record(id: string, dossierId: string, language = "fr"): CorpusInputRecord {
  return {
    id, title: "Document " + id,
    text: "Contenu scientifique suffisamment long pour le dossier " + dossierId + ", référence " + id + ".",
    language, authorization: "cc-by", includeInTraining: true,
    attribution: "Source ouverte attribuée", sourceUrl: "https://example.org/" + id,
    rightsReview: {
      reviewId: "review-" + id, reviewerId: "human-reviewer",
      reviewedAt: "2026-12-15T12:00:00.000Z", authorization: "cc-by",
      evidenceUrl: "https://creativecommons.org/licenses/by/4.0/",
      evidenceDescription: "Licence consultée et conditions d'utilisation vérifiées.",
      commercialUseConfirmed: true, derivativeUseConfirmed: true,
    },
  };
}
describe("BERSA stored corpus admission", () => {
  it("audits every dossier from persisted batches", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "audit-test" };
    for (let index = 0; index < BERSA_TRAINING_DOSSIERS.length; index += 1) {
      const dossier = BERSA_TRAINING_DOSSIERS[index]!;
      const prepared = prepareTrainingCorpus([record("doc-" + index, dossier.id)]).records
        .map((item) => ({ ...item, dossierId: dossier.id }));
      await appendBersaPreparedCorpusBatch(store, storage, {
        dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
        records: prepared, rejectedCount: 0,
      });
    }
    const options = { minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0 };
    const report = await assessBersaStoredCorpusAdmission(store, storage, options);
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(10);
    expect(report.requiredRecords).toBe(10);
    await expect(assertBersaStoredCorpusAdmitted(store, storage, options)).resolves.toMatchObject({ passed: true });
  });
  it("admits a single document above one million characters under the ten-million default", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "large-document-admission" };
    const base = record("large-document", "general");
    const paragraphA = "Le présent document expose les règles de droit administratif et leur application dans les institutions publiques. ";
    const paragraphB = "La procédure doit respecter les garanties fondamentales, la motivation des décisions et le contrôle juridictionnel. ";
    let text = "";
    while (text.length < 1_000_100) text += paragraphA + paragraphB;
    text = text.slice(0, 1_000_100);
    const prepared = prepareTrainingCorpus([{ ...base, text }]).records
      .map((item) => ({ ...item, dossierId: "general" }));
    expect(prepared).toHaveLength(1);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: "general", batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(1);
    expect(BERSA_MAX_DOCUMENT_CHARACTERS).toBe(10_000_000);
  });
  it("returns durable rejection diagnostics when the corpus has no accepted batches", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "rejection-audit" };
    await appendBersaCorpusRejectionDiagnostics(store, storage, {
      dossierId: "general",
      rejectedCount: 1,
      reasons: [{ reason: "Texte corrompu : caractère de remplacement.", count: 1 }],
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.acceptedRecords).toBe(0);
    expect(report.rejectionDiagnostics[0]?.reasons[0]?.reason)
      .toContain("Texte corrompu");
    expect(report.failures).toContain("Le pilote documentaire exige au moins un document admis dans un dossier.");
  });

  it("excludes quarantined documents deleted after durable batch acceptance", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "deleted-source-exclusion" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("deleted-source", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    await expect(markBersaCorpusRecordsRemoved(store, storage, ["deleted-source"])).resolves.toBe(1);
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
      minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 0,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.acceptedRecords).toBe(0);
    expect(report.dossierCounts[dossier.id]).toBe(0);
    expect(report.passed).toBe(false);
    expect(report.failures).toContain("Le pilote documentaire exige au moins un document admis dans un dossier.");
  });

  it("enforces configurable minimum record counts for each language in each dossier", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "language-balance" };
    for (let index = 0; index < BERSA_TRAINING_DOSSIERS.length; index += 1) {
      const dossier = BERSA_TRAINING_DOSSIERS[index]!;
      const prepared = prepareTrainingCorpus([record("language-doc-" + index, dossier.id)]).records
        .map((item) => ({ ...item, dossierId: dossier.id }));
      await appendBersaPreparedCorpusBatch(store, storage, {
        dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
        records: prepared, rejectedCount: 0,
      });
    }
    const thresholds = { minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
      minimumRecordsByLanguageByDossier: { general: { fr: 1, ln: 1 } } };
    const incomplete = await assessBersaStoredCorpusAdmission(store, storage, thresholds);
    expect(incomplete.passed).toBe(false);
    expect(incomplete.failures.some((failure) => failure.includes("manquant(s) en langue ln"))).toBe(true);

    const lingala = prepareTrainingCorpus([record("language-doc-ln", "general", "ln")]).records
      .map((item) => ({ ...item, dossierId: "general" }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: "general", batchNumber: 2, firstLine: 2, lastLine: 2,
      records: lingala, rejectedCount: 0,
    });
    const complete = await assessBersaStoredCorpusAdmission(store, storage, thresholds);
    expect(complete.passed).toBe(true);
    expect(complete.languageCountsByDossier["general"]?.["ln"]).toBe(1);
  });

  it("rejects invalid per-language corpus thresholds", async () => {
    await expect(assessBersaStoredCorpusAdmission(memoryStore(),
      { prefix: "corpus", corpusId: "invalid-language-threshold" }, {
        minimumRecordsByLanguageByDossier: { unknown: { fr: 1 } },
      })).rejects.toThrow("Invalid BERSA per-language corpus threshold");
    await expect(assessBersaStoredCorpusAdmission(memoryStore(),
      { prefix: "corpus", corpusId: "invalid-language-count" }, {
        minimumRecordsByLanguageByDossier: { general: { fr: 0 } },
      })).rejects.toThrow("Invalid BERSA per-language corpus threshold");
  });

  it("requires French in every dossier by default while allowing an explicit dossier override", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "default-french-coverage" };
    for (let index = 0; index < BERSA_TRAINING_DOSSIERS.length; index += 1) {
      const dossier = BERSA_TRAINING_DOSSIERS[index]!;
      const language = dossier.id === "general" ? "ln" : "fr";
      const prepared = prepareTrainingCorpus([record("coverage-doc-" + index, dossier.id, language)]).records
        .map((item) => ({ ...item, dossierId: dossier.id }));
      await appendBersaPreparedCorpusBatch(store, storage, {
        dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
        records: prepared, rejectedCount: 0,
      });
    }
    const base = { minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0 };
    const defaultReport = await assessBersaStoredCorpusAdmission(store, storage, base);
    expect(defaultReport.passed).toBe(false);
    expect(defaultReport.failures).toContain("Langue fr absente du dossier general.");

    const overridden = await assessBersaStoredCorpusAdmission(store, storage, {
      ...base, requiredLanguagesByDossier: { general: ["ln"] },
    });
    expect(overridden.passed).toBe(true);
  });

  it("rejects malformed required-language policy before reading the corpus", async () => {
    const store = memoryStore();
    await expect(assessBersaStoredCorpusAdmission(store, {
      prefix: "corpus", corpusId: "unknown-language-dossier",
    }, { requiredLanguagesByDossier: { unknown: ["fr"] } }))
      .rejects.toThrow("Invalid BERSA required-language configuration");
    await expect(assessBersaStoredCorpusAdmission(store, {
      prefix: "corpus", corpusId: "duplicate-required-language",
    }, { requiredLanguagesByDossier: { general: ["fr", "fr"] } }))
      .rejects.toThrow("Invalid BERSA required-language configuration");
  });

  it("rejects a manifest that points a batch outside its corpus namespace", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "tampered-path" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("tampered-doc", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const manifestKey = "corpus/tampered-path/manifest.json";
    const manifest = JSON.parse(new TextDecoder().decode(values.get(manifestKey)!));
    manifest.batches[0].contentKey = "other-corpus/batches/science/00000001.json";
    values.set(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)));
    values.set("other-corpus/batches/science/00000001.json",
      new TextEncoder().encode(JSON.stringify(prepared)));

    await expect(assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    })).rejects.toThrow("Invalid BERSA corpus batch metadata");
  });

  it("admits persisted records without legal-review evidence", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "no-legal-proof" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const source = record("unreviewed-doc", dossier.id);
    delete source.rightsReview;
    const prepared = prepareTrainingCorpus([source]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    expect(prepared).toHaveLength(1);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    expect(report.acceptedRecords).toBe(1);
    expect(report.failures.some((failure) => /droits|preuve|validation humaine/i.test(failure))).toBe(false);
  });

  it("admits a persisted document whose source language is undetermined", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "undetermined-language-admission" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("und-language-doc", dossier.id, "und")]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    expect(prepared).toHaveLength(1);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
      allowSingleDocumentPilot: true,
      requiredLanguagesByDossier: { [dossier.id]: ["und"] },
    });
    expect(report.passed).toBe(true);
    expect(report.languageCountsByDossier[dossier.id]?.["und"]).toBe(1);
  });

  it("blocks legacy persisted batches until a SHA-256 payload fingerprint is published", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "legacy-without-sha" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("legacy-sha-doc", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    const manifest = await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const legacy = JSON.parse(JSON.stringify(manifest));
    delete legacy.batches[0].payloadSha256;
    values.set("corpus/legacy-without-sha/manifest.json", new TextEncoder().encode(JSON.stringify(legacy)));
    await expect(assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    })).rejects.toThrow("no SHA-256 integrity fingerprint");
  });

  it("blocks corrupted text introduced after corpus preparation", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "tampered-text" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("tampered-text-doc", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const key = "corpus/tampered-text/batches/general/00000001.json";
    const saved = JSON.parse(new TextDecoder().decode(values.get(key)!));
    saved[0].text += String.fromCharCode(0xfffd);
    saved[0].characterCount += 1;
    values.set(key, new TextEncoder().encode(JSON.stringify(saved)));
    await expect(assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    })).rejects.toThrow("payload SHA-256 does not match its published manifest");
  });
  it("blocks persisted records from the same canonical source split across datasets", async () => {
    const values = new Map<string, Uint8Array>();
    const store: BersaArtifactStore = {
      get: async (key) => values.get(key)?.slice() ?? null,
      put: async (key, value) => { values.set(key, value.slice()); },
    };
    const storage = { prefix: "corpus", corpusId: "source-split-leak" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const inputs = [
      { ...record("same-source-a", dossier.id), sourceUrl: "https://example.org/paper?utm_source=first" },
      { ...record("same-source-b", dossier.id), sourceUrl: "https://EXAMPLE.org/paper/?utm_source=second",
        text: "Un second contenu de recherche distinct, suffisamment long pour le corpus documentaire BERSA." },
    ];
    const prepared = prepareTrainingCorpus(inputs).records.map((item) => ({ ...item, dossierId: dossier.id }));
    expect(prepared).toHaveLength(2);
    expect(prepared[0]!.split).toBe(prepared[1]!.split);
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 2,
      records: prepared, rejectedCount: 0,
    });
    const key = "corpus/source-split-leak/batches/general/00000001.json";
    const saved = JSON.parse(new TextDecoder().decode(values.get(key)!));
    saved[1].split = saved[0].split === "train" ? "test" : "train";
    const payload = new TextEncoder().encode(JSON.stringify(saved));
    values.set(key, payload);
    const manifestKey = "corpus/source-split-leak/manifest.json";
    const manifest = JSON.parse(new TextDecoder().decode(values.get(manifestKey)!));
    const digest = await crypto.subtle.digest("SHA-256", payload);
    manifest.batches[0].payloadSha256 = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    values.set(manifestKey, new TextEncoder().encode(JSON.stringify(manifest)));
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      minimumRecordsPerDossier: 1, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0,
    });
    expect(report.passed).toBe(false);
    expect(report.failures.some((failure) => failure.includes("Fuite entre partitions"))).toBe(true);
  });
  it("refuses corrupted source text before writing a corpus batch", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "corrupted-before-write" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("corrupted-before-write-doc", dossier.id)]).records
      .map((item) => {
        const text = item.text + String.fromCharCode(0xfffd);
        return { ...item, text, characterCount: text.length, contentFingerprint: corpusFingerprint(text),
          dossierId: dossier.id };
      });
    await expect(appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    })).rejects.toThrow("corrupted or inconsistent source text");
  });
  it("admits one technically valid document for the incremental pilot without requiring all dossiers or source-level splits", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "single-document-pilot" };
    const dossier = BERSA_TRAINING_DOSSIERS.find((item) => item.id === "law-governance")!;
    const prepared = prepareTrainingCorpus([record("pilot-approved", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
            minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 1,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(1);
    expect(report.dossierCounts["law-governance"]).toBe(1);
      });

  it("admits a one-document pilot without licence evidence or human rights approval", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "single-document-no-rights" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const source = record("pilot-unapproved", dossier.id);
    delete source.rightsReview;
    const prepared = prepareTrainingCorpus([source]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
            minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 1,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(1);
  });

  it("admits multiple technically valid documents in the incremental pilot", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "multi-document-pilot" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([
      record("pilot-one", dossier.id), record("pilot-two", dossier.id),
    ]).records.map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 2,
      records: prepared, rejectedCount: 0,
    });
    const report = await assessBersaStoredCorpusAdmission(store, storage, {
      allowSingleDocumentPilot: true,
            minimumRecordsPerDossier: 1,
      minimumTrainingRecords: 1,
      minimumValidationRecords: 0,
      minimumTestRecords: 0,
    });
    expect(report.passed).toBe(true);
    expect(report.acceptedRecords).toBe(2);
    expect(report.dossierCounts['general']).toBe(2);
  });

  it("blocks when a dossier is below threshold", async () => {
    const store = memoryStore();
    const storage = { prefix: "corpus", corpusId: "incomplete-test" };
    const dossier = BERSA_TRAINING_DOSSIERS[0]!;
    const prepared = prepareTrainingCorpus([record("only-one", dossier.id)]).records
      .map((item) => ({ ...item, dossierId: dossier.id }));
    await appendBersaPreparedCorpusBatch(store, storage, {
      dossierId: dossier.id, batchNumber: 1, firstLine: 1, lastLine: 1,
      records: prepared, rejectedCount: 0,
    });
    const options = { minimumRecordsPerDossier: 2, minimumTrainingRecords: 0,
      minimumValidationRecords: 0, minimumTestRecords: 0 };
    const report = await assessBersaStoredCorpusAdmission(store, storage, options);
    expect(report.passed).toBe(false);
    expect(report.failures.some((failure) => failure.includes("manquant"))).toBe(true);
    await expect(assertBersaStoredCorpusAdmitted(store, storage, options)).rejects.toThrow("BERSA training blocked");
  });


});
