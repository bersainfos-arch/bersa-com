export type BersaWorkerIdentity = { userId: string };

export type BersaWorkerAuthResult =
  | { authenticated: true; identity: BersaWorkerIdentity }
  | { authenticated: false; reason: "missing-token" | "invalid-token" | "unavailable" };

export type BersaWorkerAuthEnvironment = {
  SUPABASE_URL?: unknown;
  VITE_SUPABASE_URL?: unknown;
  SUPABASE_PUBLISHABLE_KEY?: unknown;
  SUPABASE_ANON_KEY?: unknown;
  VITE_SUPABASE_PUBLISHABLE_KEY?: unknown;
  VITE_SUPABASE_ANON_KEY?: unknown;
};

function firstString(values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

/**
 * Vérifie un access token utilisateur auprès de Supabase Auth.
 * L'identité n'est jamais déduite du contenu JWT non vérifié par le Worker.
 * La clé publishable/anon est une clé publique existante, pas un secret de service.
 */
export async function authenticateBersaWorkerRequest(
  request: Request,
  environment: BersaWorkerAuthEnvironment,
  fetcher: typeof fetch = fetch,
): Promise<BersaWorkerAuthResult> {
  const authorization = request.headers.get("authorization") ?? "";
  const match = authorization.match(/^Bearer ([^\s]+)$/i);
  if (!match) return { authenticated: false, reason: "missing-token" };

  const supabaseUrl = firstString([environment.SUPABASE_URL, environment.VITE_SUPABASE_URL]);
  const publishableKey = firstString([
    environment.SUPABASE_PUBLISHABLE_KEY,
    environment.SUPABASE_ANON_KEY,
    environment.VITE_SUPABASE_PUBLISHABLE_KEY,
    environment.VITE_SUPABASE_ANON_KEY,
  ]);
  if (!supabaseUrl || !publishableKey) return { authenticated: false, reason: "unavailable" };

  let endpoint: URL;
  try {
    endpoint = new URL("/auth/v1/user", supabaseUrl);
    if (endpoint.protocol !== "https:" && endpoint.hostname !== "localhost") {
      return { authenticated: false, reason: "unavailable" };
    }
  } catch {
    return { authenticated: false, reason: "unavailable" };
  }

  try {
    const response = await fetcher(endpoint, {
      method: "GET",
      headers: {
        apikey: publishableKey,
        authorization: `Bearer ${match[1]}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401 || response.status === 403) {
      return { authenticated: false, reason: "invalid-token" };
    }
    if (!response.ok) return { authenticated: false, reason: "unavailable" };
    const payload = await response.json() as { id?: unknown };
    if (typeof payload.id !== "string" || !payload.id.trim()) {
      return { authenticated: false, reason: "invalid-token" };
    }
    return { authenticated: true, identity: { userId: payload.id } };
  } catch {
    return { authenticated: false, reason: "unavailable" };
  }
}
