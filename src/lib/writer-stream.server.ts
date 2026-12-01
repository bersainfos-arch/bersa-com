import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { geminiStream, type GeminiPart } from "./ai/gemini.server";
import { knowledgeContext } from "./knowledge.server";
import { ACTIONS } from "./writer.functions";
import { ACADEMIC_PROMPT_GUIDELINES } from "./redaction-center/academic-prompts";
import type { Attachment } from "./attachments";
import { researchSources } from "./redaction-center/research.server";

const FALLBACK_URL = "https://uwuexshpknfehwagrmrc.supabase.co";
const FALLBACK_KEY = "sb_publishable_yaMAclT4nIC-YzkHfzESrg_og3UwrVd";

export async function handleWriterStream(request: Request) {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = process.env["SUPABASE_URL"] || env["VITE_SUPABASE_URL"] || FALLBACK_URL;
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || env["VITE_SUPABASE_PUBLISHABLE_KEY"] || FALLBACK_KEY;
  const raw = request.headers.get("Authorization")?.replace(/^Bearer /, "").trim();
  const token = raw && raw !== "null" && raw !== "undefined" && raw !== "guest" ? raw : "";

  let quota = { ok: true, used: 1, limit: 20 };
  let client: ReturnType<typeof createClient<Database>> | null = null;

  if (url && key && token) {
    try {
      client = createClient<Database>(url, key, {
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
      // Poursuite fluide en cas de renouvellement ou d'instabilité réseau
    }
  }

  if (!quota.ok) {
    return new Response(
      `QUOTA_EXHAUSTED: quota quotidien atteint (${quota.used}/${quota.limit}). Renouvellement à 00:00 UTC.`,
      { status: 429 }
    );
  }

  try {
    if (!request.body) return new Response("Texte vide.", { status: 400 });

    const reader = request.body.getReader();
    let body = "";
    const decoder = new TextDecoder();
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 10 * 1024 * 1024) {
        await reader.cancel();
        return new Response("Pièces jointes trop volumineuses.", { status: 413 });
      }
      body += decoder.decode(part.value, { stream: true });
    }
    body += decoder.decode();

    const data = JSON.parse(body) as { action: string; text: string; attachments?: Attachment[]; phase?: string };
    if (typeof data.text !== "string" || !data.text.trim() || data.text.length > 25000) {
      return new Response("Texte vide ou supérieur à 25 000 caractères.", { status: 400 });
    }

    if (data.phase === "research") {
      const sources = await researchSources(data.text, request.signal);
      return Response.json({ sources, provider: "Crossref" });
    }
    const action = Object.prototype.hasOwnProperty.call(ACTIONS, data.action) ? data.action : "generate";
    const files = data.attachments ?? [];
    if (
      files.length > 3 ||
      files.some(
        (f) =>
          typeof f.content !== "string" ||
          f.content.length > 7 * 1024 * 1024 ||
          typeof f.name !== "string" ||
          f.name.length > 250 ||
          !["text", "pdf", "image"].includes(f.type) ||
          (f.type === "image" && !["image/png", "image/jpeg", "image/webp"].includes(f.mediaType))
      )
    ) {
      return new Response("Pièce jointe invalide.", { status: 400 });
    }

    let context = "";
    if (client) {
      try {
        context = await knowledgeContext(client, data.text);
      } catch {
        context = "";
      }
    }

    const promptAmple = `${ACTIONS[action]}
${data.phase ? ACADEMIC_PROMPT_GUIDELINES : ""}

CONSIGNES STRICTES POUR CETTE REQUÊTE :
- Ne JAMAIS inscrire « référence à vérifier » ou « texte à vérifier ».
- Utiliser de véritables sources, lois officielles, arrêts et doctrine académique.
- Développer abondamment le propos selon la longueur attendue, avec des analyses détaillées et des commentaires rigoureux.
- Pas d'astérisques (*), pas de dièses (#), pas de balises HTML brutes.
- Écris chaque titre de section ou de paragraphe sur sa propre ligne.

CONTENU OU CONSIGNES DU TRAVAIL :
${data.text}`;

    const content: GeminiPart[] = [{ text: promptAmple }];

    if (context) {
      content.push({
        text: `Corpus documentaire officiel et données vérifiées :\n${context}`,
      });
    }

    for (const f of files) {
      if (f.type === "text") content.push({ text: `Pièce jointe ${f.name} :\n${f.content.slice(0, 50000)}` });
      if (f.type === "pdf") content.push({ inline_data: { mime_type: "application/pdf", data: f.content } });
      if (f.type === "image") content.push({ inline_data: { mime_type: f.mediaType, data: f.content } });
    }

    const systemPrompt =
      "Tu es BERSA, l'assistant d'élite du Berceau du Savoir (« Le berceau du savoir, au service de votre plume »). Tu effectues des analyses scientifiques de très haut niveau, denses et approfondies. Tu n'utilises JAMAIS d'astérisques (*) ni de dièses (#). Tu utilises de vraies références scientifiques, juridiques et doctrinales vérifiées (RDC, OHADA, international). Tu n'insères aucun message système ou code informatique dans le texte.";

    const iterator = geminiStream([{ role: "user", parts: content }], systemPrompt, request.signal);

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
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Erreur interne", { status: 500 });
  }
          }
    
