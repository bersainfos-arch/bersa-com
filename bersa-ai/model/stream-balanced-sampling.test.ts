import { describe, expect, it } from "vitest";
import { streamBersaBalancedExamples } from "./stream-balanced-sampling";

async function* values<T>(items: readonly T[]): AsyncGenerator<T, void, undefined> {
  for (const item of items) yield item;
}

describe("BERSA bounded-memory balanced stream scheduler", () => {
  it("interleaves dossier/language groups in deterministic key order without dropping records", async () => {
    const result: string[] = [];
    for await (const item of streamBersaBalancedExamples({
      "science:fr": () => values(["sf1", "sf2", "sf3"]),
      "general:ln": () => values(["gl1"]),
      "general:fr": () => values(["gf1", "gf2"]),
    })) result.push(item);

    expect(result).toEqual(["gf1", "gl1", "sf1", "gf2", "sf2", "sf3"]);
    expect([...result].sort()).toEqual(["gf1", "gf2", "gl1", "sf1", "sf2", "sf3"]);
  });

  it("continues remaining groups after an empty stream is exhausted", async () => {
    const result: number[] = [];
    for await (const item of streamBersaBalancedExamples({
      empty: () => values([]),
      numbers: () => values([1, 2, 3]),
    })) result.push(item);
    expect(result).toEqual([1, 2, 3]);
  });

  it("rejects an empty group registry", async () => {
    const consume = async () => {
      for await (const _item of streamBersaBalancedExamples({})) { /* consume */ }
    };
    await expect(consume()).rejects.toThrow("At least one BERSA balanced training source");
  });

  it("closes unfinished source iterators when a consumer stops early", async () => {
    let closed = false;
    async function* source() {
      try {
        yield 1;
        yield 2;
      } finally {
        closed = true;
      }
    }
    for await (const _item of streamBersaBalancedExamples({ one: source })) break;
    expect(closed).toBe(true);
  });
});
