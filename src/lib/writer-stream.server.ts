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

  let quota = { ok: true, used: 0, limit: 20 };

  if (url && key && token) {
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

  if (!quota.ok) {
    return new Response(`Quota journalier atteint (${quota.used}/${quota.limit}). Renouvellement à 00:00 UTC.`, {
      status: 429,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  try {
    const data: RequestPayload = await request.json();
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
- GÉNÈRE STRICTEMENT LES TITRES NUMÉROTÉS DU PLAN (aucun paragraphe, aucun résumé).
- Détermine librement le nombre de chapitres idéal (2, 3, 4 ou plus) selon le sujet et détaille-les tous rigoureusement.
- Chiffres romains I à VIII obligatoires pour l'introduction.
- Bibliographie placée uniquement en toute fin de plan.`
      : `DIRECTIVES POUR LA RÉDACTION :
- Entrer directement dans la matière sans salutation ni mention 'Berceau du Savoir'.
- Rédiger des textes longs, denses, hautement argumentés et enrichis de littérature scientifique.
- Citer les auteurs au fil du texte selon la norme (ex. Dupont, 2021). Ne jamais écrire 'référence à vérifier'.
- Pas d'astérisques (*), pas de dièses (#). Une ligne distincte par titre.
- STRICTEMENT AUCUNE SECTION BIBLIOGRAPHIE dans cette partie.`;

    const promptAmple = `${ACADEMIC_PROMPT_GUIDELINES}\n${promptDirectives}\n\nTRAVAIL À TRAITER :\n${data.text}`;

    const content: GeminiPart[] = [{ text: promptAmple }];
    for (const f of files) {
      if (f.type === "text") content.push({ text: `Pièce jointe ${f.name} :\n${f.content.slice(0, 50000)}` });
      if (f.type === "pdf") content.push({ inline_data: { mime_type: "application/pdf", data: f.content } });
      if (f.type === "image") content.push({ inline_data: { mime_type: f.mediaType ?? "image/png", data: f.content } });
    }

    const systemPrompt = isPlanPhase
      ? "Tu es un architecte universitaire d'élite. Tu produis UNIQUEMENT les titres numérotés d'un plan complet et adapté (2, 3, 4 chapitres ou plus), sans jamais rédiger de paragraphe explicatif. Chiffres romains I à VIII pour l'introduction."
      : "Tu es un chercheur universitaire chevronné. Tu rédiges avec une très haute tenue scientifique, des analyses développées et approfondies, sans aucune formule creuse ni salutation. Aucun astérisque (*) ni dièse (#).";

    const iterator = geminiStream([{ role: "user", parts: content }], systemPrompt, request.signal, {
      grounding: isPlanPhase,
    });
    const first = await iterator.next();
    if (first.done) return new Response("L’Assistant n’a pas produit de texte.", { status: 422 });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (x: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(x)}\n\n`));
        try {
          emit({ type: "quota", used: quota.used, limit: quota.limit });
          let item: IteratorResult<string, void> = first;
          while (!item.done) {
            emit({ type: "delta", text: item.value });
            item = await iterator.next();
          }
          emit({ type: "done" });
          controller.close();
        } catch (e) {
          emit({ type: "error", message: e instanceof Error ? e.message : "Interruption momentanée." });
          controller.close();
        }
      },
      cancel: async () => {
        await iterator.return?.(undefined);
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
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Erreur interne", { status: 500 });
  }
               }
      
