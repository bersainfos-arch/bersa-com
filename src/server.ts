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
    const bindings = (env && typeof env === "object" ? env : {}) as Record<string, unknown>;

    // Keep the same Supabase URL and publishable key as the browser build.
    // Never silently fall back to credentials from an old Supabase project.
    const supabaseUrl =
      bindings["VITE_SUPABASE_URL"] ??
      bindings["SUPABASE_URL"] ??
      process.env["VITE_SUPABASE_URL"] ??
      process.env["SUPABASE_URL"];

    const supabaseKey =
      bindings["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
      bindings["VITE_SUPABASE_ANON_KEY"] ??
      bindings["SUPABASE_PUBLISHABLE_KEY"] ??
      bindings["SUPABASE_ANON_KEY"] ??
      process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
      process.env["VITE_SUPABASE_ANON_KEY"] ??
      process.env["SUPABASE_PUBLISHABLE_KEY"] ??
      process.env["SUPABASE_ANON_KEY"];

    const geminiApiKey =
      (bindings["GEMINI_API_KEY"] as string) ??
      process.env["GEMINI_API_KEY"];

    const normalizedBindings: Record<string, unknown> = {
      ...bindings,
      ...(supabaseUrl ? {
        ["SUPABASE_URL"]: supabaseUrl,
        VITE_SUPABASE_URL: supabaseUrl,
      } : {}),
      ...(supabaseKey ? {
        ["SUPABASE_PUBLISHABLE_KEY"]: supabaseKey,
        VITE_SUPABASE_PUBLISHABLE_KEY: supabaseKey,
      } : {}),
      ...(geminiApiKey ? { GEMINI_API_KEY: geminiApiKey } : {}),
    };

    try {
      Object.assign(process.env, normalizedBindings);
    } catch {
      for (const [k, v] of Object.entries(normalizedBindings)) {
        if (v === undefined || v === null) continue;
        try {
          (process.env as Record<string, unknown>)[k] = v;
        } catch {}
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
