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

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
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
    // Transmet les secrets Cloudflare Workers vers process.env pour l'IA et Supabase
    if (env && typeof env === "object") {
      // Cloudflare exposes Worker bindings through the fetch env argument.
      // Normalize the legacy Supabase anon-key name used by existing deployments.
      const bindings = env as Record<string, unknown>;
      const normalizedBindings = {
        ...bindings,
        // Cloudflare/Lovable deployments may expose the same Supabase settings
        // under VITE_* names. Normalize every supported name for server routes.
        SUPABASE_URL:
          bindings["SUPABASE_URL"] ?? bindings["VITE_SUPABASE_URL"],
        SUPABASE_PUBLISHABLE_KEY:
          bindings["SUPABASE_PUBLISHABLE_KEY"] ??
          bindings["SUPABASE_ANON_KEY"] ??
          bindings["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
          bindings["VITE_SUPABASE_ANON_KEY"],
      };
      try {
        Object.assign(process.env, normalizedBindings);
      } catch {
        for (const [k, v] of Object.entries(normalizedBindings)) {
          if (v === undefined || v === null) continue;
          try {
            (process.env as Record<string, unknown>)[k] = v;
          } catch { /* ignorer */ }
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
