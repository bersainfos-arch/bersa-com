const DATABASE_NAME = "bersa-writer-local";
const DATABASE_VERSION = 1;
const STORE_NAME = "drafts";

let databasePromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (databasePromise) return databasePromise;
  const pending = new Promise<IDBDatabase | null>(resolve => {
    let settled = false;
    const finish = (database: IDBDatabase | null) => {
      if (settled) {
        // Une ouverture bloquée peut finalement aboutir après le fallback.
        // Ne pas conserver une connexion orpheline dans ce cas.
        database?.close();
        return;
      }
      settled = true;
      resolve(database);
    };
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => {
        // Le fallback reste disponible, mais une tentative ultérieure doit
        // pouvoir rouvrir la base lorsque l'autre onglet libère sa connexion.
        finish(null);
        if (databasePromise === pending) databasePromise = null;
      };
    } catch {
      finish(null);
      Promise.resolve().then(() => {
        if (databasePromise === pending) databasePromise = null;
      });
    }
  });
  databasePromise = pending;
  return pending;
}

/** Persiste un brouillon complet dans IndexedDB, adapté aux documents volumineux. */
export async function saveWriterLocalDraft(key: string, value: string): Promise<boolean> {
  const database = await openDatabase();
  if (!database) return false;
  return new Promise(resolve => {
    try {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(value, key);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/** Lit le brouillon IndexedDB lorsque le stockage local classique est vide ou plein. */
export async function readWriterLocalDraft(key: string): Promise<string | null> {
  const database = await openDatabase();
  if (!database) return null;
  return new Promise(resolve => {
    try {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
