import { describe, expect, it } from "vitest";
import { streamBersaDossierJsonlBatches } from "./dossier-jsonl-batches";

const line = (id: string) => JSON.stringify({
  id,
  title: "Document de test",
  text: "Ce document de test contient assez de caractères pour être accepté dans le corpus BERSA.",
  language: "fr",
  authorization: "cc-by",
  includeInTraining: true,
});

describe("BERSA bounded JSONL batches", () => {
  it("yields bounded batches and preserves physical line numbers", () => {
    const source = [line("a"), "", line("b"), line("c")].join("\n");
    const batches = [...streamBersaDossierJsonlBatches("general", source, { recordsPerBatch: 2 })];
    expect(batches.map((batch) => batch.records.length)).toEqual([2, 1]);
    expect(batches[0]?.firstLine).toBe(1);
    expect(batches[1]?.firstLine).toBe(4);
    expect(batches[1]?.lastLine).toBe(4);
  });

  it("rejects identifiers repeated in later batches", () => {
    const batches = [...streamBersaDossierJsonlBatches(
      "general",
      [line("same"), line("other"), line("same")].join("\n"),
      { recordsPerBatch: 1 },
    )];
    expect(batches[0]?.records).toHaveLength(1);
    expect(batches[2]?.records).toHaveLength(0);
    expect(batches[2]?.issues.some((issue) => issue.reason.includes("lot précédent"))).toBe(true);
  });

  it("rejects invalid batch sizes", () => {
    expect(() => [...streamBersaDossierJsonlBatches("general", line("a"), { recordsPerBatch: 0 })])
      .toThrow("recordsPerBatch");
  });
});
