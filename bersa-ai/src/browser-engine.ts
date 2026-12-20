/**
 * BERSA AI — transport de conversation.
 *
 * L'inférence sur téléphone et les modèles tiers WebLLM/Qwen sont désactivés.
 * Le chat utilise uniquement le transport serveur BERSA existant ; celui-ci
 * reste fail-closed tant qu'un véritable moteur BERSA autorisé n'est pas relié.
 */
import { searchPublicWeb } from "./public-web-research";
import { supabase } from "../../src/integrations/supabase/client";

export type LocalEngineProgress = {
  progress: number;
  text: string;
};

function truncateUtf8(value: string, maximumBytes: number): string {
  const encoder = new TextEncoder();
  let output = "";
  let used = 0;
  for (const character of value) {
    const size = encoder.encode(character).byteLength;
    if (used + size > maximumBytes) break;
    output += character;
    used += size;
  }
  return output;
}

// Exports conservés pour compatibilité avec l'interface historique.
// Ils ne désignent plus de modèle téléchargeable ni de moteur local actif.
export const LOCAL_BERSA_MODELS = [
  {
    id: "BERSA-LM-NON-DISPONIBLE",
    label: "Inférence locale désactivée",
    estimatedMemory: "Aucun téléchargement",
    description: "BERSA ne télécharge aucun modèle tiers sur cet appareil.",
  },
] as const;

export type LocalBersaModelId = (typeof LOCAL_BERSA_MODELS)[number]["id"];
export const DEFAULT_LOCAL_BERSA_MODEL: LocalBersaModelId = "BERSA-LM-NON-DISPONIBLE";
export const LOCAL_BERSA_MODEL = LOCAL_BERSA_MODELS[0];

const LOCAL_INFERENCE_DISABLED =
  "L'inférence locale sur téléphone est désactivée. Aucun modèle tiers ne sera téléchargé ; le chat attend le moteur BERSA autorisé.";

export function checkLocalEngineCapability(): { supported: false; reason: string } {
  return { supported: false, reason: LOCAL_INFERENCE_DISABLED };
}

export async function loadLocalBersaEngine(
  _onProgress: (progress: LocalEngineProgress) => void,
  _modelId: LocalBersaModelId = DEFAULT_LOCAL_BERSA_MODEL,
): Promise<void> {
  throw new Error(LOCAL_INFERENCE_DISABLED);
}

export async function* streamLocalBersaResponse(
  _messages: Array<{ role: "user" | "assistant"; content: string }>,
  _signal?: AbortSignal,
  _streamRetry = 0,
): AsyncGenerator<string, void, unknown> {
  throw new Error(LOCAL_INFERENCE_DISABLED);
}

export function shouldResearchBersaMessage(value: string): boolean {
  const query = value.trim();
  if (query.length < 8) return false;
  if (/^(bonjour|bonsoir|salut|merci(?: beaucoup)?|ok|d'accord|au revoir|bonne nuit|ça va|comment vas-tu)[.!?\s]*$/i.test(query)) return false;

  // Les tâches purement rédactionnelles ou conversationnelles ne déclenchent
  // pas une recherche Web inutile. Une demande de fond (juridique, scientifique,
  // historique, institutionnelle, statistique, etc.) continue à être documentée.
  const explicitResearch = /\b(source|sources|référence|références|bibliographie|actualité|actuel|actuelle|récent|récente|dernière|dernier|en\s+\d{4}|aujourd'hui|texte officiel|loi|décret|ordonnance|arrêt|jurisprudence|statistique|chiffre|donnée|étude|publication|article scientifique|preuve|vérifie|vérifier|recherche|documente|documenter)\b/i.test(query);
  const pureWritingTask = /^(corrige|corriger|reformule|reformuler|humanise|humaniser|traduis|traduire|améliore la formulation|améliorer la formulation|rends ce texte|rendre ce texte|rédige un message|écris un message|écrire un message)\b/i.test(query);
  if (pureWritingTask && !explicitResearch) return false;

  const substantiveQuestion = /\b(qui|que|quoi|qu'est-ce|pourquoi|comment|combien|quand|où|quel|quelle|quels|quelles|explique|expliquer|définis|définir|analyse|analyser|compare|comparer|présente|présenter|décris|décrire|conditions|conséquences|causes|effets|fonctionnement|différence|principes|responsabilité|droit|science|histoire|économie|santé|gouvernance|constitution|ohada|rdc|congo)\b/i.test(query);
  return explicitResearch || substantiveQuestion || query.length >= 28;
}

export interface HostedBersaGenerationOptions {
  maxTokens?: number;
  temperature?: number;
  research?: boolean;
  researchContext?: string;
}

export async function* streamHostedBersaResponse(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  signal?: AbortSignal,
  streamRetry = 0,
  options: HostedBersaGenerationOptions = {},
): AsyncGenerator<string, void, unknown> {
  let response: Response | undefined;
  let lastError: unknown;
  const latestUserMessage = [...messages].reverse().find((message) => message.role === "user");
  let researchContext = "";
  if (options.research !== false && latestUserMessage && shouldResearchBersaMessage(latestUserMessage.content) && !signal?.aborted) {
    try {
      const research = await searchPublicWeb(latestUserMessage.content, signal);
      researchContext = research.context.slice(0, 10_000);
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
      researchContext = "";
    }
  }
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
  // Le moteur documentaire expérimental peut répondre aux visiteurs sans compte.
  // Si une session existe, son jeton est transmis pour les services privés ; sinon
  // le Worker n'autorise que son mode public borné, jamais une inférence privée.
  let accessToken = "";
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    accessToken = sessionData.session?.access_token ?? "";
  } catch {
    // Une session absente ne bloque pas le mode public expérimental.
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new DOMException("Génération annulée", "AbortError");
    try {
      response = await fetch("/api/bersa-ai/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
          ...(accessToken ? { authorization: "Bearer " + accessToken } : {}),
        },
        body: JSON.stringify({
          messages: boundedMessages,
          ...(options.researchContext ? { researchContext: truncateUtf8(options.researchContext, 10_000) } : researchContext ? { researchContext: truncateUtf8(researchContext, 10_000) } : {}),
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
