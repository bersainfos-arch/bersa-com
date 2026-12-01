import { geminiStream, type GeminiPart } from "@/lib/ai/gemini.server";
import { consumeAiQuota, requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

export async function handleWriterStream(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Méthode non autorisée", { status: 405 });
  }

  let client: any = null;
  let userId: string | null = null;
  try {
    const auth = await requireSupabaseAuth(request);
    client = auth.supabase;
    userId = auth.userId;
  } catch {
    client = null;
    userId = null;
  }

  let quota = { allowed: true, used: 0, limit: 20 };
  if (userId && client) {
    try {
      quota = await consumeAiQuota(client, userId);
      if (!quota.allowed) {
        return new Response("Quota journalier atteint (20/20). Réinitialisation à minuit UTC.", {
          status: 429,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    } catch {
      quota = { allowed: true, used: 0, limit: 20 };
    }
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
      ? `CONSIGNES STRICTES POUR LE PLAN AVEC RECHERCHE GOOGLE :
- Effectue une recherche Google sur les thèses, mémoires universitaires et articles scientifiques publiés sur ce sujet.
- GÉNÈRE UNIQUEMENT LES TITRES NUMÉROTÉS DU PLAN (AUCUN DÉVELOPPEMENT, AUCUN PARAGRAPHE D'EXPLICATION).
- Le plan d'un mémoire doit comporter au moins 3 à 4 chapitres thématiques complets et équilibrés.
- L'introduction utilise obligatoirement les chiffres romains (I, II, III, IV, V, VI, VII, VIII).
- STRICTEMENT AUCUNE BIBLIOGRAPHIE AVANT LA DERNIÈRE LIGNE DU PLAN.`
      : `CONSIGNES STRICTES POUR LA RÉDACTION :
- Entrer immédiatement dans le vif du sujet sans salutation, sans message introductif, sans mention de 'Berceau du Savoir'.
- Rédiger abondamment avec une grande richesse littéraire et conceptuelle, en développant chaque sous-partie.
- STRICTEMENT AUCUNE SECTION 'BIBLIOGRAPHIE' OU 'RÉFÉRENCES' dans cette partie. La bibliographie complète sera rédigée séparément à la fin.
- Citer les auteurs au fil du texte entre parenthèses selon la norme (ex. Dupont, 2021).
- Pas d'astérisques (*), pas de dièses (#). Chaque titre sur sa propre ligne.`;

    const promptAmple = `${ACADEMIC_PROMPT_GUIDELINES}
${promptDirectives}

TRAVAIL À TRAITER :
${data.text}`;

    const content: GeminiPart[] = [{ text: promptAmple }];
    for (const f of files) {
      if (f.type === "text") content.push({ text: `Pièce jointe ${f.name} :\n${f.content.slice(0, 50000)}` });
      if (f.type === "pdf") content.push({ inline_data: { mime_type: "application/pdf", data: f.content } });
      if (f.type === "image") content.push({ inline_data: { mime_type: f.mediaType, data: f.content } });
    }

    const systemPrompt = isPlanPhase
      ? "Tu es un architecte universitaire d'élite. Tu utilises Google Search pour identifier les travaux académiques publiés et tu produis UNIQUEMENT l'arborescence des titres numérotés d'un plan complet, équilibré et adapté au sujet, sans jamais rédiger de paragraphe ni donner d'explication. Chiffres romains obligatoires pour l'introduction."
      : "Tu es un chercheur et rédacteur académique chevronné. Tu ne dois JAMAIS mentionner ton identité, ni écrire 'Berceau du Savoir', ni introduire de salutations. Tu développes les concepts avec une haute rigueur scientifique, beaucoup de littérature et un style soutenu. Aucun astérisque (*) ni dièse (#).";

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
