/**
 * Lecture dynamique des liaisons Cloudflare Worker au moment de chaque requête.
 * process.env sert de repli pour les environnements de développement ou Lovable.
 */
export type RuntimeEnvironment = Record<string, unknown>;

const DEFAULT_SUPABASE_URL = "https://uwuexshpknfehwagrmrc.supabase.co";
const DEFAULT_SUPABASE_KEY = "sb_publishable_yaMAclT4nIC-YzkHfzESrg_og3UwrVd";

export async function readRuntimeEnvironment(): Promise<RuntimeEnvironment> {
  const values: RuntimeEnvironment = {};

  if (typeof process !== "undefined" && process.env) {
    Object.assign(values, process.env);
  }

  try {
    const cloudflare = await import("cloudflare:workers");
    if (cloudflare.env && typeof cloudflare.env === "object") {
      Object.assign(values, cloudflare.env);
    }
  } catch {
    // Hors de Cloudflare (tests locaux Node / Vitest), process.env est conservé
  }

  // Garantir que l'application a toujours des clés publiques valides
  values["SUPABASE_URL"] =
    values["SUPABASE_URL"] ??
    values["VITE_SUPABASE_URL"] ??
    DEFAULT_SUPABASE_URL;

  values["SUPABASE_PUBLISHABLE_KEY"] =
    values["SUPABASE_PUBLISHABLE_KEY"] ??
    values["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
    DEFAULT_SUPABASE_KEY;

  values["VITE_SUPABASE_URL"] = values["SUPABASE_URL"];
  values["VITE_SUPABASE_PUBLISHABLE_KEY"] = values["SUPABASE_PUBLISHABLE_KEY"];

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
