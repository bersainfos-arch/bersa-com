/**
 * BERSA AI — on-device inference adapter.
 * Loads WebLLM only in the browser. No server route, API key, Gemini or Groq.
 */
export type LocalEngineProgress = {
  progress: number;
  text: string;
};

type ChatChunk = { choices?: Array<{ delta?: { content?: string } }> };
type LocalChatEngine = {
  chat: {
    completions: {
      create(options: {
        messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
        temperature: number;
        max_tokens: number;
        stream: true;
      }): Promise<AsyncIterable<ChatChunk>>;
    };
  };
};
type WebLLMModule = {
  CreateMLCEngine(
    modelId: string,
    options?: { initProgressCallback?: (report: { progress?: number; text?: string }) => void },
  ): Promise<LocalChatEngine>;
};

export const LOCAL_BERSA_MODELS = [
  {
    id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    label: "Léger — 0,5 milliard de paramètres",
    estimatedMemory: "mémoire estimée : 945 Mo",
    description: "À privilégier sur les téléphones modestes ; réponses plus simples.",
  },
  {
    id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    label: "Équilibré — 1,5 milliard de paramètres",
    estimatedMemory: "mémoire estimée : 1,6 Go",
    description: "Meilleur compromis qualité/capacité, demande davantage de mémoire.",
  },
] as const;

export type LocalBersaModelId = (typeof LOCAL_BERSA_MODELS)[number]["id"];
export const DEFAULT_LOCAL_BERSA_MODEL: LocalBersaModelId = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
const MODULE_URL = "https://esm.run/@mlc-ai/web-llm@0.2.89";
let enginePromise: Promise<LocalChatEngine> | null = null;
let loadedModelId: LocalBersaModelId | null = null;

export function checkLocalEngineCapability(): { supported: boolean; reason?: string } {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { supported: false, reason: "Ouvrez BERSA AI dans un navigateur." };
  }
  if (!window.isSecureContext) {
    return { supported: false, reason: "Une connexion HTTPS sécurisée est nécessaire." };
  }
  if (!("gpu" in navigator)) {
    return { supported: false, reason: "Ce navigateur ne prend pas en charge WebGPU. Essayez une version récente de Chrome ou Edge." };
  }
  return { supported: true };
}

export async function loadLocalBersaEngine(
  onProgress: (progress: LocalEngineProgress) => void,
  modelId: LocalBersaModelId = DEFAULT_LOCAL_BERSA_MODEL,
): Promise<void> {
  const capability = checkLocalEngineCapability();
  if (!capability.supported) throw new Error(capability.reason);
  if (enginePromise) {
    if (loadedModelId !== modelId) throw new Error("Un autre modèle est déjà chargé. Rechargez la page pour changer de modèle.");
    return enginePromise.then(() => undefined);
  }

  enginePromise = (async () => {
    onProgress({ progress: 0, text: "Vérification de l'adaptateur graphique…" });
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    if (!gpu) throw new Error("WebGPU est absent de ce navigateur. Utilisez Chrome récent compatible WebGPU.");
    type GPUPreflightAdapter = {
      requestDevice?: () => Promise<{ destroy?: () => void; lost?: Promise<{ message?: string; reason?: string }> }>;
      features?: Set<string>;
      limits?: { maxBufferSize?: number; maxStorageBufferBindingSize?: number };
    };
    let adapter: GPUPreflightAdapter | null;
    try {
      adapter = await gpu.requestAdapter() as GPUPreflightAdapter | null;
    } catch (error) {
      throw new Error("Le navigateur n'a pas pu initialiser WebGPU : " + describeEngineError(error));
    }
    if (!adapter) throw new Error("Aucun adaptateur graphique WebGPU n'est disponible. Vérifiez les paramètres graphiques du navigateur ou essayez un appareil compatible.");
    if (typeof adapter.requestDevice !== "function") {
      throw new Error("Un adaptateur graphique a été détecté, mais il ne permet pas de créer un périphérique WebGPU. Mettez le navigateur à jour ou essayez un appareil compatible.");
    }

    // Vérifie réellement que le navigateur peut créer un périphérique GPU
    // avant de télécharger plusieurs centaines de mégaoctets de modèle.
    let probeDevice: { destroy?: () => void; lost?: Promise<{ message?: string; reason?: string }> } | undefined;
    try {
      probeDevice = await adapter.requestDevice();
      if (!probeDevice) throw new Error("Le navigateur a retourné un périphérique WebGPU vide.");
    } catch (error) {
      throw new Error("WebGPU est présent, mais l'initialisation du périphérique graphique a échoué : " + describeEngineError(error));
    } finally {
      probeDevice?.destroy?.();
    }

    onProgress({ progress: 1, text: "Périphérique graphique vérifié. Chargement du moteur WebLLM…" });
    let webllm: WebLLMModule;
    try {
      // A pinned ESM CDN build avoids coupling the main app bundle to WebLLM.
      webllm = await import(/* @vite-ignore */ MODULE_URL) as WebLLMModule;
    } catch (error) {
      throw new Error("Impossible de télécharger le moteur WebLLM. Vérifiez la connexion Internet, puis rechargez la page. Détail : " + describeEngineError(error));
    }
    if (typeof webllm.CreateMLCEngine !== "function") {
      throw new Error("Le module WebLLM chargé ne fournit pas CreateMLCEngine. Rechargez la page et réessayez.");
    }

    loadedModelId = modelId;
    try {
      return await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (report) => onProgress({
          progress: Math.max(0, Math.min(100, Math.round((report.progress ?? 0) * 100))),
          text: report.text || "Téléchargement et chargement du modèle…",
        }),
      });
    } catch (error) {
      throw new Error("WebLLM n'a pas pu initialiser le modèle " + modelId + " : " + describeEngineError(error));
    }
  })();

  try {
    await enginePromise;
  } catch (error) {
    enginePromise = null;
    loadedModelId = null;
    throw error;
  }
}

function describeEngineError(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    const causeText = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
    return [error.message, causeText].filter(Boolean).join(" — ").slice(0, 700);
  }
  return (typeof error === "string" ? error : "Erreur technique non détaillée.").slice(0, 700);
}

export async function* streamLocalBersaResponse(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  signal?: AbortSignal,
  streamRetry = 0,
): AsyncGenerator<string, void, unknown> {
  if (!enginePromise) throw new Error("Chargez d'abord le moteur autonome BERSA AI.");
  if (signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
  const engine = await enginePromise;
  const history = messages.slice(-12);
  const stream = await engine.chat.completions.create({
    messages: [
      {
        role: "system",
        content: [
          "Tu es BERSA AI, un assistant généraliste francophone, rigoureux, pédagogique et utile.",
          "Réponds dans la langue de l'utilisateur. Traite les demandes de culture générale, études, droit, sciences, rédaction, analyse, traduction et programmation selon tes connaissances.",
          "Pour les sujets sensibles ou importants, expose les limites et recommande de vérifier les informations. N'invente jamais de références, citations, décisions, statistiques ou liens.",
          "Pour les travaux académiques, structure les réponses, développe les raisonnements et distingue les faits établis des hypothèses.",
          "Tu fonctionnes localement sur l'appareil. N'affirme pas avoir effectué une recherche Internet ou consulté une source si ce n'est pas le cas.",
        ].join("\n"),
      },
      ...history,
    ],
    temperature: 0.5,
    max_tokens: 2048,
    stream: true,
  });
  for await (const chunk of stream) {
    if (signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
    const text = chunk.choices?.[0]?.delta?.content;
    if (typeof text === "string" && text) yield text;
  }
}

export const LOCAL_BERSA_MODEL = LOCAL_BERSA_MODELS.find((model) => model.id === DEFAULT_LOCAL_BERSA_MODEL)!;


export interface HostedBersaGenerationOptions {
  maxTokens?: number;
  temperature?: number;
}

export async function* streamHostedBersaResponse(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  signal?: AbortSignal,
  streamRetry = 0,
  options: HostedBersaGenerationOptions = {},
): AsyncGenerator<string, void, unknown> {
  let response: Response | undefined;
  let lastError: unknown;
  // Borner le corps en octets UTF-8, pas seulement en caractères :
  // les historiques longs et les contextes de recherche ne doivent pas provoquer
  // un rejet 413 avant même l'appel au moteur Cloudflare.
  const encoder = new TextEncoder();
  const boundedMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
  let remainingBytes = 14_000;
  for (const message of messages.slice(-8).reverse()) {
    if (remainingBytes <= 0) break;
    let content = message.content;
    if (encoder.encode(content).byteLength > remainingBytes) {
      const characters = Array.from(content);
      const marker = "\n[… passage central abrégé pour respecter la fenêtre du modèle …]\n";
      let keep = Math.max(1, Math.floor(characters.length * 0.8));
      while (keep > 1) {
        const headLength = Math.ceil(keep * 0.55);
        const tailLength = Math.max(1, keep - headLength);
        const candidate = characters.slice(0, headLength).join("")
          + marker + characters.slice(-tailLength).join("");
        if (encoder.encode(candidate).byteLength <= remainingBytes) {
          content = candidate;
          break;
        }
        keep = Math.floor(keep * 0.8);
      }
      if (encoder.encode(content).byteLength > remainingBytes) {
        content = characters.slice(-Math.max(1, Math.floor(remainingBytes / 4))).join("");
      }
    }
    if (!content) continue;
    boundedMessages.unshift({ role: message.role, content });
    remainingBytes -= encoder.encode(content).byteLength;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
    try {
      response = await fetch("/api/bersa-ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({
          messages: boundedMessages,
          maxTokens: options.maxTokens,
          temperature: options.temperature,
        }),
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      if (response.ok) break;
      let message = "Le moteur IA hébergé a refusé la demande (" + response.status + ").";
      try {
        const payload = await response.json() as { error?: string; diagnostic?: string };
        if (payload.error) message = payload.error;
        if (payload.diagnostic) {
          console.warn("[BERSA AI] Diagnostic technique du Worker :", payload.diagnostic.slice(0, 240));
        }
      } catch { /* Keep the HTTP fallback message. */ }
      const retryable = response.status === 429 || response.status >= 500;
      if (attempt === 0 && retryable) {
        lastError = new Error(message);
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }
      throw new Error(message);
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
      if (response && !response.ok && response.status !== 429 && response.status < 500) throw error;
      lastError = error;
      if (attempt > 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  if (!response?.ok) throw lastError instanceof Error ? lastError : new Error("Le service IA n'a pas répondu après une nouvelle tentative.");
  if (!response.body) throw new Error("Le serveur n'a retourné aucun flux de réponse.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedChunks = 0;
  let receivedDone = false;
  const consumeEvent = (event: string): string[] => {
    const chunks: string[] = [];
    for (const line of event.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      if (data === "[DONE]") {
        receivedDone = true;
        continue;
      }
      let parsed: {
        error?: string;
        response?: string;
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
      };
      try {
        parsed = JSON.parse(data) as typeof parsed;
      } catch {
        throw new Error("Le flux du moteur BERSA contient un événement invalide.");
      }
      if (typeof parsed.error === "string" && parsed.error) throw new Error(parsed.error);
      const chunk = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? parsed.response;
      if (typeof chunk === "string" && chunk) chunks.push(chunk);
    }
    return chunks;
  };
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      for (const event of events) {
        for (const chunk of consumeEvent(event)) {
          receivedChunks++;
          yield chunk;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const chunk of consumeEvent(buffer)) {
        receivedChunks++;
        yield chunk;
      }
    }
    if (!receivedDone) {
      throw new Error(receivedChunks > 0
        ? "La connexion a été interrompue avant la fin de la réponse. Le texte déjà reçu est conservé ; relancez une continuation."
        : "Le moteur IA a fermé le flux sans fournir de texte.");
    }
    if (receivedChunks === 0) throw new Error("Le moteur IA a fermé le flux sans fournir de texte.");
  } catch (error) {
    if (receivedChunks === 0 && streamRetry === 0 && !signal?.aborted) {
      reader.releaseLock();
      for await (const chunk of streamHostedBersaResponse(messages, signal, 1, options)) yield chunk;
      return;
    }
    throw error;
  } finally {
    // Libérer le flux côté serveur dès qu'une génération est annulée ou échoue.
    // cancel() est sans effet dommageable lorsque le flux est déjà terminé.
    try { await reader.cancel(); } catch { /* Le flux peut être déjà fermé ou libéré pour reprise. */ }
    try { reader.releaseLock(); } catch { /* Déjà libéré avant une reprise. */ }
  }
}
