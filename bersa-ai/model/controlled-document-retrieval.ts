/**
 * Controlled document retrieval for BERSA-LM.
 *
 * Network access is delegated to an injected egress transport that MUST enforce
 * DNS/IP policy at connection time (including every redirect). This module
 * deliberately does not use global fetch: hostname string checks alone cannot
 * prevent DNS rebinding or private-address resolution.
 */
export type BersaRetrievedMediaType = "text/html" | "application/xhtml+xml"
  | "application/xml" | "text/xml" | "application/pdf" | "text/plain"
  | "text/csv" | "text/markdown" | "text/tab-separated-values"
  | "application/json" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export interface BersaEgressResponse {
  readonly status: number;
  readonly finalUrl: string;
  readonly contentType: string;
  readonly body: ReadableStream<Uint8Array> | null;
}

export interface BersaTrustedEgress {
  /** Implement with a DNS/IP-aware egress proxy; do not auto-follow redirects. */
  request(url: URL, options: { signal: AbortSignal; maximumRedirects: number }): Promise<BersaEgressResponse>;
}

export interface BersaControlledFetchOptions {
  readonly allowedHosts: readonly string[];
  readonly maximumBytes?: number;
  readonly timeoutMs?: number;
  readonly maximumRedirects?: number;
  readonly signal?: AbortSignal;
}

export interface BersaRetrievedDocument {
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly mediaType: BersaRetrievedMediaType;
  /** Original Content-Type header, including charset parameters. */
  readonly sourceContentType: string;
  readonly bytes: Uint8Array;
  readonly byteLength: number;
  readonly retrievedAt: string;
  readonly trainingEligible: false;
}

const MEDIA_TYPES = new Set<BersaRetrievedMediaType>([
  "text/html", "application/xhtml+xml", "application/xml", "text/xml",
  "application/pdf", "text/plain", "text/csv", "text/markdown",
  "text/tab-separated-values", "application/json",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

function checkedUrl(raw: string, allowedHosts: readonly string[]): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("BERSA retrieval requires a public HTTPS URL on the standard port.");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!allowedHosts.some((entry) => entry.toLowerCase().replace(/\.$/, "") === host)) {
    throw new Error("Source host is not on the BERSA retrieval allowlist.");
  }
  return url;
}

/** Fetch a bounded document through a trusted, DNS-aware network boundary. */
export async function retrieveBersaDocument(
  rawUrl: string,
  transport: BersaTrustedEgress,
  options: BersaControlledFetchOptions,
): Promise<BersaRetrievedDocument> {
  const maximumBytes = options.maximumBytes ?? 20_000_000;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maximumRedirects = options.maximumRedirects ?? 2;
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1024 || maximumBytes > 50_000_000
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000
    || !Number.isSafeInteger(maximumRedirects) || maximumRedirects < 0 || maximumRedirects > 5
    || options.allowedHosts.length === 0) {
    throw new Error("Invalid BERSA controlled-retrieval limits or empty host allowlist.");
  }
  const requested = checkedUrl(rawUrl, options.allowedHosts);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  try {
    const response = await transport.request(requested, { signal, maximumRedirects });
    const finalUrl = checkedUrl(response.finalUrl, options.allowedHosts);
    if (response.status < 200 || response.status >= 300) {
      throw new Error("BERSA source returned a non-success HTTP status.");
    }
    const mediaType = (response.contentType.split(";")[0] ?? "").trim().toLowerCase() as BersaRetrievedMediaType;
    if (!MEDIA_TYPES.has(mediaType)) throw new Error("Unsupported BERSA document media type.");
    if (!response.body) throw new Error("BERSA source returned an empty response body.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > maximumBytes) {
          await reader.cancel();
          throw new Error("BERSA document exceeds the configured download limit.");
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (mediaType === "application/pdf"
      && new TextDecoder("ascii").decode(bytes.subarray(0, 5)) !== "%PDF-") {
      throw new Error("BERSA PDF signature is invalid.");
    }
    return {
      requestedUrl: requested.toString(), finalUrl: finalUrl.toString(), mediaType,
      sourceContentType: response.contentType,
      bytes, byteLength: bytes.byteLength, retrievedAt: new Date().toISOString(),
      trainingEligible: false,
    };
  } finally {
    clearTimeout(timer);
  }
}
