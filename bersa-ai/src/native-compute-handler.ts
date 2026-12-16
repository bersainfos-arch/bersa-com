/**
 * Private HTTP surface for the BERSA-owned native compute service.
 *
 * Mount this handler only behind a private Service Binding. It deliberately
 * has no public authentication bypass: the network boundary must remain private.
 */
import { createBersaNativeSseResponse } from "./native-chat-sse";
import type { BersaNativeEngineManager } from "./native-engine-manager";
import type { BersaMessage } from "./types";

export interface BersaNativeComputeHandlerOptions {
  readonly manager: BersaNativeEngineManager;
  /** Loads the active, validated model from BERSA-owned storage on first use. */
  readonly ensureReady: () => Promise<void>;
  readonly maximumRequestBytes?: number;
  readonly maximumMessages?: number;
  readonly maximumMessageCharacters?: number;
  readonly maximumTokens?: number;
  /** Enables the authenticated HTTPS OpenAI-compatible routes for a remote BERSA gateway. */
  readonly internalToken?: string;
  /** Stable model alias expected by the application-side HTTP provider. */
  readonly modelId?: string;
}

const DEFAULT_MAX_REQUEST_BYTES = 256_000;

async function readBody(request: Request, maximumBytes: number): Promise<string> {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error("REQUEST_TOO_LARGE");
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error("REQUEST_TOO_LARGE");
      }
      body += decoder.decode(item.value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

function validateMessages(value: unknown, maxMessages: number, maxCharacters: number): BersaMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > maxMessages) return null;
  const messages: BersaMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const message = item as { role?: unknown; content?: unknown };
    if (!["system", "user", "assistant"].includes(String(message.role))
      || typeof message.content !== "string"
      || !message.content.trim()
      || message.content.length > maxCharacters) return null;
    messages.push({ role: message.role as BersaMessage["role"], content: message.content });
  }
  return messages;
}

export function createBersaNativeComputeHandler(
  options: BersaNativeComputeHandlerOptions,
): (request: Request) => Promise<Response> {
  const maximumRequestBytes = options.maximumRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
  const maximumMessages = options.maximumMessages ?? 12;
  const maximumMessageCharacters = options.maximumMessageCharacters ?? 16_000;
  const maximumTokens = options.maximumTokens ?? 4096;
  const modelId = options.modelId?.trim() || "BERSA-LM";
  if (options.internalToken !== undefined && !options.internalToken.trim()) {
    throw new Error("Native compute internal token must not be empty.");
  }
  for (const [name, value] of Object.entries({
    maximumRequestBytes, maximumMessages, maximumMessageCharacters, maximumTokens,
  })) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error(name + " must be a positive safe integer.");
  }

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const internalRoute = url.pathname.startsWith("/internal/bersa-ai/");
    const remoteRoute = url.pathname === "/v1/models" || url.pathname === "/v1/chat/completions";
    if (options.internalToken) {
      if (request.headers.get("authorization") !== "Bearer " + options.internalToken) {
        return jsonError("Authentification du moteur BERSA refusée.", 403);
      }
      if (internalRoute && request.headers.get("x-bersa-internal-protocol") !== "1") {
        return jsonError("Version du protocole interne BERSA invalide.", 403);
      }
    } else if (internalRoute) {
      if (request.headers.get("x-bersa-internal-protocol") !== "1") {
        return jsonError("Accès interne BERSA uniquement.", 403);
      }
    } else if (remoteRoute) {
      return jsonError("L'authentification distante du moteur BERSA n'est pas configurée.", 503);
    }

    if (url.pathname === "/v1/models") {
      if (request.method !== "GET") return jsonError("Méthode non autorisée.", 405);
      try {
        await options.ensureReady();
        const loaded = options.manager.status();
        const validVersionId = typeof loaded.versionId === "string"
          && /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(loaded.versionId);
        const healthy = loaded.state === "ready" && validVersionId
          && await options.manager.provider().health();
        return Response.json({ data: healthy ? [{ id: modelId, object: "model" }] : [] }, {
          status: healthy ? 200 : 503,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        });
      } catch {
        return Response.json({ data: [] }, { status: 503, headers: { "cache-control": "no-store" } });
      }
    }

    if (url.pathname === "/internal/bersa-ai/health") {
      if (request.method !== "GET") return jsonError("Méthode non autorisée.", 405);
      try {
        await options.ensureReady();
        const loaded = options.manager.status();
        const validVersionId = typeof loaded.versionId === "string"
          && /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(loaded.versionId);
        const healthy = loaded.state === "ready" && validVersionId
          && await options.manager.provider().health();
        return Response.json({
          ready: healthy,
          model: healthy ? "BERSA-LM" : "",
          versionId: healthy ? loaded.versionId : null,
        }, {
          status: healthy ? 200 : 503,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        });
      } catch {
        return Response.json({ ready: false, model: "", versionId: null }, {
          status: 503,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        });
      }
    }

    const nativeChatRoute = url.pathname === "/internal/bersa-ai/chat";
    const remoteChatRoute = url.pathname === "/v1/chat/completions";
    if (!nativeChatRoute && !remoteChatRoute) return jsonError("Ressource interne introuvable.", 404);
    if (request.method !== "POST") return jsonError("Méthode non autorisée.", 405);
    if (!/^\s*application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      return jsonError("Le format de la demande doit être JSON.", 415);
    }

    let payload: { messages?: unknown; maxTokens?: unknown; temperature?: unknown; model?: unknown; stream?: unknown };
    try {
      const parsed: unknown = JSON.parse(await readBody(request, maximumRequestBytes));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonError("La demande reçue est invalide.", 400);
      }
      payload = parsed as typeof payload;
    } catch (error) {
      return error instanceof Error && error.message === "REQUEST_TOO_LARGE"
        ? jsonError("La conversation dépasse la taille autorisée.", 413)
        : jsonError("La demande reçue est invalide.", 400);
    }

    const messages = validateMessages(payload.messages, maximumMessages, maximumMessageCharacters);
    if (!messages) return jsonError("Un message de la conversation est invalide.", 400);
    if (remoteChatRoute && payload.model !== undefined && payload.model !== modelId) {
      return jsonError("Le modèle demandé n'est pas disponible sur ce serveur BERSA.", 404);
    }
    if (remoteChatRoute && payload.stream !== undefined && typeof payload.stream !== "boolean") {
      return jsonError("Le paramètre stream doit être booléen.", 400);
    }
    const maxTokens = payload.maxTokens ?? 512;
    const temperature = payload.temperature ?? 0.4;
    if (!Number.isSafeInteger(maxTokens) || Number(maxTokens) < 1 || Number(maxTokens) > maximumTokens
      || !Number.isFinite(temperature) || Number(temperature) < 0 || Number(temperature) > 2) {
      return jsonError("Les paramètres de génération sont invalides.", 400);
    }

    try {
      await options.ensureReady();
      const provider = options.manager.provider();
      if (remoteChatRoute && payload.stream === false) {
        const content = await provider.generate({
          messages,
          maxTokens: Number(maxTokens),
          temperature: Number(temperature),
          signal: request.signal,
        });
        return Response.json({
          choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
        }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
      }
      return createBersaNativeSseResponse(provider, {
        messages,
        maxTokens: Number(maxTokens),
        temperature: Number(temperature),
        signal: request.signal,
      });
    } catch {
      return jsonError("Le moteur natif BERSA est momentanément indisponible.", 503);
    }
  };
}
