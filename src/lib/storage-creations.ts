/**
 * Stockage local des créations BERSA, strictement isolé par compte.
 * Les anciennes données globales ne sont volontairement pas migrées :
 * elles ne doivent jamais être attribuées au premier compte connecté.
 */
export interface SavedCreation {
  id: string;
  title: string;
  category: string;
  templateId?: string;
  contentHtml?: string;
  visualData?: unknown;
  status: "draft" | "finished";
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
  jurisdiction?: string;
  wordCount?: number;
}

const STORAGE_PREFIX = "bersa_user_creations_v2";
const storageKey = (userId: string) => `${STORAGE_PREFIX}:${userId}`;

function read(userId: string): SavedCreation[] {
  if (typeof window === "undefined" || !userId?.trim()) return [];
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as SavedCreation[] : [];
  } catch (error) {
    console.error("Erreur lecture créations BERSA :", error);
    return [];
  }
}

function write(userId: string, creations: SavedCreation[]): void {
  if (typeof window === "undefined" || !userId?.trim()) {
    throw new Error("Connexion requise pour enregistrer vos créations.");
  }
  localStorage.setItem(storageKey(userId), JSON.stringify(creations));
}

export function getCreations(userId: string): SavedCreation[] {
  return read(userId);
}

export function saveCreation(
  userId: string,
  creation: Omit<SavedCreation, "id" | "createdAt" | "updatedAt"> & { id?: string },
): SavedCreation {
  if (!userId?.trim()) throw new Error("Connexion requise pour enregistrer vos créations.");
  const existing = read(userId);
  const now = new Date().toISOString();

  if (creation.id) {
    const index = existing.findIndex((item) => item.id === creation.id);
    const current = existing[index];
    if (current) {
      const updated: SavedCreation = { ...current, ...creation, id: creation.id, createdAt: current.createdAt, updatedAt: now };
      existing[index] = updated;
      write(userId, existing);
      return updated;
    }
  }

  const created: SavedCreation = {
    ...creation,
    id: creation.id || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    updatedAt: now,
    status: creation.status || "draft",
    isFavorite: creation.isFavorite || false,
  };
  write(userId, [created, ...existing]);
  return created;
}

export function deleteCreation(userId: string, id: string): void {
  write(userId, read(userId).filter((item) => item.id !== id));
}

export function toggleFavoriteCreation(userId: string, id: string): boolean {
  const existing = read(userId);
  const item = existing.find((creation) => creation.id === id);
  if (!item) return false;
  item.isFavorite = !item.isFavorite;
  item.updatedAt = new Date().toISOString();
  write(userId, existing);
  return item.isFavorite;
}

export const saveUserCreation = saveCreation;
