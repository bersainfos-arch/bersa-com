import { describe, expect, it, vi } from "vitest";
import type { BersaSourceCandidate } from "./dossier-source-discovery";
import { verifyBersaSourceCandidate } from "./source-candidate-verification";

const candidate = (url = "https://publisher.org/article"): BersaSourceCandidate => ({
  dossierId: "science", title: "Article", url, provider: "OpenAlex",
  excerpt: "Notice bibliographique", discoveryStatus: "candidate_only",
  rightsStatus: "not_assessed", fullTextStatus: "not_retrieved", trainingEligible: false,
});

describe("BERSA source candidate verification", () => {
  it("inspects page metadata and a declared Creative Commons licence without authorizing training", async () => {
    const html = '<html><head><title>Étude scientifique</title><meta name="citation_author" content="A. Auteur"><meta name="citation_publication_date" content="2025-02-01"><link rel="license" href="https://creativecommons.org/licenses/by/4.0/"></head><body><h1>Résultats</h1><p>Texte scientifique public pour contrôle documentaire.</p></body></html>';
    const fetcher = vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }));
    const result = await verifyBersaSourceCandidate(candidate(), { fetcher: fetcher as typeof fetch });
    expect(result.verificationStatus).toBe("metadata_inspected");
    expect(result.declaredRights).toBe("cc-by");
    expect(result.author).toBe("A. Auteur");
    expect(result.trainingAuthorization).toBe("unknown");
    expect(result.trainingEligible).toBe(false);
  });

  it("blocks private network and unsafe URLs before making a request", async () => {
    const fetcher = vi.fn();
    const result = await verifyBersaSourceCandidate(candidate("http://127.0.0.1/private"), { fetcher: fetcher as typeof fetch });
    expect(result.verificationStatus).toBe("blocked");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    "http://127.1/private",
    "http://2130706433/private",
    "http://0x7f000001/private",
    "http://0177.0.0.1/private",
    "http://10.0.0.1/private",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/private",
    "http://[::ffff:127.0.0.1]/private",
    "http://[fc00::1]/private",
    "http://[fe80::1]/private",
  ])("rejects non-public IP literal forms before fetching: %s", async (url) => {
    const fetcher = vi.fn();
    const result = await verifyBersaSourceCandidate(candidate(url), { fetcher: fetcher as typeof fetch });
    expect(result.verificationStatus).toBe("blocked");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails closed when no controlled outbound fetcher is provided", async () => {
    const result = await verifyBersaSourceCandidate(candidate());
    expect(result.verificationStatus).toBe("blocked");
    expect(result.trainingAuthorization).toBe("unknown");
    expect(result.trainingEligible).toBe(false);
  });

  it("does not mistake the Public Domain Mark for a legal public-domain licence", async () => {
    const html = '<html><head><link rel="license" href="https://creativecommons.org/publicdomain/mark/1.0/"></head><body><p>Document signalé sans garantie de statut juridique.</p></body></html>';
    const fetcher = vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } }));
    const result = await verifyBersaSourceCandidate(candidate(), { fetcher: fetcher as typeof fetch });
    expect(result.declaredRights).toBe("unknown");
    expect(result.rightsEvidence).toContain("Public Domain Mark");
    expect(result.trainingAuthorization).toBe("unknown");
    expect(result.trainingEligible).toBe(false);
  });

  it("does not infer a licence when none is declared", async () => {
    const fetcher = vi.fn(async () => new Response("<html><title>Page</title><p>Texte public.</p></html>", {
      status: 200, headers: { "content-type": "text/html" },
    }));
    const result = await verifyBersaSourceCandidate(candidate(), { fetcher: fetcher as typeof fetch });
    expect(result.declaredRights).toBe("unknown");
    expect(result.trainingAuthorization).toBe("unknown");
    expect(result.warnings.some((warning) => warning.includes("licence"))).toBe(true);
  });

  it("revalidates redirects and refuses a redirect to a private host", async () => {
    const fetcher = vi.fn(async () => new Response(null, {
      status: 302, headers: { location: "http://localhost/admin" },
    }));
    const result = await verifyBersaSourceCandidate(candidate(), { fetcher: fetcher as typeof fetch });
    expect(result.verificationStatus).toBe("blocked");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized configured limits", async () => {
    await expect(verifyBersaSourceCandidate(candidate(), { maximumBytes: 10_000_000 }))
      .rejects.toThrow("Invalid BERSA candidate verification limits");
  });
});
