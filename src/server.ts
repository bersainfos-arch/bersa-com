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


async function handleBersaAIChat(request: Request, env: Record<string, unknown>): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "Méthode non autorisée." }, { status: 405, headers: { Allow: "POST" } });
  }
  const ai = env["AI"] as { run?: (model: string, input: Record<string, unknown>) => Promise<ReadableStream<Uint8Array> | unknown> } | undefined;
  if (!ai || typeof ai.run !== "function") {
    return Response.json({ error: "Le moteur IA hébergé n'est pas encore activé sur ce Worker. Ajoutez la liaison Workers AI puis republiez." }, { status: 503 });
  }
  let payload: { messages?: Array<{ role?: string; content?: string }> };
  try {
    payload = await request.json() as typeof payload;
  } catch {
    return Response.json({ error: "La demande reçue est invalide." }, { status: 400 });
  }
  if (!Array.isArray(payload.messages) || payload.messages.length < 1 || payload.messages.length > 12) {
    return Response.json({ error: "La conversation doit contenir entre 1 et 12 messages." }, { status: 400 });
  }
  const messages = payload.messages.map((message) => ({
    role: message.role,
    content: typeof message.content === "string" ? message.content.slice(0, 16000) : "",
  }));
  if (messages.some((message) => !["user", "assistant", "system"].includes(message.role ?? "") || !message.content.trim())) {
    return Response.json({ error: "Un message de la conversation est vide ou invalide." }, { status: 400 });
  }
  try {
    const result = await ai.run("@cf/meta/llama-3.1-8b-instruct", {
      messages: [
        {
          role: "system",
          content: "Tu es BERSA AI, un assistant généraliste francophone, rigoureux, pédagogique et utile. Réponds dans la langue de l'utilisateur. N'invente jamais de références, citations, décisions, statistiques ou liens. Signale les limites et distingue les faits des hypothèses.",
        },
        ...messages,
      ],
      temperature: 0.5,
      max_tokens: 2048,
      stream: true,
    });
    if (!(result instanceof ReadableStream)) {
      return Response.json({ error: "Le service IA n'a pas retourné de flux de réponse." }, { status: 502 });
    }
    return new Response(result, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("BERSA AI hosted inference failed", error);
    return Response.json({ error: "Le moteur IA hébergé est momentanément indisponible. Réessayez dans quelques instants." }, { status: 503 });
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const bindings = (env && typeof env === "object" ? env : {}) as Record<string, unknown>;
    const pathname = new URL(request.url).pathname;
    if (pathname === "/api/bersa-ai/chat") return handleBersaAIChat(request, bindings);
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
