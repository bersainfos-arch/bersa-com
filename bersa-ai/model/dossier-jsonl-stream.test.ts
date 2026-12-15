import { describe, expect, it } from "vitest";
import { streamBersaDossierJsonlChunks } from "./dossier-jsonl-stream";

const row = (id: string, text = "Ce document contient suffisamment de texte pour être admis dans le corpus scientifique indépendant de BERSA.") =>
  JSON.stringify({
    id,
    title: "Document scientifique",
    text,
    language: "fr",
    authorization: "cc-by",
    sourceUrl: "https://example.org/source",
    attribution: "Auteur identifié, licence CC BY",
    includeInTraining: true,
  });

async function* chunks(values: string[]): AsyncGenerator<string> {
  for (const value of values) yield value;
}

describe("BERSA chunk-streaming JSONL ingestion", () => {
  it("handles JSON records split across arbitrary chunk boundaries", async () => {
    const source = row("one") + "\n" + row("two");
    const batches = [];
    for await (const batch of streamBersaDossierJsonlChunks(
      "science",
      chunks([source.slice(0, 17), source.slice(17, 83), source.slice(83)]),
      { recordsPerBatch: 1 },
    )) batches.push(batch);

    expect(batches.map((batch) => batch.records.map((record) => record.id))).toEqual([["one"], ["two"]]);
    expect(batches.map((batch) => [batch.firstLine, batch.lastLine])).toEqual([[1, 1], [2, 2]]);
  });

  it("rejects duplicate identifiers across streamed batches", async () => {
    const batches = [];
    for await (const batch of streamBersaDossierJsonlChunks(
      "science",
      chunks([row("same") + "\n", row("same")]),
      { recordsPerBatch: 1 },
    )) batches.push(batch);

    expect(batches[0]?.records).toHaveLength(1);
    expect(batches[1]?.records).toHaveLength(0);
    expect(batches[1]?.issues.some((issue) => issue.reason.includes("lot précédent"))).toBe(true);
  });

  it("rejects oversized lines without retaining their contents", async () => {
    const batches = [];
    for await (const batch of streamBersaDossierJsonlChunks(
      "science",
      chunks(["x".repeat(row("valid").length + 20) + "\n" + row("valid")]),
      { maxLineCharacters: row("valid").length + 5, recordsPerBatch: 1 },
    )) batches.push(batch);

    expect(batches[0]?.records).toHaveLength(0);
    expect(batches[0]?.issues[0]?.reason).toContain("Ligne trop longue");
    expect(batches[1]?.records[0]?.id).toBe("valid");
  });

  it("enforces the global input limit", async () => {
    const iterator = streamBersaDossierJsonlChunks(
      "science",
      chunks([row("one") + "\n" + row("two")]),
      { recordsPerBatch: 1, maxTotalRecords: 1 },
    );
    await expect(async () => {
      for await (const _batch of iterator) { /* consume */ }
    }).rejects.toThrow("Limite globale");
  });
});
