import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { geminiStream, type GeminiPart, type GeminiContent } from "@/lib/ai/gemini.server";
import { researchSources } from "./redaction-center/research.server";
import { ACADEMIC_PROMPT_GUIDELINES } from "./redaction-center/academic-prompts";
import { firstRuntimeString, readRuntimeEnvironment } from "./runtime-env.server";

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
  generationId?: string;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

export async function handleWriterStream(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Méthode non autorisée", { status: 405 });
  }

  const runtimeEnvironment = await readRuntimeEnvironment();
  const url =
    firstRuntimeString(runtimeEnvironment, ["SUPABASE_URL", "VITE_SUPABASE_URL"]) ??
    import.meta.env["VITE_SUPABASE_URL"];
  const key =
    firstRuntimeString(runtimeEnvironment, [
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_ANON_KEY",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "VITE_SUPABASE_ANON_KEY",
    ]) ??
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
    import.meta.env["VITE_SUPABASE_ANON_KEY"];
  const rawAuth = request.headers.get("Authorization")?.replace(/^Bearer /i, "").trim();
  const token = rawAuth && rawAuth !== "null" && rawAuth !== "undefined" && rawAuth !== "guest" ? rawAuth : "";

  if (!token) return new Response("Authentification requise. Connectez-vous à BERSA.", { status: 401 });
  if (!url || !key) return new Response("Service d’authentification indisponible.", { status: 503 });

  let client: SupabaseClient<Database>;
  try {
    client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const auth = await client.auth.getUser(token);
    if (auth.error || !auth.data.user) {
      return new Response("Session invalide ou expirée. Reconnectez-vous.", { status: 401 });
    }
  } catch {
    return new Response("Impossible de vérifier votre session.", { status: 503 });
  }

  let data: RequestPayload;
  try {
    data = await request.json();
  } catch {
    return new Response("Corps JSON invalide.", { status: 400 });
  }

  if (!data.text?.trim()) {
    return new Response("Veuillez fournir un sujet ou des consignes.", { status: 400 });
  }
  if (data.text.length > 30000) {
    return new Response("La demande dépasse la taille maximale autorisée.", { status: 413 });
  }

  if (data.phase === "research") {
    try {
      const sources = await researchSources(data.text, request.signal);
      return new Response(JSON.stringify(sources), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    } catch {
      return new Response("La recherche documentaire est momentanément indisponible.", { status: 502 });
    }
  }

  const isDocumentGeneration = data.phase === "plan" || data.phase === "generation" || data.action === "generate";
  let quotaResult;
  if (isDocumentGeneration) {
    if (!data.generationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.generationId)) {
      return new Response("Identifiant de génération invalide. Relancez la rédaction.", { status: 400 });
    }
    quotaResult = await client.rpc("consume_ai_generation", { _generation_id: data.generationId });
  } else {
    quotaResult = await client.rpc("consume_ai_quota");
  }

  if (quotaResult.error || !quotaResult.data) {
    // Garder le message public générique, mais conserver le code PostgREST dans
    // les journaux Worker pour distinguer une migration absente d'un refus SQL.
    console.error("[BERSA quota RPC]", {
      operation: isDocumentGeneration ? "consume_ai_generation" : "consume_ai_quota",
      code: quotaResult.error?.code ?? "NO_DATA",
      message: quotaResult.error?.message ?? "RPC returned no data",
      hint: quotaResult.error?.hint ?? null,
    });
    return new Response("Le contrôle de quota est momentanément indisponible. Réessayez dans quelques instants.", { status: 503 });
  }
  const quota = quotaResult.data as { ok: boolean; used: number; limit: number; reused?: boolean };
  if (!quota.ok) {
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

    const systemPrompt = isPlanPhase
      ? "Tu es un architecte universitaire d'élite. Tu produis UNIQUEMENT les titres numérotés d'un plan complet et adapté (2, 3, 4 chapitres ou plus), sans jamais rédiger de paragraphe explicatif. Chiffres romains I à VIII pour l'introduction."
      : "Tu es un chercheur universitaire chevronné. Tu rédiges avec une très haute tenue scientifique, des analyses développées et approfondies, sans aucune formule creuse ni salutation. Aucun astérisque (*) ni dièse (#).";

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
          inline_data: {
            mime_type: f.mediaType,
            data: f.content,
          },
        });
      }
    }

    const contents: GeminiContent[] = [{ role: "user", parts }];

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (obj: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          } catch {}
        };

        // Ping de maintien de connexion toutes les 10 secondes contre les coupures prématurées
        const keepAlive = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {}
        }, 10000);

        try {
          emit({ type: "quota", used: quota.used, limit: quota.limit, reused: quota.reused ?? false });

          for await (const chunk of geminiStream(contents, systemPrompt, request.signal, { grounding: isPlanPhase })) {
            // Un seul événement par fragment : le client accepte delta et chunk,
            // mais les deux événements provoquaient une insertion en double.
            emit({ type: "delta", text: chunk });
          }
          emit({ type: "done" });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Erreur pendant la génération.";
          emit({ type: "error", message: msg });
        } finally {
          clearInterval(keepAlive);
          try {
            controller.close();
          } catch {}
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
          
