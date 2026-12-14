/**
 * Lecture dynamique des liaisons Cloudflare Worker au moment de chaque requête.
 * Les variables VITE_* sont prioritaires afin que le serveur valide les sessions
 * avec la même configuration Supabase que celle utilisée par le navigateur.
 */
export type RuntimeEnvironment = Record<string, unknown>;

export async function readRuntimeEnvironment(): Promise<RuntimeEnvironment> {
  const values: RuntimeEnvironment = {};

  if (typeof process !== "undefined" && process.env) {
    Object.assign(values, process.env);
  }

  try {
    const cloudflare = await import("cloudflare:workers");
    if (cloudflare.env && typeof cloudflare.env === "object") {
      Object.assign(values, cloudflare.env);

      // Cloudflare binding objects can expose bindings through runtime getters.
      // Read Workers AI explicitly instead of relying only on Object.assign,
      // which may omit non-enumerable/proxied properties in some runtimes.
      const aiBinding = (cloudflare.env as Record<string, unknown>)["AI"];
      if (aiBinding) values["AI"] = aiBinding;
    }
  } catch {
    // Hors de Cloudflare (tests locaux Node / Vitest), process.env est conservé
  }

  const supabaseUrl =
    firstRuntimeString(values, ["VITE_SUPABASE_URL", "SUPABASE_URL"]);
  const supabaseKey =
    firstRuntimeString(values, [
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_ANON_KEY",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_ANON_KEY",
    ]);

  if (supabaseUrl) {
    values["SUPABASE_URL"] = supabaseUrl;
    values["VITE_SUPABASE_URL"] = supabaseUrl;
  }
  if (supabaseKey) {
    values["SUPABASE_PUBLISHABLE_KEY"] = supabaseKey;
    values["VITE_SUPABASE_PUBLISHABLE_KEY"] = supabaseKey;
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
