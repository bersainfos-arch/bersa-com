/**
 * BERSA D1 conversation repository.
 *
 * This module is deliberately not wired to a Worker route until a real
 * BERSA_CONVERSATIONS_DB binding is provisioned. Callers MUST pass only the
 * userId returned by authenticateBersaWorkerRequest(), never a body ownerId.
 */
export type BersaD1Row = {
  id: string;
  owner_id: string;
  title: string;
  payload_json: string;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
};

export type BersaConversation = {
  id: string;
  title: string;
  payload: unknown;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type BersaConversationCursor = { updatedAt: string; id: string };

export interface BersaD1Statement {
  bind(...values: unknown[]): BersaD1Statement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[]; success?: boolean }>;
}

export interface BersaD1Database {
  prepare(query: string): BersaD1Statement;
}

export class BersaConversationConflictError extends Error {
  constructor() {
    super("La conversation est introuvable ou a été modifiée.");
    this.name = "BersaConversationConflictError";
  }
}

const MAX_PAYLOAD_BYTES = 262_144;
const MAX_TITLE_LENGTH = 300;
const MAX_ID_LENGTH = 128;

function requireBoundedString(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maximum) {
    throw new TypeError("Champ de conversation invalide : " + field);
  }
  return value;
}

function mapRow(row: BersaD1Row): BersaConversation {
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    throw new Error("La conversation stockée contient un JSON invalide.");
  }
  return {
    id: row.id,
    title: row.title,
    payload,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

function serializePayload(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  if (typeof serialized !== "string") throw new TypeError("Contenu de conversation invalide.");
  if (new TextEncoder().encode(serialized).byteLength > MAX_PAYLOAD_BYTES) {
    throw new RangeError("La conversation dépasse la taille maximale autorisée.");
  }
  return serialized;
}

function validateTitle(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_TITLE_LENGTH) {
    throw new TypeError("Champ de conversation invalide : title");
  }
  return value;
}

function validateOwner(ownerId: string): string {
  return requireBoundedString(ownerId, "ownerId", 256);
}

export function createBersaConversationRepository(database: BersaD1Database) {
  return {
    async list(ownerId: string, options: { limit?: number; cursor?: BersaConversationCursor } = {}) {
      const owner = validateOwner(ownerId);
      const limit = Number.isInteger(options.limit) ? Math.min(50, Math.max(1, options.limit as number)) : 20;
      let statement: BersaD1Statement;
      if (options.cursor) {
        const cursorUpdatedAt = requireBoundedString(options.cursor.updatedAt, "cursor.updatedAt", 64);
        const cursorId = requireBoundedString(options.cursor.id, "cursor.id", MAX_ID_LENGTH);
        statement = database.prepare(
          "SELECT id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at FROM bersa_conversations WHERE owner_id = ? AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?",
        ).bind(owner, cursorUpdatedAt, cursorUpdatedAt, cursorId, limit);
      } else {
        statement = database.prepare(
          "SELECT id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at FROM bersa_conversations WHERE owner_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?",
        ).bind(owner, limit);
      }
      const result = await statement.all<BersaD1Row>();
      const rows = result.results ?? [];
      const items = rows.map(mapRow);
      const last = rows.length === limit ? rows[rows.length - 1] : undefined;
      return {
        items,
        nextCursor: last ? { updatedAt: last.updated_at, id: last.id } : null,
      };
    },


    async listDeleted(ownerId: string, options: { limit?: number; cursor?: BersaConversationCursor } = {}) {
      const owner = validateOwner(ownerId);
      const limit = Number.isInteger(options.limit) ? Math.min(50, Math.max(1, options.limit as number)) : 20;
      const cursor = options.cursor;
      const statement = cursor
        ? database.prepare("SELECT id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at FROM bersa_conversations WHERE owner_id = ? AND deleted_at IS NOT NULL AND (updated_at < ? OR (updated_at = ? AND id < ?)) ORDER BY updated_at DESC, id DESC LIMIT ?").bind(owner, requireBoundedString(cursor.updatedAt, "cursor.updatedAt", 64), cursor.updatedAt, requireBoundedString(cursor.id, "cursor.id", MAX_ID_LENGTH), limit)
        : database.prepare("SELECT id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at FROM bersa_conversations WHERE owner_id = ? AND deleted_at IS NOT NULL ORDER BY updated_at DESC, id DESC LIMIT ?").bind(owner, limit);
      const result = await statement.all<BersaD1Row>();
      const rows = result.results ?? [];
      const last = rows.length === limit ? rows[rows.length - 1] : undefined;
      return { items: rows.map(mapRow), nextCursor: last ? { updatedAt: last.updated_at, id: last.id } : null };
    },

    async restore(ownerId: string, id: string) {
      const owner = validateOwner(ownerId);
      const conversationId = requireBoundedString(id, "id", MAX_ID_LENGTH);
      const row = await database.prepare(
        "UPDATE bersa_conversations SET deleted_at = NULL, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE owner_id = ? AND id = ? AND deleted_at IS NOT NULL RETURNING id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at",
      ).bind(owner, conversationId).first<BersaD1Row>();
      if (!row) throw new BersaConversationConflictError();
      return mapRow(row);
    },

    async permanentlyDelete(ownerId: string, id: string) {
      const owner = validateOwner(ownerId);
      const conversationId = requireBoundedString(id, "id", MAX_ID_LENGTH);
      const row = await database.prepare(
        "DELETE FROM bersa_conversations WHERE owner_id = ? AND id = ? AND deleted_at IS NOT NULL RETURNING id",
      ).bind(owner, conversationId).first<{ id: string }>();
      return Boolean(row);
    },

    async get(ownerId: string, id: string) {
      const owner = validateOwner(ownerId);
      const conversationId = requireBoundedString(id, "id", MAX_ID_LENGTH);
      const row = await database.prepare(
        "SELECT id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at FROM bersa_conversations WHERE owner_id = ? AND id = ? AND deleted_at IS NULL LIMIT 1",
      ).bind(owner, conversationId).first<BersaD1Row>();
      return row ? mapRow(row) : null;
    },

    async create(ownerId: string, input: { id: string; title?: string; payload: unknown }) {
      const owner = validateOwner(ownerId);
      const id = requireBoundedString(input.id, "id", MAX_ID_LENGTH);
      const title = input.title === undefined ? "" : validateTitle(input.title);
      const payloadJson = serializePayload(input.payload);
      const row = await database.prepare(
        "INSERT INTO bersa_conversations (id, owner_id, title, payload_json) VALUES (?, ?, ?, ?) ON CONFLICT(owner_id, id) DO NOTHING RETURNING id, owner_id, title, payload_json, revision, created_at, updated_at, deleted_at",
      ).bind(id, owner, title, payloadJson).first<BersaD1Row>();
      if (!row) throw new BersaConversationConflictError();
      return mapRow(row);
    },

    async update(ownerId: string, input: { id: string; expectedRevision: number; title: string; payload: unknown }) {
      const owner = validateOwner(ownerId);
      const id = requireBoundedString(input.id, "id", MAX_ID_LENGTH);
      const title = validateTitle(input.title);
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) {
        throw new TypeError("Révision de conversation invalide.");
      }
      const payloadJson = serializePayload(input.payload);
      const row = await database.prepare(
        "UPDATE bersa_conversations SET title = ?, payload_json = ?, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE owner_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL RETURNING id, owner_id, title, payload_json, revision, created_at, updated_at",
      ).bind(title, payloadJson, owner, id, input.expectedRevision).first<BersaD1Row>();
      if (!row) throw new BersaConversationConflictError();
      return mapRow(row);
    },

    async delete(ownerId: string, id: string) {
      const owner = validateOwner(ownerId);
      const conversationId = requireBoundedString(id, "id", MAX_ID_LENGTH);
      const row = await database.prepare(
        "UPDATE bersa_conversations SET deleted_at = COALESCE(deleted_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), revision = CASE WHEN deleted_at IS NULL THEN revision + 1 ELSE revision END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE owner_id = ? AND id = ? RETURNING id",
      ).bind(owner, conversationId).first<{ id: string }>();
      return Boolean(row);
    },
  };
}
