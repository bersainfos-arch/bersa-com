import { describe, expect, it } from "vitest";
import { buildBersaDataset, formatBersaDocumentTrainingConversation, prepareBersaDatasetStream, prepareBersaAsyncDatasetStream, splitBersaSingleDocumentPilotRecord, streamBersaDatasetExamples } from "./dataset";
import { corpusSourceGroupFingerprint, type PreparedCorpusRecord } from "../src/corpus-preparation";
import type { BersaTrainingExample } from "./dataset";

function record(id: string, text: string, split: PreparedCorpusRecord["split"]): PreparedCorpusRecord {
  return {
    id, title: id, text, language: "fr", authorization: "cc-by",
    contentFingerprint: id.padEnd(8, "0").slice(0, 8),
    split, characterCount: text.length,
  };
}

describe("BERSA leakage-aware dataset builder", () => {
  it("formats source documents as grounded assistant turns without changing their wording", async () => {
    const source = record(
      "chat-format-source",
      "La recherche scientifique formule des hypothèses, observe les phénomènes et vérifie les résultats.",
      "train",
    );
    const formatted = formatBersaDocumentTrainingConversation(source);
    expect(formatted).toContain("<| system |>");
    expect(formatted).toContain("<| user |>");
    expect(formatted).toContain("chat-format-source");
    expect(formatted).toContain("<| assistant |>");
    expect(formatted.endsWith(source.text)).toBe(true);

    const dataset = buildBersaDataset([source], 128, 32, 32);
    expect(dataset.tokenizer.decode(dataset.tokenizer.encode(formatted))).toBe(formatted.normalize("NFC"));

    async function* readRecords() { yield source; }
    const asyncDataset = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128, sequenceLength: 32, stride: 32,
      corpusFingerprint: "chat-format-fixture",
    });
    const examples: BersaTrainingExample[] = [];
    for await (const example of asyncDataset.createTrainingExamples()) examples.push(example);
    expect(examples.length).toBeGreaterThan(0);
    expect(asyncDataset.tokenizer.decode(asyncDataset.tokenizer.encode(formatted))).toBe(formatted.normalize("NFC"));
  });

  it("trains tokenizer only on train records and keeps validation/test separate", () => {
    const records = [
      record("train-1", "Le savoir scientifique permet de comprendre le monde et de progresser.", "train"),
      record("validation-1", "Le validation contient un symbole Ω qui ne doit pas entraîner le vocabulaire.", "validation"),
      record("test-1", "Le test indépendant mesure les performances du modèle BERSA.", "test"),
    ];
    const dataset = buildBersaDataset(records, 128, 8, 8);
    expect(dataset.splits.train.recordCount).toBe(1);
    expect(dataset.splits.validation.recordCount).toBe(1);
    expect(dataset.splits.test.recordCount).toBe(1);
    expect(dataset.splits.train.examples.length).toBeGreaterThan(0);
    expect(dataset.splits.validation.examples.every((example) => example.recordId === "validation-1")).toBe(true);
    expect(dataset.tokenizer.encode("Ω")).toEqual([dataset.tokenizer.unknownTokenId]);
  });

  it("splits one pilot document into complete, non-overlapping train, validation and test segments", () => {
    const text = Array.from({ length: 120 }, (_, index) =>
      `Section ${index} : la recherche scientifique documente les connaissances et les résultats vérifiables.\\n`).join("");
    const source = record("pilot-source", text, "train");
    const segments = splitBersaSingleDocumentPilotRecord(source, 8);
    expect(segments.map((item) => item.split)).toEqual(["train", "validation", "test"]);
    expect(segments.map((item) => item.id)).toEqual([
      "pilot-source::pilot-train", "pilot-source::pilot-validation", "pilot-source::pilot-test",
    ]);
    expect(segments.map((item) => item.text).join("")).toBe(text);
    expect(new Set(segments.map((item) => item.contentFingerprint)).size).toBe(3);
    expect(segments.every((item) => item.characterCount === item.text.length)).toBe(true);
  });

  it("keeps a short one-document pilot in training without inventing validation or test data", () => {
    const short = record("short-pilot", "Texte court.".repeat(20), "train");
    const result = splitBersaSingleDocumentPilotRecord(short, 32);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: short.id,
      split: "train",
      text: short.text,
      characterCount: short.text.length,
    });
  });

  it("keeps short admissible records with a variable-length training window", async () => {
    const short = record(
      "short-admissible",
      "La recherche scientifique documente les résultats et les connaissances utiles.",
      "train",
    );
    const sync = buildBersaDataset([short], 128, 256, 256);
    expect(sync.splits.train.examples).toHaveLength(1);
    expect(sync.splits.train.examples[0]!.inputTokenIds.length).toBeGreaterThan(0);
    expect(sync.splits.train.examples[0]!.inputTokenIds.length).toBeLessThan(256);

    async function* readRecords() { yield short; }
    const asyncDataset = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 256,
      stride: 256,
    });
    const examples: BersaTrainingExample[] = [];
    for await (const example of asyncDataset.createTrainingExamples()) examples.push(example);
    expect(examples).toHaveLength(1);
    expect(examples[0]!.inputTokenIds.length).toBe(sync.splits.train.examples[0]!.inputTokenIds.length);
  });

  it("creates aligned next-token inputs and targets", () => {
    const dataset = buildBersaDataset([
      record("train-1", "La recherche scientifique produit des connaissances vérifiables.", "train"),
    ], 96, 6, 6);
    const example = dataset.splits.train.examples[0]!;
    expect(example.inputTokenIds).toHaveLength(6);
    expect(example.targetTokenIds).toHaveLength(6);
    expect(example.targetTokenIds.slice(0, -1)).toEqual(example.inputTokenIds.slice(1));
  });

  it("prepares asynchronous splits without training the tokenizer on validation or test", async () => {
    const records = [
      record("async-train", "La recherche scientifique améliore la connaissance.", "train"),
      record("async-validation", "Validation avec symbole Ω absent de l'entraînement.", "validation"),
      record("async-test", "Test indépendant du modèle BERSA.", "test"),
    ];
    async function* readRecords() {
      for (const item of records) yield item;
    }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128, sequenceLength: 5, stride: 5,
      maximumUniqueSegments: 1_000,
    });
    const train: BersaTrainingExample[] = [];
    for await (const example of prepared.createTrainingExamples()) train.push(example);
    const validation: BersaTrainingExample[] = [];
    for await (const example of prepared.createValidationExamples()) validation.push(example);
    const test: BersaTrainingExample[] = [];
    for await (const example of prepared.createTestExamples()) test.push(example);
    expect(train.length).toBeGreaterThan(0);
    expect(validation.every((example) => example.recordId === "async-validation")).toBe(true);
    expect(test.every((example) => example.recordId === "async-test")).toBe(true);
    expect(prepared.tokenizer.encode("Ω")).toEqual([prepared.tokenizer.unknownTokenId]);
  });

  it("rejects an asynchronous corpus without training records", async () => {
    async function* readRecords() {
      yield record("only-validation", "Validation uniquement.", "validation");
    }
    await expect(prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 64, sequenceLength: 4,
    })).rejects.toThrow("training-split record");
  });

  it("requires an authorized training split", () => {
    expect(() => buildBersaDataset([
      record("validation-1", "Ce document est réservé à la validation du modèle BERSA.", "validation"),
    ], 64, 4)).toThrow("training-split record");
  });
  it("streams examples without materializing the full split", () => {
    const records = [
      record("train-a", "La science vérifie les hypothèses par des méthodes rigoureuses.", "train"),
      record("train-b", "La connaissance progresse grâce à la recherche et à l'observation.", "train"),
    ];
    const dataset = buildBersaDataset(records, 128, 5, 5);
    const streamed = [...streamBersaDatasetExamples(records, dataset.tokenizer, 5, 5)];
    expect(streamed).toEqual(dataset.splits.train.examples);
    expect(streamed.every((example) => example.inputTokenIds.length === 5
      && example.targetTokenIds.length === 5)).toBe(true);
  });

  it("repairs a missing test partition by moving an entire canonical source group", async () => {
    const urls = [
      "https://example.org/source-a",
      "https://example.org/source-b",
      "https://example.org/source-c",
    ].sort((left, right) =>
      corpusSourceGroupFingerprint(left).localeCompare(corpusSourceGroupFingerprint(right)),
    );
    const text = "La recherche scientifique produit des connaissances vérifiables et documente les résultats. ".repeat(12);
    const records = [
      { ...record("train-duplicate-1", text, "train"), sourceUrl: urls[0]!, dossierId: "general" },
      { ...record("train-duplicate-2", text, "train"), sourceUrl: urls[0]!, dossierId: "general" },
      { ...record("train-source-b", text, "train"), sourceUrl: urls[1]!, dossierId: "general" },
      { ...record("train-source-c", text, "train"), sourceUrl: urls[2]!, dossierId: "general" },
      { ...record("validation-source", text, "validation"), sourceUrl: "https://example.org/validation", dossierId: "general" },
    ];
    async function* readRecords() {
      for (const item of records) yield item;
    }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 32,
      stride: 32,
      repairMissingEvaluationSplits: true,
    });
    expect(prepared.partitionAdjustments).toHaveLength(1);
    expect(prepared.partitionAdjustments[0]).toMatchObject({
      sourceGroupFingerprint: corpusSourceGroupFingerprint(urls[0]!),
      from: "train",
      to: "test",
      recordIds: ["train-duplicate-1", "train-duplicate-2"],
    });

    const collect = async (source: AsyncIterable<BersaTrainingExample>) => {
      const ids = new Set<string>();
      for await (const example of source) ids.add(example.recordId);
      return ids;
    };
    const [train, validation, test] = await Promise.all([
      collect(prepared.createTrainingExamples()),
      collect(prepared.createValidationExamples()),
      collect(prepared.createTestExamples()),
    ]);
    for (const id of ["train-duplicate-1", "train-duplicate-2"]) {
      expect(train.has(id)).toBe(false);
      expect(validation.has(id)).toBe(false);
      expect(test.has(id)).toBe(true);
    }
    expect(train.size).toBeGreaterThan(0);
    expect(validation.has("validation-source")).toBe(true);
    expect(test.size).toBeGreaterThan(0);
  });

  it("refuses held-out partition repair when it would remove the last training source", async () => {
    const text = "La recherche scientifique produit des connaissances vérifiables. ".repeat(8);
    const records = [
      { ...record("only-training-source", text, "train"), sourceUrl: "https://example.org/only-train", dossierId: "general" },
      { ...record("existing-validation-source", text, "validation"), sourceUrl: "https://example.org/validation-only", dossierId: "general" },
    ];
    async function* readRecords() {
      for (const item of records) yield item;
    }
    await expect(prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 32,
      stride: 32,
      repairMissingEvaluationSplits: true,
    })).rejects.toThrow("without removing the last training source from a dossier");
  });

  it("streams every document through all three pilot partitions without corpus truncation", async () => {
    const longText = Array.from({ length: 160 }, (_, index) =>
      `Paragraphe ${index} : BERSA développe la connaissance scientifique, la recherche et l'innovation.\\n`).join("");
    const records = [
      record("pilot-document-a", longText, "train"),
      record("pilot-document-b", longText.replaceAll("scientifique", "juridique"), "train"),
    ];
    async function* readRecords() {
      for (const item of records) yield item;
    }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 16,
      stride: 16,
      maximumUniqueSegments: 10_000,
      singleDocumentPilot: true,
    });
    const collect = async (source: AsyncIterable<BersaTrainingExample>) => {
      const ids = new Set<string>();
      for await (const example of source) ids.add(example.recordId);
      return ids;
    };
    const [train, validation, test] = await Promise.all([
      collect(prepared.createTrainingExamples()),
      collect(prepared.createValidationExamples()),
      collect(prepared.createTestExamples()),
    ]);
    for (const id of ["pilot-document-a", "pilot-document-b"]) {
      expect(train.has(id + "::pilot-train")).toBe(true);
      expect(validation.has(id + "::pilot-validation")).toBe(true);
      expect(test.has(id + "::pilot-test")).toBe(true);
    }
  });


  it("keeps short admitted documents in training without failing the whole pilot", async () => {
    const short = record("short-pilot-document", "Un texte court mais exploitable pour le pilote BERSA.", "validation");
    const result = splitBersaSingleDocumentPilotRecord(short, 64);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe(short.id);
    expect(result[0]?.split).toBe("train");
    expect(result[0]?.text).toBe(short.text);
  });

  it("repairs missing held-out partitions by moving whole canonical source groups", async () => {
    const records = [
      { ...record("source-a", "La recherche scientifique décrit les méthodes et les résultats du premier dossier.", "train"), sourceUrl: "https://example.org/a", dossierId: "general" },
      { ...record("source-b", "La connaissance juridique repose sur les textes et les décisions du deuxième dossier.", "train"), sourceUrl: "https://example.org/b", dossierId: "general" },
      { ...record("source-c", "L'innovation pédagogique favorise la transmission des connaissances du troisième dossier.", "train"), sourceUrl: "https://example.org/c", dossierId: "general" },
    ];
    async function* readRecords() {
      for (const item of records) yield item;
    }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 8,
      stride: 8,
      repairMissingEvaluationSplits: true,
    });
    expect(prepared.partitionAdjustments).toHaveLength(2);
    expect(prepared.partitionAdjustments.every((item) =>
      item.from === "train" && ["validation", "test"].includes(item.to),
    )).toBe(true);
    const collectIds = async (source: AsyncIterable<BersaTrainingExample>) => {
      const ids = new Set<string>();
      for await (const example of source) ids.add(example.recordId);
      return ids;
    };
    const [train, validation, test] = await Promise.all([
      collectIds(prepared.createTrainingExamples()),
      collectIds(prepared.createValidationExamples()),
      collectIds(prepared.createTestExamples()),
    ]);
    expect(train.size).toBe(1);
    expect(validation.size).toBe(1);
    expect(test.size).toBe(1);
    expect([...train].some((id) => validation.has(id) || test.has(id))).toBe(false);
    expect([...validation].some((id) => test.has(id))).toBe(false);
  });

  it("requires multiple independent held-out source groups while preserving training data", async () => {
    const records = Array.from({ length: 7 }, (_, index) => ({
      ...record("quality-source-" + (index + 1), "Le corpus scientifique documente une connaissance distincte numéro " + (index + 1) + " pour évaluer le modèle BERSA.", "train"),
      sourceUrl: "https://example.org/quality-" + (index + 1),
      dossierId: "general",
    }));
    async function* readRecords() {
      for (const item of records) yield item;
    }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 8,
      stride: 8,
      repairMissingEvaluationSplits: true,
      minimumValidationSourceGroups: 2,
      minimumTestSourceGroups: 2,
    });
    expect(prepared.partitionAdjustments.filter((item) => item.to === "validation")).toHaveLength(2);
    expect(prepared.partitionAdjustments.filter((item) => item.to === "test")).toHaveLength(2);
    const collectIds = async (source: AsyncIterable<BersaTrainingExample>) => {
      const ids = new Set<string>();
      for await (const example of source) ids.add(example.recordId);
      return ids;
    };
    const [train, validation, test] = await Promise.all([
      collectIds(prepared.createTrainingExamples()),
      collectIds(prepared.createValidationExamples()),
      collectIds(prepared.createTestExamples()),
    ]);
    expect(train.size).toBe(3);
    expect(validation.size).toBe(2);
    expect(test.size).toBe(2);
    await expect(prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128,
      sequenceLength: 8,
      stride: 8,
      repairMissingEvaluationSplits: true,
      minimumValidationSourceGroups: 2,
      minimumTestSourceGroups: 2,
      minimumTrainingSourceGroups: 4,
    })).rejects.toThrow("independent training source groups");
  });
  it("selects substantial whole source groups for held-out partitions before short records", async () => {
    const records = [
      { ...record("short-source", "Texte bref exploitable pour BERSA.", "train"), sourceUrl: "https://example.org/short", dossierId: "general" },
      { ...record("long-source", "La recherche scientifique documente les méthodes et les résultats vérifiables. ".repeat(200), "train"), sourceUrl: "https://example.org/long", dossierId: "general" },
      { ...record("medium-source", "La connaissance progresse grâce aux observations et aux publications scientifiques. ".repeat(80), "train"), sourceUrl: "https://example.org/medium", dossierId: "general" },
    ];
    async function* readRecords() { for (const item of records) yield item; }
    const prepared = await prepareBersaAsyncDatasetStream(readRecords, {
      vocabularySize: 128, sequenceLength: 32, stride: 32,
      repairMissingEvaluationSplits: true,
    });
    expect(prepared.partitionAdjustments).toHaveLength(2);
    expect(prepared.partitionAdjustments[0]).toMatchObject({
      sourceGroupFingerprint: corpusSourceGroupFingerprint("https://example.org/long"),
      to: "validation",
    });
    expect(prepared.partitionAdjustments[1]).toMatchObject({
      sourceGroupFingerprint: corpusSourceGroupFingerprint("https://example.org/medium"),
      to: "test",
    });
    const validation: BersaTrainingExample[] = [];
    const test: BersaTrainingExample[] = [];
    for await (const example of prepared.createValidationExamples()) validation.push(example);
    for await (const example of prepared.createTestExamples()) test.push(example);
    expect(validation.length).toBeGreaterThan(1);
    expect(test.length).toBeGreaterThan(1);
    expect(validation.every((item) => item.recordId === "long-source")).toBe(true);
    expect(test.every((item) => item.recordId === "medium-source")).toBe(true);
  });

  it("prepares independent repeatable train, validation and test streams", () => {
    const records = [
      record("train-stream", "La science développe le savoir par observation.", "train"),
      record("validation-stream", "La validation mesure la qualité des résultats.", "validation"),
      record("test-stream", "Le test mesure la généralisation du modèle.", "test"),
    ];
    const prepared = prepareBersaDatasetStream(() => records, 128, 5, 5);
    const train = [...prepared.createTrainingExamples()];
    const validation = [...prepared.createValidationExamples()];
    const test = [...prepared.createTestExamples()];
    expect(train.length).toBeGreaterThan(0);
    expect(validation.every((example) => example.recordId === "validation-stream")).toBe(true);
    expect(test.every((example) => example.recordId === "test-stream")).toBe(true);
    expect([...prepared.createTrainingExamples()]).toEqual(train);
  });

});
