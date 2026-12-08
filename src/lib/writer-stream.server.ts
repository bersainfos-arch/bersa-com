import { createClient } from "@supabase/supabase-js";
import { geminiStream, type GeminiPart } from "@/lib/ai/gemini.server";
import { researchSources } from "./redaction-center/research.server";
import { ACADEMIC_PROMPT_GUIDELINES } from "./redaction-center/academic-prompts";

interface Attachment {
  name: string;
  type: "text" | "pdf" | "image" | "other";
  content: string;
  mediaType?: string;
}

interface RequestPayload {
  action?: "write" | "correct" | "reformulate" | "continue" | "shorten" | "expand" | "generate";
  text?: string;
  attachments?: Attachment[];
  phase?: string;
}

const FALLBACK_URL = "https://uwuexshpknfehwagrmrc.supabase.co";
const FALLBACK_KEY = "sb_publishable_yaMAclT4nIC-YzkHfzESrg_og3UwrVd";

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

export async function handleWriterStream(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Méthode non autorisée", { status: 405 });
  }

  const env = (import.meta as any).env as Record<string, string | undefined> | undefined;
  const url = process.env["SUPABASE_URL"] || env?.["VITE_SUPABASE_URL"] || FALLBACK_URL;
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || env?.["VITE_SUPABASE_PUBLISHABLE_KEY"] || FALLBACK_KEY;
  const rawAuth = request.headers.get("Authorization")?.replace(/^Bearer /, "").trim();
  const token = rawAuth && rawAuth !== "null" && rawAuth !== "undefined" && rawAuth !== "guest" ? rawAuth : "";

  let data: RequestPayload;
  try {
    data = await request.json();
  } catch {
    return new Response("Corps JSON invalide.", { status: 400 });
  }

  if (!data.text?.trim()) {
    return new Response("Veuillez fournir un sujet ou des consignes.", { status: 400 });
  }

  if (data.phase === "research") {
    const sources = await researchSources(data.text, request.signal);
    return new Response(JSON.stringify(sources), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  // La génération académique (mémoires, thèses, plans et rédactions) n'est pas bloquée
  // par la limite quotidienne de requêtes afin de garantir une génération complète et gratuite.
  const isDocumentGeneration = Boolean(data.phase) || data.action === "generate";

  let quota = { ok: true, used: 0, limit: 20 };

  if (url && key && token && !isDocumentGeneration) {
    try {
      const client = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: { Authorization: `Bearer ${token}` },
          fetch: (input, init) => {
            const headers = new Headers(init?.headers);
            headers.set("apikey", key);
            if (headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
            return fetch(input, { ...init, headers });
          },
        },
      });
      const auth = await client.auth.getUser(token).catch(() => null);
      if (auth?.data?.user) {
        const qRes = await client.rpc("consume_ai_quota");
        if (!qRes.error && qRes.data) {
          quota = qRes.data as { ok: boolean; used: number; limit: number };
        }
      }
    } catch {
      // Poursuite fluide en cas d'instabilité réseau temporaire
    }
  }

  if (!quota.ok && !isDocumentGeneration) {
    return new Response(`Quota journalier atteint (${quota.used}/${quota.limit}). Renouvellement à 00:00 UTC.`, {
      status: 429,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  try {
    const files = (data.attachments ?? []).filter((f) => ["text", "pdf", "image"].includes(f.type));
    let totalBytes = 0;
    for (const f of files) {
      const size = f.content?.length ?? 0;
      if (size > MAX_ATTACHMENT_BYTES) return new Response(`Pièce jointe trop volumineuse : ${f.name}`, { status: 413 });
      totalBytes += size;
    }
    if (totalBytes > MAX_TOTAL_ATTACHMENTS_BYTES) {
      return new Response("Volume total des pièces jointes excessif (max 25 Mo).", { status: 413 });
    }

    const isPlanPhase = data.phase === "plan";
    const promptDirectives = isPlanPhase
      ? `DIRECTIVES POUR LE PLAN :
- Effectue si nécessaire une recherche Google sur les publications universitaires de référence.
- Propose un plan académique équilibré, structuré et rigoureux en conformité avec les mémoires publiés.
- Détailler chaque partie avec ses chapitres, sections et sous-points.
- N'inclus aucune bibliographie ni liste de références dans le plan.`
      : `DIRECTIVES GÉNÉRALES :
- Style académique soutenu, rigoureux, sans emphase publicitaire.
- Ne jamais insérer « Berceau du Savoir » ni de mention de plateforme dans le corps du texte.
- Répondre directement sans formule introductive d'assistant.
- Citer les auteurs au fil du texte selon la norme (ex. Dupont, 2021). Ne jamais écrire 'référence à vérifier'.
- Les listes bibliographiques complètes se placent exclusivement dans la rubrique bibliographique finale.`;

    const userPrompt = `${ACADEMIC_PROMPT_GUIDELINES}

${promptDirectives}

Demande :
${data.text}`;

    const parts: GeminiPart[] = [{ text: userPrompt }];

    for (const f of files) {
      if (f.type === "text") {
        parts.push({ text: `\n--- Document joint (${f.name}) ---\n${f.content}` });
      } else if (f.mediaType) {
        parts.push({
          inlineData: {
            mimeType: f.mediaType,
            data: f.content,
          },
        });
      }
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (obj: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        };
        try {
          emit({ type: "quota", used: quota.used, limit: quota.limit });

          for await (const chunk of geminiStream(parts, { signal: request.signal, enableSearch: isPlanPhase })) {
            emit({ type: "chunk", text: chunk });
          }
          emit({ type: "done" });
          controller.close();
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Erreur pendant la génération.";
          emit({ type: "error", message: msg });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inattendue.";
    return new Response(message, { status: 500 });
  }
  }
  
