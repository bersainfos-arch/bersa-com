/**
 * BERSA AI — private, device-local memory and document library.
 * Data is isolated by account namespace and never sent to a server.
 */
export type KnowledgeKind = "memory" | "document";
export interface KnowledgeItem {
  id: string;
  owner: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  mimeType: string;
  createdAt: number;
  updatedAt: number;
}
const DB_NAME = "bersa-ai-local-knowledge";
const DB_VERSION = 1;
const STORE = "items";
const MAX_ITEM_CHARS = 180_000;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Le stockage local sécurisé n'est pas disponible dans ce navigateur."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("owner", "owner", { unique: false });
        store.createIndex("owner_kind", ["owner", "kind"], { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Ouverture du stockage local impossible."));
  });
}

function makeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `knowledge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, resolve: (value: T) => void, reject: (reason: unknown) => void) => void): Promise<T> {
  return openDatabase().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    action(tx.objectStore(STORE), resolve, reject);
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error ?? new Error("Erreur de stockage local.")); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Opération locale annulée.")); };
  }));
}

export async function listKnowledge(owner: string): Promise<KnowledgeItem[]> {
  return transact("readonly", (store, resolve, reject) => {
    const request = store.index("owner").getAll(owner);
    request.onsuccess = () => resolve((request.result as KnowledgeItem[]).sort((a, b) => b.updatedAt - a.updatedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function saveKnowledge(owner: string, input: Pick<KnowledgeItem, "kind" | "title" | "content" | "mimeType">): Promise<KnowledgeItem> {
  const title = input.title.trim().slice(0, 180);
  const content = input.content.trim().slice(0, MAX_ITEM_CHARS);
  if (!owner.trim()) throw new Error("Espace utilisateur invalide.");
  if (!title || !content) throw new Error("Le titre et le contenu ne peuvent pas être vides.");
  const now = Date.now();
  const item: KnowledgeItem = { ...input, id: makeId(), owner, title, content, createdAt: now, updatedAt: now };
  await transact<void>("readwrite", (store, resolve, reject) => {
    const request = store.add(item);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  return item;
}

export async function deleteKnowledge(owner: string, id: string): Promise<void> {
  await transact<void>("readwrite", (store, resolve, reject) => {
    const get = store.get(id);
    get.onsuccess = () => {
      const item = get.result as KnowledgeItem | undefined;
      if (!item || item.owner !== owner) { resolve(); return; }
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    };
    get.onerror = () => reject(get.error);
  });
}

async function extractDocument(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (file.size > 15 * 1024 * 1024) throw new Error("Fichier trop volumineux : limite de 15 Mo.");
  if (/\.(txt|md|csv|json|xml|html?)$/.test(name) || file.type.startsWith("text/") || file.type === "application/json") {
    return file.text();
  }
  if (name.endsWith(".docx") || file.type.includes("wordprocessingml")) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const text = await page.getTextContent();
      pages.push(text.items.map((item) => ("str" in item ? item.str : "")).join(" "));
    }
    return pages.join("\n\n");
  }
  throw new Error("Format non pris en charge. Importez un PDF, DOCX, TXT, Markdown, CSV ou JSON.");
}

export async function importLocalDocument(owner: string, file: File): Promise<KnowledgeItem> {
  const content = (await extractDocument(file)).replace(/\u0000/g, "").trim();
  if (!content) throw new Error("Aucun texte exploitable n'a été trouvé dans ce fichier.");
  if (content.length > MAX_ITEM_CHARS) throw new Error("Le texte extrait dépasse la limite locale de 180 000 caractères.");
  return saveKnowledge(owner, {
    kind: "document",
    title: file.name,
    content,
    mimeType: file.type || "application/octet-stream",
  });
}

function normalizeTokens(value: string): string[] {
  return value.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/).filter((token) => token.length > 2);
}

export function rankKnowledge(items: KnowledgeItem[], query: string, limit = 4): KnowledgeItem[] {
  const terms = [...new Set(normalizeTokens(query))];
  if (!terms.length) return [];
  return items.map((item) => {
    const title = normalizeTokens(item.title);
    const body = normalizeTokens(item.content.slice(0, 50_000));
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 5;
      score += Math.min(3, body.filter((token) => token === term).length);
    }
    return { item, score };
  }).filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt)
    .slice(0, limit).map((entry) => entry.item);
}

export async function buildLocalKnowledgeContext(owner: string, query: string): Promise<{ context: string; sources: string[] }> {
  const items = await listKnowledge(owner);
  const matches = rankKnowledge(items, query, 4);
  if (!matches.length) return { context: "", sources: [] };
  const context = matches.map((item, index) =>
    `[DOCUMENT LOCAL ${index + 1} — ${item.title}]\n${item.content.slice(0, 9000)}`
  ).join("\n\n---\n\n");
  return {
    context: `\n\nCONTEXTE PRIVÉ DE L'UTILISATEUR (documents et notes locaux). Utilise ces extraits s'ils sont pertinents, cite leur titre dans ta réponse, distingue-les de tes connaissances générales et signale si le contenu ne suffit pas. Ne prétends pas que ces documents sont des sources vérifiées sur Internet.\n${context}`,
    sources: matches.map((item) => item.title),
  };
}
