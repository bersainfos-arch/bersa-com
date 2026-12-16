import {
  BersaAIError,
  type BersaGenerationRequest,
  type BersaProvider,
  type BersaProviderConfig,
} from "./types";

function parseStreamLine(line: string): string | undefined | null {
  const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
  if (!normalized.startsWith("data:")) return undefined;
  const data = normalized.slice(5).trim();
  if (!data) return undefined;
  if (data === "[DONE]") return null;
  let event: {
    choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
  };
  try {
    event = JSON.parse(data) as typeof event;
  } catch {
    return undefined;
  }
  const choice = event.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new BersaAIError(
      "La génération a atteint sa limite de sortie. La section doit être poursuivie avant validation.",
      502,
    );
  }
  const chunk = choice?.delta?.content;
  return typeof chunk === "string" && chunk ? chunk : undefined;
}

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BersaAIError("BERSA AI server URL is invalid.", 500);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new BersaAIError("BERSA AI server URL must use HTTP or HTTPS.", 500);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new BersaAIError("BERSA AI server URL must not contain credentials, query parameters, or fragments.", 500);
  }
  const isLoopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
  if (parsed.protocol === "http:" && !isLoopback) {
    throw new BersaAIError("Remote BERSA AI server URLs must use HTTPS.", 500);
  }
  return trimmed;
}

/**
 * Server-side adapter for an OpenAI-compatible self-hosted inference server.
 * No commercial API key is used. Optional internalToken is for private
 * infrastructure authentication only and must never reach browser code.
 */
export function createLocalBersaProvider(config: BersaProviderConfig): BersaProvider {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const parsedBaseUrl = new URL(baseUrl);
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsedBaseUrl.hostname);
  if (!isLoopback && !config.internalToken?.trim()) {
    throw new BersaAIError("A private internal token is required for remote BERSA AI servers.", 503);
  }
  if (!config.model.trim()) {
    throw new BersaAIError("BERSA_AI_MODEL is not configured.", 503);
  }

  const timeoutMs = Math.max(1_000, config.requestTimeoutMs ?? 120_000);

  function headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(config.internalToken
        ? { Authorization: `Bearer ${config.internalToken}` }
        : {}),
    };
  }

  function payload(request: BersaGenerationRequest, stream: boolean) {
    return {
      model: config.model,
      messages: request.messages.map(({ role, content }) => ({ role, content })),
      temperature: request.temperature ?? 0.4,
      max_tokens: request.maxTokens ?? 4096,
      stream,
    };
  }

  async function withTimeout<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const abort = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener("abort", abort, { once: true });
    try {
      return await operation(controller.signal);
    } catch (error) {
      if (externalSignal?.aborted) throw error;
      if (controller.signal.aborted) {
        throw new BersaAIError("BERSA AI inference request timed out.", 504);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abort);
    }
  }

  return {
    kind: "self-hosted",

    async generate(request) {
      return withTimeout(async (signal) => {
        const response = await fetch(`${baseUrl}/v1/chat/completions`, {
          method: "POST",
          headers: headers(),
          body: JSON.stringify(payload(request, false)),
          signal,
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new BersaAIError(
            `BERSA AI inference server returned HTTP ${response.status}.`,
            response.status,
          );
        }
        const data = await response.json() as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== "string" || !content.trim()) {
          throw new BersaAIError("BERSA AI inference server returned an empty response.", 502);
        }
        return content;
      }, request.signal);
    },

    async *stream(request) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      const abort = () => controller.abort();
      if (request.signal?.aborted) controller.abort();
      else request.signal?.addEventListener("abort", abort, { once: true });

      try {
        const response = await fetch(`${baseUrl}/v1/chat/completions`, {
          method: "POST",
          headers: headers(),
          body: JSON.stringify(payload(request, true)),
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => undefined);
          throw new BersaAIError(
            `BERSA AI inference server returned HTTP ${response.status}.`,
            response.status,
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let receivedDone = false;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const chunk = parseStreamLine(line);
              if (chunk === null) receivedDone = true;
              else if (chunk) yield chunk;
            }
          }
          buffer += decoder.decode();
          if (buffer) {
            const chunk = parseStreamLine(buffer);
            if (chunk === null) receivedDone = true;
            else if (chunk) yield chunk;
          }
          if (!receivedDone) {
            throw new BersaAIError("Le flux du moteur BERSA s’est interrompu avant le marqueur de fin.", 502);
          }
        } finally {
          try { await reader.cancel(); } catch { /* Le flux peut déjà être fermé ou annulé. */ }
          try { reader.releaseLock(); } catch { /* Verrou déjà libéré. */ }
        }
      } catch (error) {
        if (request.signal?.aborted) throw error;
        if (controller.signal.aborted) {
          throw new BersaAIError("BERSA AI streaming request timed out.", 504);
        }
        throw error;
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener("abort", abort);
      }
    },

    async health() {
      try {
        const response = await fetch(`${baseUrl}/v1/models`, {
          method: "GET",
          headers: headers(),
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) return false;
        const data = await response.json() as {
          data?: Array<{ id?: unknown }>;
        };
        return Array.isArray(data.data) && data.data.some(
          (entry) => typeof entry.id === "string" && entry.id === config.model,
        );
      } catch {
        return false;
      }
    },
  };
}
