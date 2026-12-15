/**
 * Cloudflare Service Binding adapter for a BERSA-owned inference runtime.
 *
 * The Worker calling this adapter is only the application gateway. The bound
 * service must be another BERSA-controlled compute deployment that loads and
 * executes BERSA-LM. A Service Binding is private Worker-to-Worker transport;
 * it is not an external AI provider and needs no public API credential.
 */
import {
  BersaAIError,
  type BersaGenerationRequest,
  type BersaProvider,
} from "./types";

export interface BersaServiceBinding {
  fetch(request: Request): Promise<Response>;
}

export interface BersaServiceBindingProviderOptions {
  readonly service: BersaServiceBinding;
  readonly requestTimeoutMs?: number;
}

function validateOptions(options: BersaServiceBindingProviderOptions): void {
  if (!options.service || typeof options.service.fetch !== "function") {
    throw new Error("A valid private BERSA Service Binding is required.");
  }
  const timeout = options.requestTimeoutMs ?? 120_000;
  if (!Number.isSafeInteger(timeout) || timeout < 1_000 || timeout > 300_000) {
    throw new Error("BERSA internal inference timeout must be between 1 and 300 seconds.");
  }
}

function createRequestBody(request: BersaGenerationRequest): string {
  if (!Array.isArray(request.messages) || request.messages.length < 1 || request.messages.length > 12) {
    throw new BersaAIError("La conversation doit contenir entre 1 et 12 messages.", 400);
  }
  for (const message of request.messages) {
    if (!["system", "user", "assistant"].includes(message.role)
      || typeof message.content !== "string" || !message.content.trim()
      || message.content.length > 16_000) {
      throw new BersaAIError("Un message de la conversation est invalide.", 400);
    }
  }
  const maxTokens = request.maxTokens ?? 512;
  const temperature = request.temperature ?? 0.4;
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 4096
    || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new BersaAIError("Les paramètres de génération BERSA sont invalides.", 400);
  }
  return JSON.stringify({
    messages: request.messages,
    maxTokens,
    temperature,
  });
}

async function* readSseText(response: Response): AsyncGenerator<string, void, unknown> {
  if (!response.body) throw new BersaAIError("Le moteur BERSA n'a retourné aucun flux.", 502);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedDone = false;
  const processLine = (line: string): string | undefined | null => {
    if (!line.startsWith("data:")) return undefined;
    const data = line.slice(5).trim();
    if (!data) return undefined;
    if (data === "[DONE]") return null;
    let payload: unknown;
    try { payload = JSON.parse(data); }
    catch { throw new BersaAIError("Le flux interne BERSA est mal formé.", 502); }
    if (!payload || typeof payload !== "object") {
      throw new BersaAIError("Le flux interne BERSA est mal formé.", 502);
    }
    const value = payload as {
      error?: unknown;
      choices?: Array<{ delta?: { content?: unknown } }>;
    };
    if (typeof value.error === "string") {
      throw new BersaAIError(value.error.slice(0, 500), 502);
    }
    const chunk = value.choices?.[0]?.delta?.content;
    if (chunk === undefined) return undefined;
    if (typeof chunk !== "string") throw new BersaAIError("Le fragment reçu du moteur BERSA est invalide.", 502);
    return chunk;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const chunk = processLine(line);
        if (chunk === null) receivedDone = true;
        else if (chunk) yield chunk;
      }
      if (done) break;
    }
    if (buffer) {
      const chunk = processLine(buffer);
      if (chunk === null) receivedDone = true;
      else if (chunk) yield chunk;
    }
    if (!receivedDone) {
      throw new BersaAIError("Le flux interne BERSA s’est interrompu avant le marqueur de fin.", 502);
    }
  } finally {
    try { await reader.cancel(); } catch { /* Le flux peut déjà être fermé ou annulé. */ }
    try { reader.releaseLock(); } catch { /* Verrou déjà libéré. */ }
  }
}

export function createBersaServiceBindingProvider(
  options: BersaServiceBindingProviderOptions,
): BersaProvider {
  validateOptions(options);
  const timeoutMs = options.requestTimeoutMs ?? 120_000;

  async function call(path: string, init: RequestInit = {}): Promise<{ response: Response; cleanup: () => void }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abort = (): void => controller.abort();
    const externalSignal = init.signal;
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener("abort", abort, { once: true });
    try {
      const headers = new Headers(init.headers);
      headers.set("content-type", "application/json");
      headers.set("x-bersa-internal-protocol", "1");
      const response = await options.service.fetch(new Request("https://bersa.internal" + path, {
        ...init,
        signal: controller.signal,
        headers,
      }));
      return {
        response,
        cleanup: () => {
          clearTimeout(timeout);
          externalSignal?.removeEventListener("abort", abort);
        },
      };
    } catch {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abort);
      if (controller.signal.aborted) {
        throw new BersaAIError("La demande au moteur BERSA a été annulée ou a dépassé son délai.", 504);
      }
      throw new BersaAIError("Le service interne de calcul BERSA est momentanément indisponible.", 503);
    }
  }

  async function* stream(request: BersaGenerationRequest): AsyncGenerator<string, void, unknown> {
      const body = createRequestBody(request);
      const upstream = await call("/internal/bersa-ai/chat", {
        method: "POST",
        body,
        ...(request.signal ? { signal: request.signal } : {}),
        headers: { accept: "text/event-stream" },
      });
      const response = upstream.response;
      if (!response.ok) {
        upstream.cleanup();
        try { await response.body?.cancel(); } catch { /* ignore upstream cleanup */ }
        throw new BersaAIError(
          response.status === 503
            ? "Le moteur natif BERSA n'est pas encore disponible."
            : "Le moteur interne BERSA a refusé la demande.",
          response.status >= 400 && response.status <= 599 ? response.status : 502,
        );
      }
      try {
        yield* readSseText(response);
      } finally {
        upstream.cleanup();
      }
  }

  return {
    kind: "self-hosted",
    async generate(request) {
      let text = "";
      for await (const chunk of stream(request)) text += chunk;
      if (!text.trim()) throw new BersaAIError("Le moteur BERSA n'a produit aucun texte.", 502);
      return text;
    },
    stream,
    async health() {
      try {
        const upstream = await call("/internal/bersa-ai/health", { method: "GET" });
        try {
          if (!upstream.response.ok) return false;
          const payload = await upstream.response.json() as { ready?: unknown; model?: unknown; versionId?: unknown };
          return payload.ready === true
            && typeof payload.model === "string" && payload.model.length > 0
            && typeof payload.versionId === "string"
            && /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,79}$/.test(payload.versionId);
        } finally {
          upstream.cleanup();
        }
      } catch {
        return false;
      }
    },
  };
}
