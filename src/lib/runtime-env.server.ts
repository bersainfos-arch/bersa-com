import { env as cloudflareEnv } from "cloudflare:workers";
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

  // L'import statique de env est la voie native documentée par Cloudflare.
  // On conserve la lecture explicite d'AI car les bindings peuvent être exposés
  // par des getters/proxys non énumérables.
  if (cloudflareEnv && typeof cloudflareEnv === "object") {
    Object.assign(values, cloudflareEnv);
    const bindings = cloudflareEnv as Record<string, unknown>;
    const aiBinding = bindings["AI"];
    if (aiBinding) values["AI"] = aiBinding;

    // Les variables texte Cloudflare doivent être lues explicitement :
    // certains environnements Worker exposent les bindings via un proxy
    // dont les propriétés ne sont pas toutes énumérables par Object.assign.
    const operatorIds = bindings["BERSA_TRAINING_OPERATOR_USER_IDS"];
    if (typeof operatorIds === "string") {
      values["BERSA_TRAINING_OPERATOR_USER_IDS"] = operatorIds;
    }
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
