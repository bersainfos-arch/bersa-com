import { geminiStream, GeminiError, type GeminiPart, type GeminiContent, type GeminiGroundingMetadata } from "@/lib/ai/gemini.server";
import { readRuntimeEnvironment, firstRuntimeString } from "@/lib/runtime-env.server";
import { researchSources } from "./redaction-center/research.server";
import { ACADEMIC_PROMPT_GUIDELINES } from "./redaction-center/academic-prompts";
import { writerActionDirective, type WriterAction } from "./writer-action-directives";

interface Attachment {
  name: string;
  type: "text" | "pdf" | "image" | "other";
  content: string;
  mediaType?: string;
}

interface RequestPayload {
  action?: WriterAction;
  text?: string;
  attachments?: Attachment[];
  phase?: string;
  surface?: "writer";
  generationId?: string;
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
  documentContext?: string;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

/** Secours Groq indépendant, activé uniquement si Gemini échoue avant tout fragment. */
async function* writerAIStream(contents: GeminiContent[], system: string, signal?: AbortSignal, maxOutputTokens = 8192): AsyncGenerator<string, void, unknown> {
  let emitted = false;
  try {
    for await (const chunk of geminiStream(contents, system, signal, {
      grounding: false, preferDirect: true, maxOutputTokens,
      ...(maxOutputTokens === 4096 ? { temperature: null, models: ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"], retryRateLimit: false } : {}),
    })) { emitted = true; yield chunk; }
    return;
  } catch (error) {
    if (signal?.aborted || emitted) throw error;
    // Tout échec du fournisseur principal déclenche le secours, pas seulement HTTP 429.
    // Une annulation utilisateur ou un flux déjà commencé ne doit jamais être rejoué ailleurs.
  }
  const runtime = await readRuntimeEnvironment();
  const key = firstRuntimeString(runtime, ["GROQ_API_KEY"]);
  if (!key) throw new GeminiError("Gemini est indisponible et le secours Groq n'est pas configuré. Ajoutez le secret GROQ_API_KEY dans Cloudflare.", 503);
  const messages: Array<Record<string, unknown>> = [];
  if (system) messages.push({ role: "system", content: system });
  for (const item of contents) {
    const parts = item.parts.map(part => "text" in part
      ? { type: "text", text: part.text }
      : { type: "image_url", image_url: { url: "data:" + part.inline_data.mime_type + ";base64," + part.inline_data.data } });
    const firstPart = parts[0];
    const content = parts.length === 1 && firstPart?.type === "text" ? firstPart.text : parts;
    messages.push({ role: item.role === "model" ? "assistant" : "user", content });
  }
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ model: "openai/gpt-oss-20b", messages, stream: true, max_completion_tokens: maxOutputTokens }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new GeminiError("Le secours Groq a échoué (HTTP " + response.status + "). " + detail.slice(0, 300), response.status);
  }
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
  try {
    while (true) {
      const result = await reader.read(); if (result.done) break;
      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split("\n"); buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim(); if (!payload || payload === "[DONE]") continue;
        const event = JSON.parse(payload); const delta = event?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta) yield delta;
      }
    }
  } finally { reader.releaseLock(); }
}

export async function handleWriterStream(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Méthode non autorisée", { status: 405 });
  }

  // Comportement historique BERSA (avant le 4 décembre) :
  // la rédaction Gemini ne dépend pas d'une session Supabase valide.
  // L'authentification de l'application reste gérée par ses autres routes.
  // La clé Gemini reste exclusivement côté serveur.
  
  let data: RequestPayload;
  try {
    data = await request.json();
  } catch {
    return new Response("Corps JSON invalide.", { status: 400 });
  }

  if (data.phase === "chat") {
    return new Response(JSON.stringify({
      error: "Le moteur autonome BERSA AI n'est pas encore déployé. Aucun fournisseur IA externe n'est utilisé pour cette fonctionnalité.",
      code: "BERSA_LOCAL_ENGINE_NOT_READY",
    }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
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

  if (data.phase === "google-research") {
    let metadata: GeminiGroundingMetadata | undefined;
    let groundedText = '';
    const legal = /droit|jurid|loi|code pénal|constitution|jurisprudence|tribunal|cour|cpi|ohada/i.test(data.text ?? "");
    const authorityRules = legal
      ? "Priorité aux textes officiels et bases juridiques institutionnelles du pays concerné, Journal officiel, juridictions nationales, OHADA, ONU et Cour pénale internationale. Pour chaque auteur doctrinal, vérifie que son nom correspond réellement au titre et à une publication identifiable ; ne propose aucun auteur non confirmé."
      : "Priorité aux sites officiels des ministères, administrations, universités, organismes publics, organisations internationales et éditeurs scientifiques reconnus. Écarte les blogs non sourcés et les pages commerciales.";
    const prompt = [
      "Recherche documentaire web approfondie pour préparer un document.",
      "Sujet et contexte : " + data.text,
      authorityRules,
      "Utilise Google Search. Recherche les sources primaires, textes, décisions, rapports et publications les plus pertinents. Ne fabrique aucun auteur, titre, date, numéro, DOI ou URL. Les liens retournés doivent provenir des métadonnées de pages réellement trouvées.",
      "Vérifie les auteurs doctrinaux directement dans les pages sources, catalogues universitaires ou notices d'éditeurs. Réponds exclusivement par un tableau JSON : [{\"author\":\"nom confirmé\",\"title\":\"titre exact\",\"year\":\"année si disponible\",\"url\":\"URL exacte d'une source retournée\",\"type\":\"livre|article|rapport|texte officiel|jurisprudence\"}]. N'inclus un auteur que si la page consultée confirme son lien avec le titre. Si aucun auteur n'est confirmé, renvoie []."
    ].join("\n");
    try {
      for await (const _chunk of geminiStream(
        [{ role: "user", parts: [{ text: prompt }] }],
        "Tu es documentaliste universitaire. Tu recherches des sources réelles et prioritaires.",
        request.signal,
        { grounding: true, groundingFallback: false, onGrounding: value => { metadata = value; } }
      )) { groundedText += _chunk; }
    } catch { /* Google Search may be unavailable; Crossref remains usable. */ }

    let verifiedPublications: Array<{ author?: unknown; title?: unknown; year?: unknown; url?: unknown; type?: unknown }> = [];
    try {
      const start = groundedText.indexOf('[');
      const end = groundedText.lastIndexOf(']');
      if (start >= 0 && end > start) {
        const parsed: unknown = JSON.parse(groundedText.slice(start, end + 1));
        if (Array.isArray(parsed)) verifiedPublications = parsed;
      }
    } catch { /* Never trust malformed model output as a reference. */ }

    const results = (metadata?.groundingChunks ?? [])
      .map(chunk => chunk.web)
      .filter((web): web is { uri: string; title?: string; domain?: string } => Boolean(web?.uri && /^https?:\/\//i.test(web.uri)))
      .map(web => ({
        title: web.title || web.domain || web.uri,
        authors: "",
        year: "",
        publisher: web.domain || "",
        url: web.uri,
        type: "web",
        origin: "google" as const,
        domain: web.domain || ""
      }));
    const groundedUrls = new Set(results.map(source => source.url));
    const authorRecords = verifiedPublications
      .filter(item => typeof item.author === "string" && item.author.trim() && typeof item.title === "string" && item.title.trim() && typeof item.url === "string" && groundedUrls.has(item.url))
      .map(item => {
        const source = results.find(result => result.url === item.url);
        return {
          title: item.title as string,
          authors: item.author as string,
          year: typeof item.year === "string" ? item.year : "",
          publisher: source?.publisher ?? "",
          url: item.url as string,
          domain: source?.domain ?? "",
          type: typeof item.type === "string" ? item.type : "web-publication",
          origin: "google" as const
        };
      });
    for (const authorRecord of authorRecords) {
      const existingIndex = results.findIndex(source => source.url === authorRecord.url);
      if (existingIndex >= 0) results[existingIndex] = authorRecord;
    }
    const queries = (metadata?.webSearchQueries ?? []).map((query, index) => ({
      title: "Recherche Google : " + query,
      authors: "",
      year: "",
      publisher: "Google Search",
      url: "https://www.google.com/search?q=" + encodeURIComponent(query),
      type: "search-query",
      origin: "google-query" as const,
      domain: "google.com",
      ...(index === 0 && metadata?.searchEntryPoint?.renderedContent
        ? { searchEntryPointHtml: metadata.searchEntryPoint.renderedContent }
        : {})
    }));
    return new Response(JSON.stringify([...queries, ...results]), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  // Gemini is independent from the subscription/quota database.
  // Keep Supabase authentication above, but never block generation on quota RPCs.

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
    const isWriterSurface = data.surface === "writer";
    const action = data.action ?? "generate";
    const isAcademicAction = !isWriterSurface || action === "generate" || action === "write" || action === "academic";
    const referenceSources = isWriterSurface && action === "references" ? await researchSources(data.text, request.signal) : [];
    const legacyPromptDirectives = `DIRECTIVES GÉNÉRALES :
- Style académique soutenu, rigoureux, sans emphase publicitaire.
- Ne jamais insérer « Berceau du Savoir » ni de mention de plateforme dans le corps du texte.
- Répondre directement sans formule introductive d'assistant.
- N'attribue une idée à un auteur et ne produis une citation bibliographique que si l'auteur et la source figurent dans les documents fournis ou les notices documentaires effectivement reçues.
- N'invente jamais de nom d'auteur, titre, date, page, DOI, URL, décision, loi ou numéro de publication.
- Si aucune source vérifiable n'est disponible pour une affirmation, formule-la comme une analyse générale sans fausse attribution ; ne fabrique pas une citation pour donner une apparence scientifique.
- Les listes bibliographiques complètes se placent exclusivement dans la rubrique bibliographique finale et ne reprennent que les sources réellement citées ou fournies.`;
    const promptDirectives = isPlanPhase
      ? `DIRECTIVES POUR LE PLAN :
- Exploite en priorité les notices Crossref déjà récupérées pendant l'étape de recherche.
- Propose un plan académique équilibré, structuré et rigoureux en conformité avec les mémoires publiés.
- Détaille chaque partie avec ses chapitres, sections et sous-points utiles.
- N'inclus aucune bibliographie ni liste de références dans le plan.`
      : isWriterSurface
        ? `ACTION À EXÉCUTER : ${action}
${writerActionDirective(action)}

RÈGLES DE FIABILITÉ :
- Ne jamais insérer « Berceau du Savoir » ni une mention de plateforme dans le corps du texte.
- Répondre directement, sans formule introductive d'assistant.
- Ne jamais inventer un fait, un auteur, un titre, une date, une page, un DOI, une URL, une décision, une loi ou un numéro de publication.
- Ne produire une citation bibliographique que si la source figure dans les documents fournis ou dans les notices documentaires effectivement reçues.
- Si une information manque, le signaler clairement au lieu de la fabriquer.`
        : legacyPromptDirectives;

    const systemPrompt = isPlanPhase
      ? "Tu es un architecte documentaire expert. Tu produis UNIQUEMENT les intitulés hiérarchisés du plan, sans paragraphe explicatif. La structure est déterminée par le genre exact, le prompt maître spécialisé, le guide officiel et le plan validé par l'utilisateur. N'impose aucun nombre universel de parties ou de chapitres. Ne crée aucune rubrique qui ne sert pas le document."
      : !isWriterSurface || isAcademicAction
        ? "Tu es un chercheur universitaire chevronné. Tu rédiges avec une très haute tenue scientifique, des analyses développées et approfondies, sans formule creuse ni salutation."
        : action === "cv"
          ? "Tu es un conseiller professionnel spécialisé dans les CV. Tu structures les informations avec clarté et n'inventes jamais d'expérience, diplôme, compétence ou résultat."
          : "Tu es un éditeur professionnel. Tu exécutes exactement l'action demandée, préserves le sens et la structure utiles, et n'ajoutes aucun commentaire inutile.";

    const planPrompt = `CONSIGNES COURTES POUR LE PLAN :
- Construis un plan universitaire complet, cohérent et adapté au type de document et à la discipline.
- Garde une hiérarchie claire : introduction, parties ou chapitres, sections, paragraphes et sous-points utiles.
- Pour un mémoire, adapte le nombre et l'architecture des chapitres au guide officiel, au prompt maître spécialisé, à la discipline et au plan expressément demandé ; ne présume jamais deux ou trois chapitres.
- Utilise les informations documentaires fournies, sans inventer de références.
- Retourne uniquement les intitulés numérotés, sans explications ni bibliographie.

Demande :
${data.text}`;
    const writerPrompt = `${isAcademicAction ? ACADEMIC_PROMPT_GUIDELINES + "\n\n" : ""}${promptDirectives}

${isWriterSurface && action === "references" ? "Utilise exclusivement les notices Crossref jointes au contexte documentaire. Si aucune notice vérifiable n'est disponible, indique-le et ne fabrique aucune référence." : ""}

Demande :
${data.text}`;
    const legacyPrompt = `${ACADEMIC_PROMPT_GUIDELINES}

${legacyPromptDirectives}

Demande :
${data.text}`;
    const userPrompt = isPlanPhase ? planPrompt : isWriterSurface ? writerPrompt : legacyPrompt;

    const parts: GeminiPart[] = [];
    if (data.documentContext?.trim()) {
      parts.push({ text: "CONTEXTE DU DOCUMENT ACTUEL (référence à respecter, ne pas réécrire intégralement sauf demande) :\\n" + data.documentContext.slice(0, 12000) });
    }
    parts.push({ text: userPrompt });
    if (isWriterSurface && action === "references") {
      parts.push({ text: "NOTICES BIBLIOGRAPHIQUES CROSSREF (métadonnées, pas preuve de lecture du texte intégral) :\n" + JSON.stringify(referenceSources) });
    }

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

    const priorMessages: GeminiContent[] = (data.messages ?? [])
      .filter(message => (message.role === "user" || message.role === "assistant") && typeof message.content === "string" && message.content.trim())
      .slice(-10)
      .map(message => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content.slice(0, 12000) }],
      }));
    const contents: GeminiContent[] = [...priorMessages, { role: "user", parts }];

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
          emit({ type: "quota", unlimited: true });

          // Google Search reste exécuté dans l'étape dédiée « google-research » en arrière-plan.
          // Le plan utilise le flux Gemini direct pour ne pas attendre une seconde recherche.
          for await (const chunk of writerAIStream(contents, systemPrompt, request.signal, isPlanPhase ? 4096 : 8192)) {
            // Un seul événement par fragment : le client accepte delta et chunk,
            // mais les deux événements provoquaient une insertion en double.
            emit({ type: "delta", text: chunk });
          }
          emit({ type: "done" });
        } catch (err: unknown) {
          // Les détails techniques restent dans les journaux serveur ; ne jamais exposer
          // les erreurs ou quotas d'un fournisseur dans l'interface utilisateur.
          console.error("[BERSA writer] Tous les moteurs de génération ont échoué.", err);
          emit({
            type: "error",
            message: "Le service de rédaction est momentanément indisponible. Vos contenus sauvegardés sont conservés ; vous pourrez reprendre ultérieurement.",
          });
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
          
