// Gemini API: lit les secrets directement depuis les bindings Cloudflare Worker.
import { readRuntimeEnvironment, firstRuntimeString } from "@/lib/runtime-env.server";
export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };
export type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

export interface GeminiGroundingMetadata {
  webSearchQueries?: string[];
  searchEntryPoint?: { renderedContent?: string };
  groundingChunks?: Array<{ web?: { uri?: string; title?: string; domain?: string } }>;
}

export interface GeminiOptions {
  grounding?: boolean;
  onGrounding?: (metadata: GeminiGroundingMetadata) => void;
  groundingFallback?: boolean;
  maxOutputTokens?: number;
  temperature?: number | null;
  models?: string[];
  retryRateLimit?: boolean;
  /** Prefer the user's direct Gemini API key over legacy gateway connections. */
  preferDirect?: boolean;
  /** Internal key slot: 0 = primary provider, 1 = secondary Gemini key. */
  keyIndex?: number;
}

// Modèles officiels actifs sur Google Gemini v1beta
const MODELS = [
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-3-flash-preview",
];

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function apiKey(preferDirect = false, keyIndex = 0) {
  const runtime = await readRuntimeEnvironment();
  const directKey = firstRuntimeString(runtime, ["GEMINI_API_KEY"]);
  // Le second secret est indépendant du premier. Plusieurs noms sont acceptés
  // pour rester compatible avec les bindings Cloudflare déjà configurés.
  const backupKey = firstRuntimeString(runtime, [
    "GEMINI_API_KEY_2",
    "GEMINI_API_KEY_BACKUP",
    "GEMINI_BACKUP_API_KEY",
    "GEMINI_API_KEY_SECONDARY",
  ]);
  const connection = firstRuntimeString(runtime, ["UDC_GEMINI_BERSA_API_KEY", "UDC_GEMINI_BERSA"]);
  const gateway = firstRuntimeString(runtime, ["LOVABLE_API_KEY"]);

  // Le slot secondaire utilise directement l'API Gemini et ne dépend pas
  // de la connexion Lovable ni de la clé principale.
  if (keyIndex === 1) {
    if (!backupKey) throw new GeminiError("Service de rédaction momentanément indisponible.", 503);
    return { base: BASE, gateway: false, headers: { "x-goog-api-key": backupKey } };
  }
  if (preferDirect && directKey) {
    return { base: BASE, gateway: false, headers: { "x-goog-api-key": directKey } };
  }
  if (connection && gateway) {
    return {
      base: "https://connector-gateway.lovable.dev/udc_gemini_bersa/v1beta/openai",
      gateway: true,
      headers: { Authorization: `Bearer ${gateway}`, "X-Connection-Api-Key": connection },
    };
  }
  if (!directKey) throw new GeminiError("Assistant non configuré.", 503);
  return { base: BASE, gateway: false, headers: { "x-goog-api-key": directKey } };
}

async function failure(res: Response) {
  let message = `Assistant indisponible (${res.status}).`;
  if (res.status === 429) message = "Erreur 429 : l’assistant est très sollicité, réessayez dans une minute.";
  return new GeminiError(message, res.status);
}

function body(contents: GeminiContent[], system?: string, grounding?: boolean, options?: GeminiOptions) {
  return JSON.stringify({
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(grounding ? { tools: [{ googleSearch: {} }] } : {}),
    generationConfig: {
      ...(options?.temperature === null ? {} : { temperature: options?.temperature ?? 0.7 }),
      maxOutputTokens: options?.maxOutputTokens ?? 65536,
    },
  });
}

const RETRYABLE = new Set([400, 404, 429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* geminiStream(
  contents: GeminiContent[],
  system?: string,
  signal?: AbortSignal,
  options?: GeminiOptions
): AsyncGenerator<string, void, unknown> {
  const keyIndex = options?.keyIndex ?? 0;
  const connection = await apiKey(Boolean(options?.preferDirect || options?.grounding), keyIndex);
  let res: Response | null = null;
  let lastError: GeminiError | null = null;
  let useGrounding = Boolean(options?.grounding && !connection.gateway);
  let groundingController: AbortController | null = null;
  let groundingTimeout: ReturnType<typeof setTimeout> | null = null;
  const clearGroundingTimeout = () => {
    if (groundingTimeout) clearTimeout(groundingTimeout);
    groundingTimeout = null;
    if (signal) signal.removeEventListener("abort", onRequestAbort);
  };
  const onRequestAbort = () => groundingController?.abort();

  // Two passes: per-minute limits clear after pause; automatic fallback if grounding hits quota
  const models = options?.models?.length ? options.models : MODELS;
  outer: for (let pass = 0; pass < (options?.retryRateLimit === false ? 1 : 2); pass++) {
    if (pass > 0) {
      if (lastError?.status !== 429) break;
      await wait(2500);
      useGrounding = false;
    }
    for (const model of models) {
      const payload = connection.gateway
          ? JSON.stringify({
              model,
              stream: true,
              temperature: options?.temperature ?? 0.7,
              max_tokens: options?.maxOutputTokens ?? 65536,
              messages: [
                ...(system ? [{ role: "system", content: system }] : []),
                ...contents.map((c) => ({
                  role: c.role === "model" ? "assistant" : "user",
                  content: c.parts.map((p) =>
                    "text" in p
                      ? { type: "text", text: p.text }
                      : { type: "image_url", image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } }
                  ),
                })),
              ],
            })
          : body(contents, system, useGrounding, options);

        groundingController = useGrounding ? new AbortController() : null;
        groundingTimeout = groundingController
          ? setTimeout(() => groundingController?.abort(), 12000)
          : null;
        if (groundingController && signal) {
          if (signal.aborted) groundingController.abort();
          else signal.addEventListener("abort", onRequestAbort, { once: true });
        }
        try {
          res = await fetch(
            connection.gateway
              ? `${connection.base}/chat/completions`
              : `${connection.base}/${model}:streamGenerateContent?alt=sse`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", ...connection.headers },
              body: payload,
              ...(groundingController ? { signal: groundingController.signal } : signal ? { signal } : {}),
            }
          );
        } catch (e) {
          clearGroundingTimeout();
          if (signal?.aborted) throw e;
          if (useGrounding && options?.groundingFallback !== false) {
            useGrounding = false;
            lastError = new GeminiError("Recherche Google trop lente, génération directe activée.", 504);
            res = null;
            continue;
          }
          lastError = new GeminiError("Assistant momentanément injoignable.", 503);
          res = null;
          continue;
        }
      if (res.ok && res.body) break outer;
      clearGroundingTimeout();
      lastError = await failure(res);
      await res.body?.cancel().catch(() => {});
      res = null;
      if (useGrounding && options?.groundingFallback !== false) {
        useGrounding = false;
        continue;
      }
      if (!RETRYABLE.has(lastError.status)) throw lastError;
    }
  }
  if (!res || !res.body) {
    // Si le fournisseur principal est en quota, basculer une seule fois vers
    // la deuxième clé Gemini avant de remonter l'échec au moteur de rédaction.
    if (lastError?.status === 429 && keyIndex === 0) {
      yield* geminiStream(contents, system, signal, { ...options, keyIndex: 1, retryRateLimit: false });
      return;
    }
    throw lastError ?? new GeminiError("Assistant indisponible.", 503);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let firstRead: ReadableStreamReadResult<Uint8Array>;
  try {
    firstRead = await reader.read();
  } catch (e) {
    clearGroundingTimeout();
    if (signal?.aborted) throw e;
    if (useGrounding && options?.groundingFallback !== false) {
      await reader.cancel().catch(() => {});
      yield* geminiStream(contents, system, signal, { ...options, grounding: false });
      return;
    }
    throw e;
  }
  clearGroundingTimeout();
  let nextRead = firstRead;
  for (;;) {
    const { done, value } = nextRead;
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      try {
        const ev = JSON.parse(line.slice(5).trim());
        const metadata = ev?.candidates?.[0]?.groundingMetadata as GeminiGroundingMetadata | undefined;
        if (metadata) options?.onGrounding?.(metadata);
        const text = connection.gateway
          ? ev?.choices?.[0]?.delta?.content ?? ""
          : (ev?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
        if (text) yield text;
      } catch { /* ignore partial */ }
    }
    nextRead = await reader.read();
  }
}

export async function geminiText(
  contents: GeminiContent[],
  system?: string,
  signal?: AbortSignal,
  options?: GeminiOptions
) {
  let out = "";
  for await (const t of geminiStream(contents, system, signal, options)) out += t;
  return out;
    }
