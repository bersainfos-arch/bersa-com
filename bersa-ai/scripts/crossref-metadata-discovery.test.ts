import { describe, expect, it, vi } from "vitest";
import { discoverCrossrefMetadata, mapCrossrefWork } from "./crossref-metadata-discovery";

describe("BERSA Crossref metadata discovery", () => {
  it("maps metadata to quarantined dossier candidates without granting rights", () => {
    const item = mapCrossrefWork({
      DOI: "10.1234/ABC",
      title: ["  A study of open education  "],
      author: [{ given: "Ada", family: "Lovelace" }],
      publisher: "Example Press",
      published: { "date-parts": [[2024, 3, 2]] },
      URL: "https://doi.org/10.1234/ABC",
      license: [{ URL: "https://creativecommons.org/licenses/by/4.0/" }],
    }, "2026-12-16T00:00:00.000Z", "science");
    expect(item).toMatchObject({
      provider: "Crossref",
      dossierId: "science",
      doi: "10.1234/abc",
      title: "A study of open education",
      authors: ["Ada Lovelace"],
      publicationDate: "2024-03-02",
      discoveryStatus: "candidate_only",
      rightsStatus: "not_assessed",
      fullTextStatus: "not_retrieved",
      trainingEligible: false,
      url: "https://doi.org/10.1234/abc",
    });
    expect(item?.licenseHints).toEqual(["https://creativecommons.org/licenses/by/4.0/"]);
  });

  it("rejects malformed records, invalid dossiers and impossible dates", () => {
    expect(mapCrossrefWork({ DOI: "bad", title: ["No DOI"] }, "2026-12-16T00:00:00.000Z", "science")).toBeNull();
    expect(() => mapCrossrefWork({ DOI: "10.1234/x", title: ["X"] }, "2026-12-16T00:00:00.000Z", "other")).toThrow("Dossier");
    const item = mapCrossrefWork({
      DOI: "10.1234/date", title: ["Invalid date"], published: { "date-parts": [[2024, 2, 30]] },
    }, "2026-12-16T00:00:00.000Z", "science");
    expect(item?.publicationDate).toBeNull();
  });

  it("deduplicates DOI records and validates request bounds", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      message: { items: [
        { DOI: "10.1234/a", title: ["A"] },
        { DOI: "10.1234/A", title: ["A duplicate"] },
      ] },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const items = await discoverCrossrefMetadata({
      query: "open education", dossierId: "education", rows: 2,
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2026-12-16T00:00:00.000Z"),
    });
    expect(items).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledOnce();
    await expect(discoverCrossrefMetadata({
      query: "AI", dossierId: "science", fetchImpl: fetchImpl as typeof fetch,
    })).rejects.toThrow("3 et 200");
    await expect(discoverCrossrefMetadata({
      query: "open science", dossierId: "science", rows: 51, fetchImpl: fetchImpl as typeof fetch,
    })).rejects.toThrow("1 et 50");
  });

  it("fails closed on provider errors and unknown dossiers", async () => {
    const fetchImpl = vi.fn(async () => new Response("unavailable", { status: 503 }));
    await expect(discoverCrossrefMetadata({
      query: "open science", dossierId: "science", fetchImpl: fetchImpl as typeof fetch,
    })).rejects.toThrow("HTTP 503");
    await expect(discoverCrossrefMetadata({ query: "open science", dossierId: "other" }))
      .rejects.toThrow("Dossier");
  });
});
