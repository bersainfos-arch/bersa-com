/**
 * Read-only GitHub artifact adapter for browser-side BERSA-LM inference.
 *
 * The public repository is the source of truth. This adapter never writes
 * through an unauthenticated browser request and never accepts GitHub tokens.
 * Artifact integrity is verified by the existing manifest/SHA-256 loader.
 */
import type { BersaArtifactStore } from "../model/artifact-store";

export interface BersaGitHubArtifactStoreOptions {
  readonly owner: string;
  readonly repository: string;
  readonly ref: string;
  readonly maximumObjectBytes?: number;
}

function safeSegment(value: string, label: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(value) || value === "." || value === "..") {
    throw new Error(`Invalid GitHub artifact ${label}.`);
  }
  return value;
}

function safeArtifactKey(value: string): string {
  if (!value.trim() || value.includes("\\") || value.includes("\0") || value.startsWith("/")) {
    throw new Error("Invalid GitHub artifact key.");
  }
  const segments = value.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".."
    || !/^[A-Za-z0-9._-]+$/.test(segment))) {
    throw new Error("Invalid GitHub artifact key.");
  }
  return segments.map(encodeURIComponent).join("/");
}

async function readBounded(response: Response, maximumBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maximumBytes) {
    throw new Error("GitHub artifact exceeds the configured object-size limit.");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel("GitHub artifact size limit exceeded.");
        throw new Error("GitHub artifact exceeds the configured object-size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

/**
 * Reads public repository files through raw.githubusercontent.com.
 * Writes deliberately fail: private GitHub writes require an explicit,
 * server-side authorization flow and must never expose a token in the browser.
 */
export function createBersaGitHubArtifactStore(
  options: BersaGitHubArtifactStoreOptions,
): BersaArtifactStore {
  const owner = safeSegment(options.owner, "owner");
  const repository = safeSegment(options.repository, "repository");
  const ref = safeSegment(options.ref, "ref");
  const maximumObjectBytes = options.maximumObjectBytes ?? 32 * 1024 * 1024;
  if (!Number.isSafeInteger(maximumObjectBytes) || maximumObjectBytes <= 0
    || maximumObjectBytes > 64 * 1024 * 1024) {
    throw new Error("GitHub artifact object-size limit must be between 1 byte and 64 MiB.");
  }

  return {
    async get(key) {
      const safeKey = safeArtifactKey(key);
      const url = `https://raw.githubusercontent.com/${owner}/${repository}/${ref}/${safeKey}`;
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/octet-stream" },
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`GitHub artifact read failed with HTTP ${response.status}.`);
      return readBounded(response, maximumObjectBytes);
    },
    async put() {
      throw new Error("GitHub browser artifact storage is read-only. Use an explicitly authorized server-side or GitHub Actions write flow.");
    },
  };
}
