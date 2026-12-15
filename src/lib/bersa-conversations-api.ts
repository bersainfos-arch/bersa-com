import { authenticateBersaWorkerRequest } from "./bersa-worker-auth";
import {
  BersaConversationConflictError,
  createBersaConversationRepository,
  type BersaD1Database,
} from "./bersa-conversation-repository";

type ConversationEnvironment = {
  BERSA_CONVERSATIONS_DB?: unknown;
  SUPABASE_URL?: unknown;
  VITE_SUPABASE_URL?: unknown;
  SUPABASE_PUBLISHABLE_KEY?: unknown;
  SUPABASE_ANON_KEY?: unknown;
  VITE_SUPABASE_PUBLISHABLE_KEY?: unknown;
  VITE_SUPABASE_ANON_KEY?: unknown;
};

const COLLECTION_PATH = "/api/bersa-ai/conversations";
const MAX_REQUEST_BYTES = 270_000;

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...Object.fromEntries(new Headers(extraHeaders).entries()) },
  });
}

async function readJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_REQUEST_BYTES) throw new RangeError("payload-too-large");
  if (!request.body) throw new TypeError("invalid-json");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new RangeError("payload-too-large");
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new TypeError("invalid-json");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Authenticated D1 conversation API. The owner ID is always obtained from
 * the verified Auth response and is never read from the request payload.
 */
export async function handleBersaConversations(
  request: Request,
  environment: ConversationEnvironment,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== COLLECTION_PATH && !url.pathname.startsWith(COLLECTION_PATH + "/")) {
    return json({ error: "Ressource introuvable." }, 404);
  }
  if (!["GET", "POST", "PUT", "DELETE"].includes(request.method)) {
    return json({ error: "Méthode non autorisée." }, 405);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "Origine de requête non autorisée." }, 403);

  const authentication = await authenticateBersaWorkerRequest(request, environment, fetcher);
  if (!authentication.authenticated) {
    const unavailable = authentication.reason === "unavailable";
    return json(
      { error: unavailable ? "La vérification de votre session est momentanément indisponible." : "Connectez-vous pour accéder à vos conversations." },
      unavailable ? 503 : 401,
    );
  }

  const database = environment.BERSA_CONVERSATIONS_DB as BersaD1Database | undefined;
  if (!database || typeof database.prepare !== "function") {
    return json({ error: "Le stockage des conversations BERSA n'est pas encore configuré." }, 503);
  }
  const repository = createBersaConversationRepository(database);
  const suffix = url.pathname.slice(COLLECTION_PATH.length);

  try {
    if (suffix === "/trash" && request.method === "GET") {
      const rawLimit = url.searchParams.get("limit");
      const limit = rawLimit === null ? 50 : Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        return json({ error: "Limite de pagination invalide." }, 400);
      }
      const rawCursor = url.searchParams.get("cursor");
      let cursor: { updatedAt: string; id: string } | undefined;
      if (rawCursor) {
        try {
          const parsed = JSON.parse(rawCursor) as unknown;
          if (!isRecord(parsed) || typeof parsed["updatedAt"] !== "string" || typeof parsed["id"] !== "string" ||
              !parsed["updatedAt"].trim() || !parsed["id"].trim()) {
            return json({ error: "Curseur de corbeille invalide." }, 400);
          }
          cursor = { updatedAt: parsed["updatedAt"], id: parsed["id"] };
        } catch {
          return json({ error: "Curseur de corbeille invalide." }, 400);
        }
      }
      return json(await repository.listDeleted(authentication.identity.userId, { limit, ...(cursor ? { cursor } : {}) }));
    }
    let id = "";
    let action = "";
    try {
      const parts = suffix.split("/").filter(Boolean);
      id = parts[0] ? decodeURIComponent(parts[0]) : "";
      action = parts[1] ?? "";
    } catch { return json({ error: "Identifiant de conversation invalide." }, 400); }
    if (!id && !["GET", "POST"].includes(request.method)) return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, POST" });
    if (id && !(action === "restore" ? request.method === "POST" : action === "permanent" ? request.method === "DELETE" : !action && ["GET", "PUT", "DELETE"].includes(request.method))) return json({ error: "Méthode non autorisée." }, 405, { Allow: "GET, PUT, DELETE" });
    if (!id && request.method === "GET") {
      const rawLimit = url.searchParams.get("limit");
      const limit = rawLimit === null ? undefined : Number(rawLimit);
      if (limit !== undefined && !Number.isInteger(limit)) return json({ error: "Limite de pagination invalide." }, 400);
      const rawCursor = url.searchParams.get("cursor");
      let cursor: { updatedAt: string; id: string } | undefined;
      if (rawCursor) {
        try {
          const parsed = JSON.parse(rawCursor) as unknown;
          if (!isRecord(parsed) || typeof parsed["updatedAt"] !== "string" || typeof parsed["id"] !== "string") {
            return json({ error: "Curseur de pagination invalide." }, 400);
          }
          cursor = { updatedAt: parsed["updatedAt"], id: parsed["id"] };
        } catch {
          return json({ error: "Curseur de pagination invalide." }, 400);
        }
      }
      return json(await repository.list(authentication.identity.userId, { ...(limit !== undefined ? { limit } : {}), ...(cursor ? { cursor } : {}) }));
    }

    if (!id && request.method === "POST") {
      let body: unknown;
      try { body = await readJson(request); }
      catch (error) {
        if (error instanceof RangeError) return json({ error: "La conversation dépasse la taille maximale autorisée." }, 413);
        return json({ error: "Contenu de conversation invalide." }, 400);
      }
      if (!isRecord(body) || "ownerId" in body || "owner_id" in body ||
          typeof body["id"] !== "string" || !("payload" in body) ||
          (body["title"] !== undefined && typeof body["title"] !== "string")) {
        return json({ error: "Données de création invalides." }, 400);
      }
      const conversation = await repository.create(authentication.identity.userId, {
        id: body["id"],
        ...(typeof body["title"] === "string" ? { title: body["title"] } : {}),
        payload: body["payload"],
      });
      return json({ conversation }, 201);
    }

    if (!id || id.includes("/")) return json({ error: "Conversation introuvable." }, 404);
    if (action === "restore" && request.method === "POST") {
      const conversation = await repository.restore(authentication.identity.userId, id);
      return json({ conversation, restored: true });
    }
    if (action === "permanent" && request.method === "DELETE") {
      const deleted = await repository.permanentlyDelete(authentication.identity.userId, id);
      return deleted ? json({ deleted: true, permanent: true }) : json({ error: "Élément introuvable dans la corbeille." }, 404);
    }
    if (action) return json({ error: "Action de corbeille non autorisée." }, 405);
    if (request.method === "GET") {
      const conversation = await repository.get(authentication.identity.userId, id);
      return conversation ? json({ conversation }) : json({ error: "Conversation introuvable." }, 404);
    }
    if (request.method === "DELETE") {
      const deleted = await repository.delete(authentication.identity.userId, id);
      return deleted ? json({ deleted: true }) : json({ error: "Conversation introuvable." }, 404);
    }

    let body: unknown;
    try { body = await readJson(request); }
    catch (error) {
      if (error instanceof RangeError) return json({ error: "La conversation dépasse la taille maximale autorisée." }, 413);
      return json({ error: "Contenu de conversation invalide." }, 400);
    }
    if (!isRecord(body) || "ownerId" in body || "owner_id" in body ||
        !Number.isSafeInteger(body["expectedRevision"]) || typeof body["title"] !== "string" ||
        !("payload" in body)) {
      return json({ error: "Données de modification invalides." }, 400);
    }
    const conversation = await repository.update(authentication.identity.userId, {
      id,
      expectedRevision: body["expectedRevision"] as number,
      title: body["title"],
      payload: body["payload"],
    });
    return json({ conversation });
  } catch (error) {
    if (error instanceof BersaConversationConflictError) return json({ error: error.message }, 409);
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "Le service de conversations est momentanément indisponible." }, 503);
  }
}
