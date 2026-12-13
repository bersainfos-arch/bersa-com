import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// Les clés publiques Lovable Cloud par défaut garantissent que le SSR ne plante jamais
const DEFAULT_SUPABASE_URL = "https://uwuexshpknfehwagrmrc.supabase.co";
const DEFAULT_SUPABASE_KEY = "sb_publishable_yaMAclT4nIC-YzkHfzESrg_og3UwrVd";

// h3 capture les erreurs internes et renvoie un 500 JSON avec {"unhandled":true,"message":"HTTPError"}.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Normalise et transmet les liaisons Cloudflare Workers vers process.env
    const bindings = (env && typeof env === "object" ? env : {}) as Record<string, unknown>;

    const supabaseUrl =
      (bindings["SUPABASE_URL"] as string) ??
      (bindings["VITE_SUPABASE_URL"] as string) ??
      process.env["SUPABASE_URL"] ??
      DEFAULT_SUPABASE_URL;

    const supabaseKey =
      (bindings["SUPABASE_PUBLISHABLE_KEY"] as string) ??
      (bindings["SUPABASE_ANON_KEY"] as string) ??
      (bindings["VITE_SUPABASE_PUBLISHABLE_KEY"] as string) ??
      (bindings["VITE_SUPABASE_ANON_KEY"] as string) ??
      process.env["SUPABASE_PUBLISHABLE_KEY"] ??
      DEFAULT_SUPABASE_KEY;

    const normalizedBindings: Record<string, unknown> = {
      ...bindings,
      ["SUPABASE_URL"]: supabaseUrl,
      ["SUPABASE_PUBLISHABLE_KEY"]: supabaseKey,
      VITE_SUPABASE_URL: supabaseUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: supabaseKey,
    };

    try {
      Object.assign(process.env, normalizedBindings);
    } catch {
      for (const [k, v] of Object.entries(normalizedBindings)) {
        if (v === undefined || v === null) continue;
        try {
          (process.env as Record<string, unknown>)[k] = v;
        } catch {
          // ignore les environnements en lecture seule
        }
      }
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
        
