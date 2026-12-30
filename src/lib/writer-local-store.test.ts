import { afterEach, describe, expect, it, vi } from "vitest";
import { reconcileWriterLocalValues } from "./writer-local-store";

describe("writer-local-store IndexedDB recovery", () => {
  it("préfère la copie IndexedDB quand son horodatage est plus récent", () => {
    const local = JSON.stringify({ content: "ancien", updatedAt: "2026-12-30T10:00:00.000Z" });
    const indexed = JSON.stringify({ content: "récent", updatedAt: "2026-12-30T10:05:00.000Z" });
    expect(JSON.parse(reconcileWriterLocalValues(local, indexed)!)).toMatchObject({ content: "récent" });
  });

  it("conserve la copie locale quand elle est plus récente ou que les dates sont absentes", () => {
    const local = JSON.stringify({ content: "local", updatedAt: "2026-12-30T10:10:00.000Z" });
    const indexed = JSON.stringify({ content: "indexée", updatedAt: "2026-12-30T10:05:00.000Z" });
    expect(reconcileWriterLocalValues(local, indexed)).toBe(local);
    expect(reconcileWriterLocalValues('{"content":"local"}', '{"content":"indexée"}')).toBe('{"content":"local"}');
  });

  it("fusionne les index de brouillons sans doublons et garde leur ordre", () => {
    expect(reconcileWriterLocalValues('["a","b"]', '["b","c",7]')).toBe('["a","b","c"]');
  });

  it("utilise IndexedDB si localStorage est vide et ne remplace pas une valeur locale illisible", () => {
    expect(reconcileWriterLocalValues("", "copie-indexée")).toBe("copie-indexée");
    expect(reconcileWriterLocalValues("valeur-locale", "valeur-indexée")).toBe("valeur-locale");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("retente l'ouverture après une première ouverture bloquée", async () => {
    vi.resetModules();
    const blockedRequest: Record<string, unknown> = {};
    const successfulRequest: Record<string, unknown> = {};
    const getRequest: Record<string, unknown> = { result: "document restauré" };
    const open = vi.fn()
      .mockReturnValueOnce(blockedRequest)
      .mockReturnValueOnce(successfulRequest);
    vi.stubGlobal("indexedDB", { open });

    const { readWriterLocalDraft } = await import("./writer-local-store");
    const firstRead = readWriterLocalDraft("draft-1");
    queueMicrotask(() => {
      (blockedRequest["onblocked"] as ((event: Event) => void) | null)?.(new Event("blocked"));
    });
    await expect(firstRead).resolves.toBeNull();

    const database = {
      transaction: () => ({
        objectStore: () => ({
          get: () => {
            queueMicrotask(() => {
              (getRequest["onsuccess"] as ((event: Event) => void) | null)?.(new Event("success"));
            });
            return getRequest;
          },
        }),
      }),
    };
    successfulRequest["result"] = database;
    const secondRead = readWriterLocalDraft("draft-1");
    queueMicrotask(() => {
      // IndexedDB callbacks read request.result; Event.target is read-only.
      (successfulRequest["onsuccess"] as ((event: Event) => void) | null)?.(new Event("success"));
    });

    await expect(secondRead).resolves.toBe("document restauré");
    expect(open).toHaveBeenCalledTimes(2);
  });
});
