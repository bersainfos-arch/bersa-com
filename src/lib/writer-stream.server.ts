import { geminiStream, type GeminiPart, type GeminiContent, type GeminiGroundingMetadata } from "@/lib/ai/gemini.server";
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
  generationId?: string;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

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

  if (!data.text?.trim()) {
    return new Response("Veuillez fournir un sujet ou des consignes.", { status: 400 });
  }
  if (data.text.length > 30000) {
    return new Response("La demande dépasse la taille maximale autorisée.", { status: 413 });
  }

  if (data.phase === "research") {
    try {
      const [crossref, google] = await Promise.all([
        researchSources(data.text, request.signal),
        (async () => {
          let metadata: GeminiGroundingMetadata | undefined;
          const legal = /droit|jurid|loi|code pénal|constitution|jurisprudence|tribunal|cour|cpi|ohada/i.test(data.text ?? "");
          const authorityRules = legal
            ? "Priorité absolue aux textes officiels et bases juridiques institutionnelles : Journal officiel et institutions publiques du pays concerné, juridictions nationales, OHADA, ONU, Cour pénale internationale et organisations intergouvernementales compétentes. Pour chaque auteur doctrinal, vérifier que le nom correspond réellement au titre et à une publication identifiable ; ne proposer aucun auteur non confirmé."
            : "Priorité aux sites officiels des ministères, administrations, universités, organismes publics, organisations internationales et éditeurs scientifiques reconnus. Écarter les blogs non sourcés et les pages commerciales.";
          const prompt = [
            "Recherche documentaire web approfondie pour préparer un document.",
            "Sujet et contexte : " + data.text,
            authorityRules,
            "Utilise Google Search. Recherche les sources primaires, textes, décisions, rapports et publications les plus pertinents. Ne fabrique aucun auteur, titre, date, numéro, DOI ou URL. Les liens retournés doivent être les pages réellement trouvées.",
            "Réponds brièvement en identifiant les thèmes de recherche ; les liens seront récupérés depuis les métadonnées officielles de grounding."
          ].join("\n");
          try {
            for await (const _chunk of geminiStream(
              [{ role: "user", parts: [{ text: prompt }] }],
              "Tu es documentaliste universitaire. Tu recherches des sources réelles et prioritaires.",
              request.signal,
              { grounding: true, onGrounding: value => { metadata = value; } }
            )) { /* consume the grounded search response */ }
          } catch { /* Crossref remains available if Google Search is unavailable. */ }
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
          const queries = (metadata?.webSearchQueries ?? []).map(query => ({
            title: "Recherche Google : " + query,
            authors: "",
            year: "",
            publisher: "Google Search",
            url: "https://www.google.com/search?q=" + encodeURIComponent(query),
            type: "search-query",
            origin: "google-query" as const,
            domain: "google.com"
          }));
          return [...queries, ...results];
        })()
      ]);
      const unique = new Map<string, typeof crossref[number] | (typeof google)[number]>();
      for (const source of [...google, ...crossref]) {
        if (!unique.has(source.url)) unique.set(source.url, source);
      }
      return new Response(JSON.stringify([...unique.values()]), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    } catch {
      return new Response("La recherche documentaire est momentanément indisponible.", { status: 502 });
    }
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
    const promptDirectives = isPlanPhase
      ? `DIRECTIVES POUR LE PLAN :
- Exploite en priorité les notices Crossref déjà récupérées pendant l'étape de recherche.
- Propose un plan académique équilibré, structuré et rigoureux en conformité avec les mémoires publiés.
- Détailler chaque partie avec ses chapitres, sections et sous-points.
- N'inclus aucune bibliographie ni liste de références dans le plan.`
      : `DIRECTIVES GÉNÉRALES :
- Style académique soutenu, rigoureux, sans emphase publicitaire.
- Ne jamais insérer « Berceau du Savoir » ni de mention de plateforme dans le corps du texte.
- Répondre directement sans formule introductive d'assistant.
- N'attribue une idée à un auteur et ne produis une citation bibliographique que si l'auteur et la source figurent dans les documents fournis ou les notices documentaires effectivement reçues.
- N'invente jamais de nom d'auteur, titre, date, page, DOI, URL, décision, loi ou numéro de publication.
- Si aucune source vérifiable n'est disponible pour une affirmation, formule-la comme une analyse générale sans fausse attribution ; ne fabrique pas une citation pour donner une apparence scientifique.
- Les listes bibliographiques complètes se placent exclusivement dans la rubrique bibliographique finale et ne reprennent que les sources réellement citées ou fournies.`;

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
          emit({ type: "quota", unlimited: true });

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
          
