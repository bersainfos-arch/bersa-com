import { describe, expect, it, vi } from "vitest";
import { retrieveBersaDocument, type BersaTrustedEgress } from "./controlled-document-retrieval";

function stream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
}
function transport(body: string, overrides: Partial<Awaited<ReturnType<BersaTrustedEgress["request"]>>> = {}): BersaTrustedEgress {
  return { async request() {
    return { status: 200, finalUrl: "https://papers.example.org/article", contentType: "text/html; charset=utf-8", body: stream(body), ...overrides };
  } };
}

describe("BERSA controlled document retrieval", () => {
  it("retrieves bounded content only through the injected trusted transport", async () => {
    const request = vi.fn(transport("Texte scientifique").request);
    const result = await retrieveBersaDocument("https://papers.example.org/article", { request }, {
      allowedHosts: ["papers.example.org"],
    });
    expect(result.byteLength).toBeGreaterThan(0);
    expect(result.trainingEligible).toBe(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it("rejects hosts outside the exact allowlist before network access", async () => {
    const request = vi.fn();
    await expect(retrieveBersaDocument("https://evil.example.org/a", { request }, {
      allowedHosts: ["papers.example.org"],
    })).rejects.toThrow("allowlist");
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects a redirect destination outside the allowlist", async () => {
    await expect(retrieveBersaDocument("https://papers.example.org/a",
      transport("body", { finalUrl: "https://127.0.0.1/private" }), {
        allowedHosts: ["papers.example.org"],
      })).rejects.toThrow("allowlist");
  });

  it("rejects oversized responses and unsupported media types", async () => {
    await expect(retrieveBersaDocument("https://papers.example.org/a", transport("x".repeat(1500)), {
      allowedHosts: ["papers.example.org"], maximumBytes: 1024,
    })).rejects.toThrow("download limit");
    await expect(retrieveBersaDocument("https://papers.example.org/a",
      transport("binary", { contentType: "application/octet-stream" }), {
        allowedHosts: ["papers.example.org"],
      })).rejects.toThrow("media type");
  });

  it("requires a valid PDF signature", async () => {
    await expect(retrieveBersaDocument("https://papers.example.org/a",
      transport("not a pdf", { contentType: "application/pdf" }), {
        allowedHosts: ["papers.example.org"],
      })).rejects.toThrow("PDF signature");
  });

  it("normalizes a trailing DNS dot in both the requested host and allowlist", async () => {
    const request = vi.fn(transport("Texte scientifique").request);
    await expect(retrieveBersaDocument("https://papers.example.org./article", { request }, {
      allowedHosts: ["papers.example.org"],
    })).resolves.toMatchObject({ trainingEligible: false });
    await expect(retrieveBersaDocument("https://papers.example.org/article", { request }, {
      allowedHosts: ["papers.example.org."],
    })).resolves.toMatchObject({ trainingEligible: false });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("requires HTTPS", async () => {
    await expect(retrieveBersaDocument("http://papers.example.org/a", transport("body"), {
      allowedHosts: ["papers.example.org"],
    })).rejects.toThrow("HTTPS");
  });
});
