// Direct Google Gemini API (free tier key) — no Lovable AI credits consumed.
import { firstRuntimeString, readRuntimeEnvironment } from "../runtime-env.server";
export type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };
export type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

export interface GeminiOptions {
  grounding?: boolean;
}

// Modèles officiels actifs avec secours immédiat sur gemini-3-flash-preview
const MODELS = [
  // Modèles stables actuellement documentés par Google : économique d’abord,
  // puis modèle Flash plus puissant en secours.
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-flash-latest",
];

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function apiKey() {
  const runtimeEnvironment = await readRuntimeEnvironment();
  // Priorité à la clé Google directe : les fonctions IA BERSA ne dépendent ainsi
  // ni des crédits ni de la disponibilité de la passerelle Lovable.
  const key = firstRuntimeString(runtimeEnvironment, ["GEMINI_API_KEY"]);
  if (key) return { base: BASE, gateway: false, headers: { "x-goog-api-key": key } };

  // Compatibilité conservée : si aucune clé Gemini directe n'est configurée,
  // utiliser la connexion Gemini déjà liée à Lovable, sans modifier ses services.
  const connection = firstRuntimeString(runtimeEnvironment, ["UDC_GEMINI_BERSA_API_KEY"]);
  const gateway = firstRuntimeString(runtimeEnvironment, ["LOVABLE_API_KEY"]);
  if (connection && gateway) {
    return {
      base: "https://connector-gateway.lovable.dev/udc_gemini_bersa/v1beta/openai",
      gateway: true,
      headers: { Authorization: `Bearer ${gateway}`, "X-Connection-Api-Key": connection },
    };
  }
  throw new GeminiError("Assistant non configuré : ajoutez GEMINI_API_KEY dans les variables du Worker.", 503);
}

async function failure(res: Response) {
  let message = `Assistant indisponible (${res.status}).`;
  if (res.status === 429) message = "L’assistant est très sollicité, réessai en cours…";
  if (res.status === 503) message = "Assistant momentanément saturé, réessai automatique…";
  return new GeminiError(message, res.status);
}

function body(contents: GeminiContent[], system?: string, grounding?: boolean) {
  return JSON.stringify({
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(grounding ? { tools: [{ googleSearch: {} }] } : {}),
    generationConfig: { temperature: 0.7, maxOutputTokens: 65536 },
  });
}

const RETRYABLE = new Set([400, 404, 429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* geminiStream(
  contents: GeminiContent[],
  system?: string,
  signal?: AbortSignal,
  options?: GeminiOptions
) {
  const connection = await apiKey();
  let res: Response | null = null;
  let lastError: GeminiError | null = null;
  let useGrounding = Boolean(options?.grounding && !connection.gateway);

  // Deux passes avec basculement automatique sur les modèles stables
  outer: for (let pass = 0; pass < 2; pass++) {
    if (pass > 0) {
      if (!RETRYABLE.has(lastError?.status ?? 0)) break;
      await wait(1500);
      useGrounding = false;
    }
    for (const model of MODELS) {
      try {
        const payload = connection.gateway
          ? JSON.stringify({
              model,
              stream: true,
              temperature: 0.7,
              max_tokens: 65536,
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
          : body(contents, system, useGrounding);

        res = await fetch(
          connection.gateway
            ? `${connection.base}/chat/completions`
            : `${connection.base}/${model}:streamGenerateContent?alt=sse`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", ...connection.headers },
            body: payload,
            ...(signal ? { signal } : {}),
          }
        );
      } catch (e) {
        if (signal?.aborted) throw e;
        lastError = new GeminiError("Assistant momentanément injoignable.", 503);
        res = null;
        continue;
      }
      if (res.ok && res.body) break outer;
      lastError = await failure(res);
      await res.body?.cancel().catch(() => {});
      res = null;
      if (useGrounding) {
        useGrounding = false;
        continue;
      }
      if (RETRYABLE.has(lastError.status)) {
        await wait(500);
        continue;
      }
      throw lastError;
    }
  }
  if (!res || !res.body) throw lastError ?? new GeminiError("Assistant indisponible.", 503);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      try {
        const ev = JSON.parse(line.slice(5).trim());
        const text = connection.gateway
          ? ev?.choices?.[0]?.delta?.content ?? ""
          : (ev?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
        if (text) yield text;
      } catch { /* ignorer fragment partiel */ }
    }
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
      
