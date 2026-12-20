/**
 * Authenticated provider for the first-party Supabase BERSA-MICRO Edge runtime.
 * The Worker forwards the already-verified user's Supabase JWT; no service-role
 * or model-storage secret is exposed to the browser.
 */
import {
  BersaAIError,
  type BersaGenerationRequest,
  type BersaProvider,
} from "./types";

export interface BersaSupabaseEdgeProviderOptions {
  readonly supabaseUrl: string;
  readonly publishableKey: string;
  /** Full Authorization header from the authenticated incoming Worker request. */
  readonly authorizationHeader?: string;
  readonly requestTimeoutMs?: number;
  readonly healthTimeoutMs?: number;
}

const edgeHealthCache = new Map<string, { readonly value: boolean; readonly expiresAt: number }>();

type EdgeChatEvent = {
  readonly error?: string;
  readonly choices?: readonly { readonly delta?: { readonly content?: unknown } }[];
};

export function createBersaSupabaseEdgeProvider(
  options: BersaSupabaseEdgeProviderOptions,
): BersaProvider {
  const supabaseUrl = options.supabaseUrl.trim().replace(/\/+$/g, "");
  const publishableKey = options.publishableKey.trim();
  const authorizationHeader = options.authorizationHeader?.trim() ?? "";
  const endpoint = new URL("/functions/v1/bersa-micro-inference", supabaseUrl).toString();
  const requestTimeoutMs = options.requestTimeoutMs ?? 120_000;

  if (!/^https:\/\//i.test(supabaseUrl) || !publishableKey) {
    throw new Error("BERSA Supabase Edge provider requires HTTPS and a publishable key.");
  }

  function createRequestSignal(signal?: AbortSignal, timeoutMs = requestTimeoutMs): {
    readonly signal: AbortSignal;
    dispose(): void;
  } {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("BERSA Edge inference timed out.")), timeoutMs);
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    return {
      signal: controller.signal,
      dispose() {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
      },
    };
  }

  async function responseError(response: Response): Promise<BersaAIError> {
    const raw = await response.text().catch(() => "");
    let message = "Le moteur BERSA-MICRO Edge est momentanément indisponible.";
    try {
      const payload = JSON.parse(raw) as { error?: unknown };
      if (typeof payload.error === "string" && payload.error.trim()) message = payload.error.slice(0, 240);
    } catch {
      // Do not expose arbitrary upstream HTML or proxy diagnostics.
    }
    return new BersaAIError(message, response.status || 502);
  }

  return {
    kind: "self-hosted",
    async generate(request) {
      let result = "";
      for await (const chunk of this.stream(request)) result += chunk;
      return result;
    },
    async *stream(request: BersaGenerationRequest) {
      if (!/^Bearer\s+\S+/i.test(authorizationHeader)) {
        throw new BersaAIError("Une session Supabase authentifiée est nécessaire pour le chat BERSA.", 401);
      }
      const requestSignal = createRequestSignal(request.signal);
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            authorization: authorizationHeader,
            apikey: publishableKey,
            "content-type": "application/json",
            accept: "text/event-stream",
          },
          body: JSON.stringify({
            messages: request.messages,
            maxTokens: request.maxTokens ?? 128,
            temperature: request.temperature ?? 0.4,
          }),
          signal: requestSignal.signal,
          cache: "no-store",
        });
        if (!response.ok) throw await responseError(response);
        if (!response.body) throw new BersaAIError("Le flux BERSA-MICRO Edge est vide.", 502);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finished = false;
        try {
          while (!finished) {
            const item = await reader.read();
            buffer += decoder.decode(item.value ?? new Uint8Array(), { stream: !item.done });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const data = line.slice(5).trim();
              if (!data) continue;
              if (data === "[DONE]") {
                finished = true;
                break;
              }
              let event: EdgeChatEvent;
              try {
                event = JSON.parse(data) as EdgeChatEvent;
              } catch {
                throw new BersaAIError("Le flux BERSA-MICRO Edge a renvoyé un événement invalide.", 502);
              }
              if (event.error) {
                throw new BersaAIError(
                  typeof event.error === "string" ? event.error.slice(0, 240) : "Erreur de génération BERSA-MICRO.",
                  502,
                );
              }
              const content = event.choices?.[0]?.delta?.content;
              if (typeof content === "string" && content) yield content;
            }
            if (item.done) break;
          }
          if (buffer.startsWith("data:")) {
            const data = buffer.slice(5).trim();
            if (data && data !== "[DONE]") {
              const event = JSON.parse(data) as EdgeChatEvent;
              if (event.error) throw new BersaAIError(String(event.error).slice(0, 240), 502);
              const content = event.choices?.[0]?.delta?.content;
              if (typeof content === "string" && content) yield content;
            }
          }
        } finally {
          reader.releaseLock();
        }
      } catch (error) {
        if (error instanceof BersaAIError) throw error;
        if (request.signal?.aborted) throw new BersaAIError("La génération BERSA a été annulée.", 499);
        throw new BersaAIError("Connexion au moteur BERSA-MICRO Edge impossible.", 503);
      } finally {
        requestSignal.dispose();
      }
    },
    async health() {
      const cached = edgeHealthCache.get(supabaseUrl);
      if (cached && cached.expiresAt > Date.now()) return cached.value;
      const requestSignal = createRequestSignal(undefined, Math.min(
        requestTimeoutMs,
        options.healthTimeoutMs ?? 5_000,
      ));
      let available = false;
      try {
        const response = await fetch(endpoint, {
          method: "GET",
          headers: {
            apikey: publishableKey,
            accept: "application/json",
          },
          signal: requestSignal.signal,
          cache: "no-store",
        });
        if (response.ok) {
          const payload = await response.json() as { status?: unknown; modelName?: unknown };
          available = payload.status === "active-model-present" && payload.modelName === "BERSA-MICRO";
        }
      } catch {
        available = false;
      } finally {
        requestSignal.dispose();
        edgeHealthCache.set(supabaseUrl, { value: available, expiresAt: Date.now() + 3_000 });
      }
      return available;
    },
  };
}
