/**
 * Read Cloudflare Worker bindings directly at request time.
 * process.env is retained as a compatibility fallback for local/Lovable runtimes.
 */
export type RuntimeEnvironment = Record<string, unknown>;

export async function readRuntimeEnvironment(): Promise<RuntimeEnvironment> {
  const values: RuntimeEnvironment = {};

  try {
    const cloudflare = await import("cloudflare:workers");
    if (cloudflare.env && typeof cloudflare.env === "object") {
      Object.assign(values, cloudflare.env);
    }
  } catch {
    // Outside Cloudflare (tests/local Node), use process.env below.
  }

  if (typeof process !== "undefined" && process.env) {
    Object.assign(values, process.env);
  }

  return values;
}

export function firstRuntimeString(
  environment: RuntimeEnvironment,
  names: string[],
): string | undefined {
  return names
    .map((name) => environment[name])
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)
    ?.trim();
}
