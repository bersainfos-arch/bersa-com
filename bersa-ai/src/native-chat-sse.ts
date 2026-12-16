/**
 * Converts the BERSA-native provider stream to the existing Chat SSE wire format.
 * Kept separate from the Worker router so the route can adopt it without
 * changing the current UI protocol or the legacy chat path prematurely.
 */
import type { BersaMessage, BersaProvider } from "./types";

export interface BersaNativeSseOptions {
  readonly messages: BersaMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
}

function encodeEvent(encoder: TextEncoder, payload: unknown): Uint8Array {
  return encoder.encode("data: " + JSON.stringify(payload) + "\n\n");
}

export function createBersaNativeSseResponse(
  provider: BersaProvider,
  options: BersaNativeSseOptions,
): Response {
  const generationAbort = new AbortController();
  const abortFromRequest = () => generationAbort.abort(options.signal?.reason);
  if (options.signal?.aborted) generationAbort.abort(options.signal.reason);
  else options.signal?.addEventListener("abort", abortFromRequest, { once: true });
  const iterator = provider.stream({
    messages: options.messages,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
    signal: generationAbort.signal,
  });
  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterator) {
          if (cancelled || generationAbort.signal.aborted) break;
          if (chunk) {
            controller.enqueue(encodeEvent(encoder, {
              choices: [{ delta: { content: chunk } }],
            }));
          }
        }
        if (cancelled) return;
        if (generationAbort.signal.aborted) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch (error) {
        if (cancelled) return;
        if (options.signal?.aborted) {
          controller.close();
          return;
        }
        const message = "La génération du texte BERSA a été interrompue. La partie déjà reçue est conservée.";
        // Never expose internal runtime errors, artifact paths or credentials.
        void error;
        controller.enqueue(encodeEvent(encoder, { error: message }));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } finally {
        options.signal?.removeEventListener("abort", abortFromRequest);
      }
    },
    async cancel() {
      cancelled = true;
      generationAbort.abort(new DOMException("Client cancelled the BERSA stream.", "AbortError"));
      options.signal?.removeEventListener("abort", abortFromRequest);
      await iterator.return?.();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-content-type-options": "nosniff",
    },
  });
}
