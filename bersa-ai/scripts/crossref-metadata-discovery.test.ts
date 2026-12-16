import { describe, expect, it, vi } from "vitest";
import { discoverCrossrefMetadata, mapCrossrefWork } from "./crossref-metadata-discovery";

describe("BERSA Crossref metadata discovery", () => {
  it("maps bibliographic metadata but never grants training rights", () => {
    const item = mapCrossrefWork({
      DOI: "10.1234/ABC",
      title: ["  A study of open education  "],
      author: [{ given: "Ada", family: "Lovelace" }],
      publisher: "Example Press",
      published: { "date-parts": [[2024, 3, 2]] },
      URL: "https://doi.org/10.1234/ABC",
      license: [{ URL: "https://creativecommons.org/licenses/by/4.0/" }],
    }, "2026-12-16T00:00:00.000Z", "science");
    expect(item?.doi).toBe("10.1234/abc");
    expect(item?.title).toBe("A study of open education");
    expect(item?.authors).toEqual(["Ada Lovelace"]);
    expect(item?.publicationDate).toBe("2024-03-02");
    expect(item?.rightsStatus).toBe("rights_pending");
    expect(item?.trainingEligible).toBe(false);\n    expect(item?.dossierId).toBe("science");\n    expect(item?.discoveryStatus).toBe("candidate_only");\n    expect(item?.rightsStatus).toBe("not_assessed");\n    expect(item?.fullTextStatus).toBe("not_retrieved");\n    expect(item?.url).toBe("https://doi.org/10.1234/abc");
    expect(item?.fullTextDownloaded).toBe(false);
  });

  it("rejects malformed records and non-HTTPS landing pages", () => {
    expect(mapCrossrefWork({ DOI: "bad", title: ["No DOI"] }, "2026-12-16T00:00:00.000Z")).toBeNull();
    const item = mapCrossrefWork({
      DOI: "10.1234/good", title: ["Valid"], URL: "http://example.org/article",
    }, "2026-12-16T00:00:00.000Z");
    expect(item?.landingPageUrl).toBeNull();
  });

  it("rejects impossible publication dates instead of normalizing them", () => {
    const item = mapCrossrefWork({
      DOI: "10.1234/date", title: ["Invalid date"], published: { "date-parts": [[2024, 2, 30]] },
    }, "2026-12-16T00:00:00.000Z");
    expect(item?.publicationDate).toBeNull();
  });

  it("deduplicates DOI records and limits metadata request size", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      message: { items: [
        { DOI: "10.1234/a", title: ["A"] },
        { DOI: "10.1234/A", title: ["A duplicate"] },
      ] },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const items = await discoverCrossrefMetadata({
      query: "open education",
      rows: 2,
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2026-12-16T00:00:00.000Z"),
    });
    expect(items).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledOnce();
    await expect(discoverCrossrefMetadata({ query: "AI", fetchImpl: fetchImpl as typeof fetch })).rejects.toThrow("3 et 200");
    await expect(discoverCrossrefMetadata({ query: "open science", rows: 51, fetchImpl: fetchImpl as typeof fetch })).rejects.toThrow("1 et 50");
  });

  it("rejects unknown dossier identifiers", async () => {\n    await expect(discoverCrossrefMetadata({ query: "open science", dossierId: "other" })).rejects.toThrow("Dossier");\n  });\n\n  it("fails closed on provider errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("unavailable", { status: 503 }));
    await expect(discoverCrossrefMetadata({
      query: "open science", dossierId: "science", fetchImpl: fetchImpl as typeof fetch,
    })).rejects.toThrow("HTTP 503");
  });
});
