import { geminiStream, type GeminiPart } from "./gemini.server";
import { consumeAiQuota, requireSupabaseAuth } from "./auth-middleware";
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

const ACTIONS: Record<string, string> = {
  write: "Rédige le texte demandé avec rigueur, profondeur et précision scientifique.",
  generate: "Génère le texte demandé avec rigueur, profondeur et précision scientifique.",
  correct: "Corrige attentivement l’orthographe, la grammaire et la syntaxe sans modifier le sens profond.",
  reformulate: "Reformule avec élégance, clarté et un vocabulaire soutenu en préservant toutes les idées.",
  continue: "Poursuis le texte avec fluidité, cohérence stylistique et pertinence doctrinale.",
  shorten: "Résume et condense en gardant l’essentiel, les thèses majeures et la précision.",
  expand: "Enrichis et développe avec des arguments solides, des détails vérifiés et des exemples concrets.",
};

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

async function knowledgeContext(client: any, query: string): Promise<string> {
  const { data: rows } = await client
    .from("knowledge_embeddings")
    .select("content")
    .eq("is_published", true)
    .limit(3);
  return (rows ?? []).map((r: { content: string }) => r.content).filter(Boolean).join("\n\n");
}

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
  if (userId) {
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
    const action = data.action ?? "write";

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

    let context = "";
    if (client) {
      try {
        context = await knowledgeContext(client, data.text);
      } catch {
        context = "";
      }
    }

    const isPlanPhase = data.phase === "plan";
    const promptDirectives = isPlanPhase
      ? `CONSIGNES STRICTES POUR LE PLAN :
- GÉNÈRE STRICTEMENT ET UNIQUEMENT LA LISTE DES TITRES NUMÉROTÉS DU PLAN.
- AUCUN DÉVELOPPEMENT, AUCUNE EXPLICATION, AUCUN DÉTAIL, AUCUN PARAGRAPHE DE TEXTE. NE RÉDIGE PAS LE TRAVAIL.
- NE PAS INCLURE DE TABLE DES MATIÈRES DANS LE PLAN.
- L'INTRODUCTION DOIT ÊTRE OBLIGATOIREMENT NUMÉROTÉE EN CHIFFRES ROMAINS (I. Contexte et état de la question, II. Problématique et question de départ, III. Hypothèses du sujet, IV. Choix et intérêts, V. Délimitation du sujet, VI. Méthodes et techniques, VII. Difficultés rencontrées, VIII. Annonce du plan). AUCUNE NUMÉROTATION 1.1, 1.2, 1.3...
- LES CHAPITRES / PARTIES DOIVENT CONTENIR UNIQUEMENT LES TITRES, SECTIONS, PARAGRAPHES ET POINTS A, B, C.
- Pas d'astérisques (*), pas de dièses (#). Une seule ligne par titre.`
      : `CONSIGNES STRICTES POUR LA RÉDACTION :
- Ne JAMAIS inscrire « référence à vérifier » ou « texte à vérifier ».
- Utiliser de véritables sources, lois officielles, arrêts et doctrine académique.
- Développer abondamment le propos selon la longueur attendue, avec des analyses détaillées et des commentaires rigoureux.
- Pas d'astérisques (*), pas de dièses (#), pas de balises HTML brutes.
- Écris chaque titre de section ou de paragraphe sur sa propre ligne.`;

    const promptAmple = `${ACTIONS[action]}
${data.phase ? ACADEMIC_PROMPT_GUIDELINES : ""}

${promptDirectives}

CONTENU OU CONSIGNES DU TRAVAIL :
${data.text}`;

    const content: GeminiPart[] = [{ text: promptAmple }];
    if (context) content.push({ text: `Corpus documentaire officiel et données vérifiées :\n${context}` });

    for (const f of files) {
      if (f.type === "text") content.push({ text: `Pièce jointe ${f.name} :\n${f.content.slice(0, 50000)}` });
      if (f.type === "pdf") content.push({ inline_data: { mime_type: "application/pdf", data: f.content } });
      if (f.type === "image") content.push({ inline_data: { mime_type: f.mediaType, data: f.content } });
    }

    const systemPrompt = isPlanPhase
      ? "Tu es BERSA Planificateur. Tu retournes UNIQUEMENT la hiérarchie des titres du plan, sans jamais rédiger aucun paragraphe ni donner la moindre explication. Chiffres romains I, II, III... pour l'introduction."
      : "Tu es BERSA, l'assistant d'élite du Berceau du Savoir (« Le berceau du savoir, au service de votre plume »). Tu effectues des analyses scientifiques de très haut niveau, denses et approfondies. Tu n'utilises JAMAIS d'astérisques (*) ni de dièses (#).";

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
