export type BersaConversationCursor = { updatedAt: string; id: string };

export type BersaConversation = {
  id: string;
  title: string;
  payload: unknown;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export class BersaConversationConflictError extends Error {
  constructor() {
    super("La conversation est introuvable ou a été modifiée.");
    this.name = "BersaConversationConflictError";
  }
}

type ConversationRow = {
  id: string;
  user_id: string;
  title: string;
  payload: unknown;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type RepositoryOptions = {
  supabaseUrl: string;
  publishableKey: string;
  accessToken: string;
  userId: string;
  fetcher?: typeof fetch;
};

const TABLE_PATH = "/rest/v1/bersa_ai_conversations";
const MAX_PAYLOAD_BYTES = 262_144;
const MAX_TITLE_LENGTH = 300;
const MAX_ID_LENGTH = 128;
const SELECT_COLUMNS = "id,title,payload,revision,created_at,updated_at,deleted_at";

function requireString(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > maximum) {
    throw new TypeError("Champ de conversation invalide : " + field);
  }
  return value;
}

function validateId(value: unknown): string {
  const id = requireString(value, "id", MAX_ID_LENGTH);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new TypeError("Identifiant de conversation invalide.");
  }
  return id;
}

function validateTitle(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_TITLE_LENGTH) {
    throw new TypeError("Champ de conversation invalide : title");
  }
  return value;
}

function serializePayload(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  if (typeof serialized !== "string") throw new TypeError("Contenu de conversation invalide.");
  if (new TextEncoder().encode(serialized).byteLength > MAX_PAYLOAD_BYTES) {
    throw new RangeError("La conversation dépasse la taille maximale autorisée.");
  }
  return serialized;
}

function mapRow(row: ConversationRow): BersaConversation {
  if (!row || typeof row.id !== "string" || typeof row.title !== "string"
    || !Number.isSafeInteger(row.revision) || row.revision < 1
    || typeof row.created_at !== "string" || typeof row.updated_at !== "string") {
    throw new Error("La conversation stockée est invalide.");
  }
  return {
    id: row.id,
    title: row.title,
    payload: row.payload,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export function createBersaSupabaseConversationRepository(options: RepositoryOptions) {
  const fetcher = options.fetcher ?? fetch;
  const userId = requireString(options.userId, "userId", 256);
  const baseUrl = new URL(TABLE_PATH, options.supabaseUrl).toString();

  async function request<T>(
    query: URLSearchParams,
    method: "GET" | "POST" | "PATCH" | "DELETE",
    body?: unknown,
  ): Promise<T> {
    const url = new URL(baseUrl);
    url.search = query.toString();
    const headers = new Headers({
      apikey: options.publishableKey,
      authorization: "Bearer " + options.accessToken,
      accept: "application/json",
    });
    if (body !== undefined) headers.set("content-type", "application/json");
    if (method === "POST" || method === "PATCH" || method === "DELETE") {
      headers.set("prefer", "return=representation");
    }
    let response: Response;
    try {
      response = await fetcher(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
      });
    } catch {
      throw new Error("Stockage Supabase des conversations indisponible.");
    }
    if (response.status === 409) throw new BersaConversationConflictError();
    if (!response.ok) {
      let message = "Stockage Supabase des conversations indisponible.";
      try {
        const errorBody = await response.json() as { message?: unknown; details?: unknown };
        if (typeof errorBody.message === "string") message = errorBody.message;
        else if (typeof errorBody.details === "string") message = errorBody.details;
      } catch {}
      throw new Error(message);
    }
    if (response.status === 204) return [] as T;
    try {
      return await response.json() as T;
    } catch {
      throw new Error("Réponse Supabase des conversations invalide.");
    }
  }

  function ownerQuery(id?: string): URLSearchParams {
    const query = new URLSearchParams({ select: SELECT_COLUMNS, user_id: "eq." + userId });
    if (id) query.set("id", "eq." + validateId(id));
    return query;
  }

  async function getRow(id: string): Promise<ConversationRow | null> {
    const query = ownerQuery(id);
    query.set("limit", "1");
    const rows = await request<ConversationRow[]>(query, "GET");
    return rows[0] ?? null;
  }

  return {
    async list(options: { limit?: number; cursor?: BersaConversationCursor } = {}) {
      const limit = Number.isInteger(options.limit)
        ? Math.min(50, Math.max(1, options.limit as number))
        : 20;
      const query = ownerQuery();
      query.set("order", "updated_at.desc,id.desc");
      query.set("limit", String(limit));
      if (options.cursor) {
        const updatedAt = requireString(options.cursor.updatedAt, "cursor.updatedAt", 64);
        const cursorId = validateId(options.cursor.id);
        query.set("or", "(updated_at.lt." + updatedAt + ",and(updated_at.eq." + updatedAt + ",id.lt." + cursorId + "))");
      }
      const rows = await request<ConversationRow[]>(query, "GET");
      const last = rows.length === limit ? rows[rows.length - 1] : undefined;
      return {
        items: rows.map(mapRow),
        nextCursor: last ? { updatedAt: last.updated_at, id: last.id } : null,
      };
    },

    async listDeleted(options: { limit?: number; cursor?: BersaConversationCursor } = {}) {
      const limit = Number.isInteger(options.limit)
        ? Math.min(50, Math.max(1, options.limit as number))
        : 20;
      const query = ownerQuery();
      query.set("deleted_at", "not.is.null");
      query.set("order", "updated_at.desc,id.desc");
      query.set("limit", String(limit));
      if (options.cursor) {
        const updatedAt = requireString(options.cursor.updatedAt, "cursor.updatedAt", 64);
        const cursorId = validateId(options.cursor.id);
        query.set("or", "(updated_at.lt." + updatedAt + ",and(updated_at.eq." + updatedAt + ",id.lt." + cursorId + "))");
      }
      const rows = await request<ConversationRow[]>(query, "GET");
      const last = rows.length === limit ? rows[rows.length - 1] : undefined;
      return {
        items: rows.map(mapRow),
        nextCursor: last ? { updatedAt: last.updated_at, id: last.id } : null,
      };
    },

    async get(id: string) {
      const row = await getRow(id);
      return row && !row.deleted_at ? mapRow(row) : null;
    },

    async create(input: { id: string; title?: string; payload: unknown }) {
      const id = validateId(input.id);
      const title = input.title === undefined ? "" : validateTitle(input.title);
      const payload = JSON.parse(serializePayload(input.payload)) as unknown;
      const query = new URLSearchParams({ select: SELECT_COLUMNS });
      const rows = await request<ConversationRow[]>(query, "POST", {
        id, user_id: userId, title, payload, revision: 1,
      });
      if (!rows[0]) throw new BersaConversationConflictError();
      return mapRow(rows[0]);
    },

    async update(input: { id: string; expectedRevision: number; title: string; payload: unknown }) {
      const id = validateId(input.id);
      const title = validateTitle(input.title);
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) {
        throw new TypeError("Révision de conversation invalide.");
      }
      const payload = JSON.parse(serializePayload(input.payload)) as unknown;
      const query = ownerQuery(id);
      query.set("revision", "eq." + input.expectedRevision);
      query.set("deleted_at", "is.null");
      const rows = await request<ConversationRow[]>(query, "PATCH", {
        title,
        payload,
        revision: input.expectedRevision + 1,
        updated_at: new Date().toISOString(),
      });
      if (!rows[0]) throw new BersaConversationConflictError();
      return mapRow(rows[0]);
    },

    async delete(id: string) {
      const existing = await getRow(id);
      if (!existing) return false;
      if (existing.deleted_at) return true;
      const query = ownerQuery(id);
      query.set("revision", "eq." + existing.revision);
      query.set("deleted_at", "is.null");
      const rows = await request<ConversationRow[]>(query, "PATCH", {
        deleted_at: new Date().toISOString(),
        revision: existing.revision + 1,
        updated_at: new Date().toISOString(),
      });
      return rows.length > 0;
    },

    async restore(id: string) {
      const existing = await getRow(id);
      if (!existing || !existing.deleted_at) throw new BersaConversationConflictError();
      const query = ownerQuery(id);
      query.set("revision", "eq." + existing.revision);
      query.set("deleted_at", "not.is.null");
      const rows = await request<ConversationRow[]>(query, "PATCH", {
        deleted_at: null,
        revision: existing.revision + 1,
        updated_at: new Date().toISOString(),
      });
      if (!rows[0]) throw new BersaConversationConflictError();
      return mapRow(rows[0]);
    },

    async permanentlyDelete(id: string) {
      const query = ownerQuery(id);
      query.set("deleted_at", "not.is.null");
      const rows = await request<ConversationRow[]>(query, "DELETE");
      return rows.length > 0;
    },
  };
}
